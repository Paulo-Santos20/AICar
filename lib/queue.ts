import { eq, sql } from "drizzle-orm";
import { db } from "./db";
import { runAnalysis, type AnalysisInput } from "./analysis";
import { RATE_WINDOW_MS } from "./pure";
import {
  analysisQueue,
  type AnalysisJobPayload,
  type QueuedPayload,
} from "./schema";

export type QueueKind = "analysis" | "price";
type Claimed = { id: number; payload: QueuedPayload; attempts: number };

function isAnalysisPayload(payload: QueuedPayload): payload is AnalysisJobPayload {
  return "car" in payload;
}

/** Fila persistida no Neon: sobrevive a cold start e a limite de instância. */
export async function enqueue(ip: string, payload: AnalysisInput) {
  const [row] = await db()
    .insert(analysisQueue)
    .values({
      ip,
      kind: "analysis",
      payload: payload as QueuedPayload,
      scheduledAt: new Date(Date.now() + RATE_WINDOW_MS),
    })
    .returning({ id: analysisQueue.id });
  return row.id;
}

/** Verificação de preço que falhou volta a tentar em 10 min. */
export async function enqueuePriceRetry(ip: string, analysisId: number, attempts: number) {
  // Um retry por análise: sem isso, cada falha horária empilha outra pendência.
  const [pending] = await db()
    .select({ id: analysisQueue.id })
    .from(analysisQueue)
    .where(
      sql`${analysisQueue.kind} = 'price'
        and ${analysisQueue.status} in ('pending', 'running')
        and ${analysisQueue.payload}->>'analysisId' = ${String(analysisId)}`,
    )
    .limit(1);
  if (pending) return pending.id;

  const [row] = await db()
    .insert(analysisQueue)
    .values({
      ip,
      kind: "price",
      payload: { analysisId },
      attempts,
      scheduledAt: new Date(Date.now() + RATE_WINDOW_MS),
    })
    .returning({ id: analysisQueue.id });
  return row.id;
}

/**
 * Faxina da fila de preço: uma pendência por análise e nada parado há mais de
 * 6h (retry é agendado para 10 min, então pendência velha é fantasma).
 */
export async function sweepPriceQueue() {
  await db().execute(sql`
    update analysis_queue set status = 'failed', error = 'duplicata', finished_at = now()
    where kind = 'price' and status = 'pending' and id not in (
      select max(id) from analysis_queue
      where kind = 'price' and status = 'pending'
      group by payload->>'analysisId'
    )
  `);
  await db().execute(sql`
    update analysis_queue set status = 'failed', error = 'expirado', finished_at = now()
    where kind = 'price' and status = 'pending' and created_at < now() - interval '6 hours'
  `);
}

export async function pendingQueue() {
  return db()
    .select()
    .from(analysisQueue)
    .where(sql`${analysisQueue.status} in ('pending', 'running')`)
    .orderBy(analysisQueue.createdAt)
    .limit(20);
}

/**
 * Marca até `limit` itens como running num só UPDATE, com SKIP LOCKED —
 * duas execuções do cron ao mesmo tempo não pegam o mesmo job.
 */
export async function claimJobs(kind: QueueKind, limit: number): Promise<Claimed[]> {
  // Função morta no meio do job não pode travar a fila para sempre.
  await db().execute(sql`
    update analysis_queue set status = 'pending'
    where status = 'running' and created_at < now() - interval '15 minutes'
  `);
  const rows = await db().execute(sql`
    update analysis_queue set status = 'running'
    where id in (
      select id from analysis_queue
      where status = 'pending' and kind = ${kind} and scheduled_at <= now()
      order by created_at
      limit ${limit}
      for update skip locked
    )
    returning id, payload, attempts
  `);
  return rows as unknown as Claimed[];
}

export async function finishJob(
  id: number,
  status: "done" | "failed",
  extra: { analysisId?: number; error?: string } = {},
) {
  await db()
    .update(analysisQueue)
    .set({ status, ...extra, finishedAt: new Date() })
    .where(eq(analysisQueue.id, id));
}

/** Processada pelo cron a cada 10 min, no máximo 3 itens por execução. */
export async function processQueue(limit = 3) {
  const claimed = await claimJobs("analysis", limit);
  const out = { processed: 0, failed: 0, ids: [] as number[] };

  await Promise.allSettled(
    claimed.map(async (job) => {
      if (!isAnalysisPayload(job.payload)) {
        await finishJob(job.id, "failed", { error: "payload de análise inválido" });
        out.failed++;
        return;
      }
      try {
        const analysisId = await runAnalysis(job.payload as AnalysisInput, () => {});
        await finishJob(job.id, "done", { analysisId });
        out.ids.push(analysisId);
        out.processed++;
      } catch (err) {
        await finishJob(job.id, "failed", { error: (err as Error).message.slice(0, 300) });
        out.failed++;
      }
    }),
  );
  return out;
}
