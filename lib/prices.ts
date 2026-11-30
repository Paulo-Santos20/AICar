import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { urlsOwnedElsewhere } from "./collect";
import { db } from "./db";
import { brl } from "./format";
import { recordPriceWatch } from "./priceHistory";
import { priceWatchMeta } from "./priceWatch";
import {
  canonicalUrl,
  isAggregator,
  isAuction,
  isAutomaticCar,
  isPromotion,
  mileageFromText,
  offerMatchesCar,
  plausiblePrice,
  priceCondition,
  priceForListing,
  type CarCondition,
} from "./pure";
import { offerMedian } from "./ranking";
import { automaticCarFilter, focusCarFilter } from "./queries";
import { claimJobs, enqueuePriceRetry, finishJob, sweepPriceQueue } from "./queue";
import {
  cleanAds,
  isListingPage,
  napistaListings,
  olxListings,
  type ScrapedAd,
} from "./scrape";
import { webSearch, type SearchHit } from "./search";
import { analysisQueue, analyses, cars, offers as offersTable, runs } from "./schema";

const MAX_RETRIES = 3;
// Tavily só como complemento (Webmotors/ML/Napista antigo): 1 crédito por carro.
const DOMAINS = [
  "webmotors.com.br",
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
// Teto por site: nenhum anúncio sozinho domina a mediana.
const MAX_PER_SOURCE: Record<string, number> = {
  "olx.com.br": 4,
  "napista.com.br": 6,
  "webmotors.com.br": 1,
};

function sourceOf(host: string) {
  const clean = host.replace(/^www\./, "");
  return clean.endsWith("olx.com.br") ? "olx.com.br" : clean;
}

type Candidate = ScrapedAd;

/** Complemento Tavily: 1 busca, 1 site, condição rotativa. */
async function tavilyCandidates(
  car: { brand: string; model: string; year: number },
  fipe: number | null,
  analysisId: number,
  hour: number,
): Promise<Candidate[]> {
  const site = DOMAINS[(analysisId + hour) % DOMAINS.length];
  const { term, condition } = SEARCHES[(analysisId + hour) % SEARCHES.length];
  const area = AREAS[hour % AREAS.length];
  const query = `${car.brand} ${car.model} ${car.year} ${term} preço anúncio loja ${area}`;
  const hits: SearchHit[] = await webSearch(query, 10, {
    domains: [site],
    // Tavily devolve 0 resultados com country + include_domains_mode=restrict.
    maxAgeHours: 24,
    rawContent: true,
  });

  const out: Candidate[] = [];
  for (const hit of hits) {
    const url = canonicalUrl(hit.url);
    if (!url) continue;
    const host = sourceOf(new URL(url).hostname);
    if (!DOMAINS.some((d) => host.endsWith(d))) continue;
    // Tabela FIPE é referência, não anúncio de loja.
    if (/tabela-fipe|fipe\./i.test(url)) continue;
    const text = `${hit.title} ${hit.content}`;
    if (isAggregator(`${hit.title} ${hit.url}`)) continue;
    if (!offerMatchesCar(car, text, hit.title)) continue;
    const price = priceForListing(text, car.model, fipe) ?? priceForListing(hit.raw ?? "", car.model, fipe);
    if (!plausiblePrice(price, fipe)) continue;
    const mileageKm = mileageFromText(text) ?? mileageFromText(hit.raw ?? "");
    out.push({
      title: hit.title.slice(0, 180) || `Anúncio ${condition}`,
      price: price as number,
      url,
      source: host,
      mileageKm,
      condition: priceCondition(text, condition, mileageKm),
      auction: isAuction(text),
      promotion: isPromotion(text),
      year: null,
    });
  }
  return out;
}

/**
 * Uma verificação de preço: OLX e Napista direto (sem crédito), Tavily como
 * complemento. As ofertas da análise são trocadas; as manuais sobrevivem e
 * voltam para a mediana. Leilões ficam guardados, mas fora da mediana.
 */
export async function refreshOnePrice(analysisId: number, retryAttempts = 0) {
  const [row] = await db()
    .select({ a: analyses, c: cars })
    .from(analyses)
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(eq(analyses.id, analysisId))
    .limit(1);
  if (!row) throw new Error("análise não encontrada");
  if (!isAutomaticCar(row.c.model, row.c.fipeCode)) return;

  const car = { brand: row.c.brand, model: row.c.model, year: row.c.year };
  const fipe = row.a.fipePrice;
  const hour = new Date().getUTCHours();

  try {
    const errors: unknown[] = [];
    const [olx, napista, tavily] = await Promise.allSettled([
      olxListings(car),
      napistaListings(car),
      tavilyCandidates(car, fipe, analysisId, hour),
    ]);
    const candidates: Candidate[] = [];
    const results = [olx, napista, tavily];
    const sourcesOk = results.some((result) => result.status === "fulfilled");
    for (const result of results) {
      if (result.status === "fulfilled") candidates.push(...result.value);
      else errors.push(result.reason);
    }

    // Página de busca nunca é anúncio: sem anúncio real, a mediana cai para a FIPE.
    const usable = cleanAds(candidates, car, fipe).filter((c) => !isListingPage(c.url));

    const seen = new Set<string>();
    const perSource = new Map<string, number>();
    const fresh: (typeof offersTable.$inferInsert)[] = [];
    for (const ad of usable) {
      const url = canonicalUrl(ad.url);
      if (!url || seen.has(url)) continue;
      const cap = MAX_PER_SOURCE[ad.source] ?? 1;
      if ((perSource.get(ad.source) ?? 0) >= cap) continue;
      seen.add(url);
      perSource.set(ad.source, (perSource.get(ad.source) ?? 0) + 1);
      fresh.push({
        analysisId,
        title: ad.title,
        price: ad.price,
        url,
        source: ad.source,
        condition: ad.condition,
        mileageKm: ad.mileageKm,
        auction: ad.auction,
        promotion: ad.promotion,
        kind: "grounding",
        verified: true,
        capturedAt: new Date(),
      });
    }

    const owned = await urlsOwnedElsewhere(
      analysisId,
      fresh.flatMap((offer) => (offer.url ? [offer.url] : [])),
    );
    const newOffers = fresh.filter((offer) => !offer.url || !owned.has(offer.url));

    const existing = await db()
      .select({
        id: offersTable.id,
        title: offersTable.title,
        url: offersTable.url,
        price: offersTable.price,
        auction: offersTable.auction,
        source: offersTable.source,
        kind: offersTable.kind,
        promotion: offersTable.promotion,
        mileageKm: offersTable.mileageKm,
      })
      .from(offersTable)
      .where(and(eq(offersTable.analysisId, analysisId), ne(offersTable.kind, "fipe")));
    const manual = existing.filter((o) => o.kind === "manual");
    // Ofertas antigas que não passam no filtro atual (versão errada/página de
    // listagem) não voltam para a mediana nem para a ficha.
    const kept = existing.filter(
      (o) =>
        o.kind === "manual" ||
        (offerMatchesCar(car, o.title, o.title) && !isListingPage(o.url)),
    );
    const freshUrls = new Set(newOffers.map((o) => canonicalUrl(o.url ?? null)).filter(Boolean));
    const stale = existing.filter((o) => o.kind !== "manual" && !kept.includes(o));
    // Anúncio novo substitui o antigo de mesmo link; os demais ficam (fonte
    // diversa não deve desaparecer só porque a Napista respondeu desta vez).
    const replaced = existing.filter(
      (o) => o.kind !== "manual" && o.url && freshUrls.has(canonicalUrl(o.url)),
    );
    const removed = [...new Set([...stale, ...replaced])];
    const retained = existing.filter((o) => !removed.includes(o));
    const now = new Date();

    // Só falha de rede em todas as fontes justifica retry; mercado sem versão
    // compatível é resposta válida (a mediana cai para a FIPE).
    if (!newOffers.length && !kept.length && !sourcesOk) {
      throw (errors[0] as Error) ?? new Error("nenhum anúncio encontrado nas fontes");
    }

    // Sem anúncio novo, mantém o que já havia (não apaga dado bom por falha de site).
    const medianOffers = [...newOffers, ...retained];
    const auctions = medianOffers.filter((o) => o.auction).length;
    const promos = medianOffers.filter((o) => o.promotion).length;
    const withKm = medianOffers.filter((o) => o.mileageKm != null).length;
    const sites = [...new Set(medianOffers.map((o) => o.source).filter(Boolean))].join("/") || "nenhum";
    const marketMedian = offerMedian(medianOffers, fipe) ?? fipe;
    const priceWatch = recordPriceWatch(
      row.a.meta?.priceWatch,
      existing,
      medianOffers,
      marketMedian,
      now,
    );
    const prior = row.a.completeness;
    const missing = (prior?.missing ?? []).filter((m) => m !== "nenhuma oferta com URL");

    await db().transaction(async (tx) => {
      if (removed.length) {
        await tx
          .delete(offersTable)
          .where(
            inArray(
              offersTable.id,
              removed.map((o) => o.id),
            ),
          );
      }
      if (newOffers.length) {
        // Índice único por URL: corrida entre duas análises não derruba a transação.
        await tx.insert(offersTable).values(newOffers).onConflictDoNothing();
      }
      await tx
        .update(analyses)
        .set({
          marketMedian,
          meta: priceWatchMeta(priceWatch),
          lastPriceCheckAt: now,
          status: row.a.status === "partial" && missing.length === 0 ? "complete" : row.a.status,
          completeness: {
            criteria: prior?.criteria ?? "—",
            offers: `${medianOffers.length}/${medianOffers.length}`,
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
        provider: "precos",
        status: errors.length ? "partial" : "ok",
        detail: `${newOffers.length ? "coleta" : "sem anúncio novo"} · ${newOffers.length} anúncio(s) · ${manual.length} manual(is) · ${withKm} com km · ${auctions} leilão (fora da mediana) · ${promos} promo · sites ${sites} · mediana ${brl(marketMedian)}${errors.length ? ` · ${errors.length} fonte(s) fora` : ""}`,
      });
    });
    return marketMedian;
  } catch (err) {
    await db().insert(runs).values({
      analysisId,
      provider: "precos",
      status: "failed",
      errorCode: "precos",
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

/**
 * Job horário: os carros checados há mais tempo, em lote (PRICE_BATCH, 1–8).
 * 3 por hora cobre a base inteira em ~24h.
 */
export async function runPriceChecks(limit = 3) {
  const batch = Math.min(Math.max(Math.trunc(limit), 1), 8);
  const rows = await db()
    .select({ id: analyses.id })
    .from(analyses)
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(
      and(
        sql`${analyses.status} in ('complete', 'partial')
          and (${analyses.lastPriceCheckAt} is null
            or ${analyses.lastPriceCheckAt} < now() - interval '20 hours')`,
        automaticCarFilter,
        focusCarFilter,
      ),
    )
    .orderBy(sql`${analyses.lastPriceCheckAt} nulls first`, analyses.id)
    .limit(batch);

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
  await sweepPriceQueue();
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
