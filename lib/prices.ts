import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "./db";
import { brl } from "./format";
import {
  canonicalUrl,
  isAggregator,
  isAuction,
  isPromotion,
  mileageFromText,
  offerMatchesCar,
  plausiblePrice,
  priceCondition,
  priceForListing,
  type CarCondition,
} from "./pure";
import { offerMedian } from "./ranking";
import { claimJobs, enqueuePriceRetry, finishJob } from "./queue";
import { webSearch, type SearchHit } from "./search";
import { analysisQueue, analyses, cars, offers as offersTable, runs } from "./schema";

const MAX_RETRIES = 3;
// Uma busca por domínio: com `prefer` e todos os sites o Tavily ignorava o
// `site:` e devolvia quase só OLX; `restrict` garante a rotação real.
const DOMAINS = [
  "olx.com.br",
  "webmotors.com.br",
  "vrcatalogo.com.br",
  "vrveiculos.com.br",
  "mercadolivre.com.br",
  "napista.com.br",
  "mobiauto.com.br",
];
// Tavily perde resultados com lista longa de cidades; giramos groups curtos por hora.
const AREAS = [
  "Recife, Olinda e Jaboatão",
  "Jaboatão, Paulista e Camaragibe",
  "Abreu e Lima, Igarassu e Recife",
  "Vitória de Santo Antão, Cabo de Santo Agostinho e Recife",
];
const SEARCHES: { term: string; condition: CarCondition }[] = [
  { term: "usado", condition: "usado" },
  { term: "seminovo", condition: "seminovo" },
  { term: "zero km", condition: "novo" },
];

/**
 * Uma verificação de preço: três buscas Tavily (usado, seminovo e 0 km) nos
 * sites pedidos, região de Recife, trocando as ofertas buscadas da análise.
 * Ofertas manuais sobrevivem ao refresh e voltam para a mediana a cada hora.
 * Leilões são guardados como informação, mas ficam fora da mediana.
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
    const errors: unknown[] = [];
    const area = AREAS[new Date().getUTCHours() % AREAS.length];
    const groups = await Promise.all(
      SEARCHES.map(async ({ term, condition }, i) => {
        // Cada condição mira um site diferente: três domínios por verificação.
        const site = DOMAINS[(analysisId + i * 2) % DOMAINS.length];
        const query = `${row.c.brand} ${row.c.model} ${row.c.year} ${term} preço anúncio loja ${area}`;
        try {
          return {
            condition,
            hits: await webSearch(query, 10, {
              domains: [site],
              // Tavily devolve 0 resultados com country + include_domains_mode=restrict.
              maxAgeHours: 24,
              rawContent: true,
            }),
          };
        } catch (err) {
          errors.push(err);
          return { condition, hits: [] as SearchHit[] };
        }
      }),
    );

    const seen = new Set<string>();
    const perDomain = new Map<string, number>();
    const fresh: (typeof offersTable.$inferInsert)[] = [];
    for (const group of groups) {
      let picked = 0;
      for (const hit of group.hits) {
        if (picked >= 3) break; // 3 por condição: nenhum site domina a mediana.
        const url = canonicalUrl(hit.url);
        if (!url || seen.has(url)) continue;
        const host = new URL(url).hostname.replace(/^www\./, "");
        if (!DOMAINS.some((d) => host.endsWith(d))) continue;
        // Tabela FIPE é referência, não anúncio de loja.
        if (/tabela-fipe|fipe\./i.test(url)) continue;
        const text = `${hit.title} ${hit.content}`;
        if (isAggregator(`${hit.title} ${hit.url}`)) continue;
        if (!offerMatchesCar({ model: row.c.model, year: row.c.year }, text, hit.title)) continue;
        const price =
          priceForListing(text, row.c.model, row.a.fipePrice) ??
          priceForListing(hit.raw ?? "", row.c.model, row.a.fipePrice);
        if (!plausiblePrice(price, row.a.fipePrice)) continue;
        if ((perDomain.get(host) ?? 0) >= 1) continue; // no máximo 1 oferta por site.
        seen.add(url);
        picked++;
        perDomain.set(host, (perDomain.get(host) ?? 0) + 1);
        const mileageKm = mileageFromText(text) ?? mileageFromText(hit.raw ?? "");
        const condition = priceCondition(text, group.condition, mileageKm);
        fresh.push({
          analysisId,
          title: hit.title.slice(0, 180) || `Anúncio ${condition}`,
          price,
          url: hit.url,
          source: host,
          condition,
          mileageKm,
          auction: isAuction(text),
          promotion: isPromotion(text),
          kind: "grounding",
          verified: true,
          capturedAt: new Date(),
        });
      }
    }
    const offers = fresh;
    const manual = await db()
      .select({
        price: offersTable.price,
        auction: offersTable.auction,
        source: offersTable.source,
      })
      .from(offersTable)
      .where(and(eq(offersTable.analysisId, analysisId), eq(offersTable.kind, "manual")));
    if (!offers.length && !manual.length) {
      throw (errors[0] as Error) ?? new Error("nenhum preço usado/seminovo/0 km encontrado na busca");
    }

    const auctions = offers.filter((o) => o.auction).length;
    const promos = offers.filter((o) => o.promotion).length;
    const withKm = offers.filter((o) => o.mileageKm != null).length;
    const sites = [...new Set(fresh.map((o) => o.source))].join("/") || "nenhum";
    const marketMedian = offerMedian([...offers, ...manual], row.a.fipePrice);
    const prior = row.a.completeness;
    const missing = (prior?.missing ?? []).filter((m) => m !== "nenhuma oferta com URL");
    const now = new Date();

    await db().transaction(async (tx) => {
      await tx
        .delete(offersTable)
        .where(
          and(
            eq(offersTable.analysisId, analysisId),
            ne(offersTable.kind, "fipe"),
            ne(offersTable.kind, "manual"),
          ),
        );
      await tx.insert(offersTable).values(offers);
      await tx
        .update(analyses)
        .set({
          marketMedian,
          lastPriceCheckAt: now,
          status: row.a.status === "partial" && missing.length === 0 ? "complete" : row.a.status,
          completeness: {
            criteria: prior?.criteria ?? "—",
            offers: `${offers.length + manual.length}/${offers.length + manual.length}`,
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
        detail: `usado/seminovo/0km · ${offers.length} anúncio(s) · ${manual.length} manual(is) na mediana · ${withKm} com km · ${auctions} leilão (fora da mediana) · ${promos} promo · sites ${sites} · mediana ${brl(marketMedian)} · ${area}`,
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
