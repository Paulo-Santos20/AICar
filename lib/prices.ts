import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "./db";
import { priceCondition, priceFromSnippet, plausiblePrice, canonicalUrl } from "./pure";
import { median } from "./ranking";
import { claimJobs, enqueuePriceRetry, finishJob } from "./queue";
import { webSearch } from "./search";
import { analysisQueue, analyses, cars, offers as offersTable, runs } from "./schema";

const MAX_RETRIES = 3;

/**
 * Uma verificação de preço: busca no Tavily, extrai R$ dos trechos e troca as
 * ofertas não-FIPE da análise. Usada pelo job horário e pelo retry da fila.
 */
export async function refreshOnePrice(analysisId: number, retryAttempts = 0) {
  const [row] = await db()
    .select({ a: analyses, c: cars })
    .from(analyses)
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(eq(analyses.id, analysisId))
    .limit(1);
  if (!row) throw new Error("análise não encontrada");

  try {
    const wanted = new Date().getUTCHours() % 2 === 0 ? "usado" : "novo";
    const query = `${row.c.brand} ${row.c.model} ${row.c.year} ${wanted} preço anúncio loja`;
    const hits = await webSearch(query, 8);

    const seen = new Set<string>();
    const fresh: (typeof offersTable.$inferInsert)[] = [];
    for (const hit of hits) {
      const url = canonicalUrl(hit.url);
      if (!url || seen.has(url)) continue;
      // Tabela FIPE é referência, não anúncio de loja.
      if (/tabela-fipe|fipe\./i.test(url)) continue;
      const text = `${hit.title} ${hit.content}`;
      const price = priceFromSnippet(text);
      if (!plausiblePrice(price, row.a.fipePrice)) continue;
      seen.add(url);
      fresh.push({
        analysisId,
        title: hit.title.slice(0, 180) || `Anúncio ${wanted}`,
        price,
        url: hit.url,
        source: `tavily:${priceCondition(text, wanted)}`,
        kind: "grounding",
        verified: true,
        capturedAt: new Date(),
      });
    }
    const offers = fresh.slice(0, 12);
    if (!offers.length) throw new Error(`nenhum preço ${wanted} encontrado na busca`);

    const marketMedian = median(offers.map((o) => o.price as number));
    const prior = row.a.completeness;
    const missing = (prior?.missing ?? []).filter((m) => m !== "nenhuma oferta com URL");
    const now = new Date();

    await db().transaction(async (tx) => {
      await tx
        .delete(offersTable)
        .where(and(eq(offersTable.analysisId, analysisId), ne(offersTable.kind, "fipe")));
      await tx.insert(offersTable).values(offers);
      await tx
        .update(analyses)
        .set({
          marketMedian,
          lastPriceCheckAt: now,
          status: row.a.status === "partial" && missing.length === 0 ? "complete" : row.a.status,
          completeness: {
            criteria: prior?.criteria ?? "—",
            offers: `${offers.length}/${offers.length}`,
            missing,
          },
          errorReason: missing.length ? missing.join("; ") : null,
        })
        .where(eq(analyses.id, analysisId));
      // O carro acabou de ser checado: retries antigos não fazem mais sentido.
      await tx
        .update(analysisQueue)
        .set({ status: "done", finishedAt: now })
        .where(
          and(
            eq(analysisQueue.kind, "price"),
            eq(analysisQueue.status, "pending"),
            sql`${analysisQueue.payload}->>'analysisId' = ${String(analysisId)}`,
          ),
        );
      await tx.insert(runs).values({
        analysisId,
        provider: "tavily",
        status: "ok",
        detail: `preço ${wanted}: ${offers.length} anúncio(s) · mediana R$ ${marketMedian?.toFixed(0)}`,
      });
    });
    return marketMedian;
  } catch (err) {
    await db().insert(runs).values({
      analysisId,
      provider: "tavily",
      status: "failed",
      errorCode: "tavily",
      httpStatus: (err as Error & { status?: number }).status ?? null,
      detail: `preço: ${(err as Error).message}`.slice(0, 300),
    });
    await db().update(analyses).set({ lastPriceCheckAt: new Date() }).where(eq(analyses.id, analysisId));
    if (retryAttempts < MAX_RETRIES) {
      await enqueuePriceRetry("preco", analysisId, retryAttempts + 1);
    }
    throw err;
  }
}

/** Job horário: um carro por vez, o mais antigo sem checagem nas últimas 24h. */
export async function runPriceChecks(limit = 1) {
  const rows = await db()
    .select({ id: analyses.id })
    .from(analyses)
    .where(
      sql`${analyses.status} in ('complete', 'partial')
        and (${analyses.lastPriceCheckAt} is null
          or ${analyses.lastPriceCheckAt} < now() - interval '24 hours')`,
    )
    .orderBy(sql`${analyses.lastPriceCheckAt} nulls first`, analyses.id)
    .limit(limit);

  const out = { checked: 0, failed: 0, ids: [] as number[] };
  await Promise.allSettled(
    rows.map(async ({ id }) => {
      try {
        const price = await refreshOnePrice(id);
        if (price) out.ids.push(id);
        out.checked++;
      } catch {
        out.failed++;
      }
    }),
  );
  return out;
}

/** Chamado pelo cron de 10 min; processa só as verificações que falharam. */
export async function processPriceRetries(limit = 3) {
  const claimed = await claimJobs("price", limit);
  const out = { processed: 0, failed: 0, ids: [] as number[] };

  await Promise.allSettled(
    claimed.map(async (job) => {
      if (!("analysisId" in job.payload)) {
        await finishJob(job.id, "failed", { error: "payload de preço inválido" });
        out.failed++;
        return;
      }
      const analysisId = job.payload.analysisId;
      try {
        await refreshOnePrice(analysisId, job.attempts);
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
