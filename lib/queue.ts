import { sql } from "drizzle-orm";
import { db } from "./db";
import { runAnalysis, type AnalysisInput } from "./analysis";
import { RATE_WINDOW_MS } from "./pure";
import { analysisQueue, type QueuedPayload } from "./schema";

/** Fila persistida no Neon: sobrevive a cold start e a limite de instância. */
export async function enqueue(ip: string, payload: AnalysisInput) {
  const [row] = await db()
    .insert(analysisQueue)
    .values({
      ip,
      payload: payload as QueuedPayload,
      scheduledAt: new Date(Date.now() + RATE_WINDOW_MS),
    })
    .returning({ id: analysisQueue.id });
  return row.id;
}

export async function pendingQueue() {
  return db()
    .select()
    .from(analysisQueue)
    .where(sql`${analysisQueue.status} in ('pending', 'running')`)
    .orderBy(analysisQueue.createdAt)
    .limit(20);
}

type Claimed = { id: number; payload: QueuedPayload };

/**
 * Marca até `limit` itens como running num só UPDATE, com SKIP LOCKED —
 * duas execuções do cron ao mesmo tempo não pegam o mesmo carro.
 */
async function claim(limit: number): Promise<Claimed[]> {
  // Função morta no meio do job não pode travar a fila para sempre.
  await db().execute(sql`
    update analysis_queue set status = 'pending'
    where status = 'running' and created_at < now() - interval '15 minutes'
  `);
  const rows = await db().execute(sql`
    update analysis_queue set status = 'running'
    where id in (
      select id from analysis_queue
      where status = 'pending' and scheduled_at <= now()
      order by created_at
      limit ${limit}
      for update skip locked
    )
    returning id, payload
  `);
  return rows as unknown as Claimed[];
}

/** Processada pelo cron a cada 10 min, no máximo 3 itens por execução. */
export async function processQueue(limit = 3) {
  const claimed = await claim(limit);
  const out = { processed: 0, failed: 0, ids: [] as number[] };

  await Promise.allSettled(
    claimed.map(async (job) => {
      try {
        const analysisId = await runAnalysis(job.payload, () => {});
        await db()
          .update(analysisQueue)
          .set({ status: "done", analysisId, finishedAt: new Date() })
          .where(sql`${analysisQueue.id} = ${job.id}`);
        out.ids.push(analysisId);
        out.processed++;
      } catch (err) {
        await db()
          .update(analysisQueue)
          .set({
            status: "failed",
            error: (err as Error).message.slice(0, 300),
            finishedAt: new Date(),
          })
          .where(sql`${analysisQueue.id} = ${job.id}`);
        out.failed++;
      }
    }),
  );
  return out;
}
