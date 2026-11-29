/** Leitura do histórico salvo — nunca raspa site e nunca altera a mediana. */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "./db";
import type { PriceWatch } from "./priceHistory.ts";
import { automaticCarFilter } from "./queries";
import { analyses, cars } from "./schema";
import {
  buildPriceWatchCars,
  priceDeltaPct,
  rankPriceWatchCars,
  type PriceWatchParams,
  type PriceWatchResult,
  type PriceWatchRow,
} from "./priceWatchBoard.ts";

export * from "./priceWatchBoard.ts";

/**
 * postgres-js já manda string JSON como jsonb; sem ::text::jsonb o `||` gera
 * array [meta antiga, string] em vez de mesclar o campo.
 */
export function priceWatchMeta(priceWatch: PriceWatch) {
  return sql`coalesce(${analyses.meta}, '{}'::jsonb) || ${JSON.stringify({ priceWatch })}::text::jsonb`;
}

export async function listPriceWatch(params: PriceWatchParams): Promise<PriceWatchResult> {
  const rows = await db()
    .select({
      analysisId: analyses.id,
      brand: cars.brand,
      model: cars.model,
      year: cars.year,
      median: analyses.marketMedian,
      fipe: analyses.fipePrice,
      meta: analyses.meta,
    })
    .from(analyses)
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(and(automaticCarFilter, inArray(analyses.status, ["complete", "partial"])));

  const grouped = new Map<number, PriceWatchRow[]>();
  for (const row of rows) {
    const watch = (row.meta as { priceWatch?: PriceWatch } | null)?.priceWatch;
    if (!watch || !Array.isArray(watch.offers)) continue;
    const medianNow = row.median ?? row.fipe ?? null;
    for (const offer of watch.offers) {
      if (!offer || typeof offer.key !== "string") continue;
      const price = offer.price;
      if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) continue;
      const list = grouped.get(row.analysisId) ?? [];
      list.push({
        analysisId: row.analysisId,
        car: `${row.brand} ${row.model} ${row.year}`,
        title: offer.title || "anúncio",
        url: offer.url ?? null,
        source: offer.source ?? null,
        status: offer.status === "sumiu" ? "sumiu" : "ativo",
        price,
        medianNow,
        deltaPct: priceDeltaPct(price, medianNow),
        below: (priceDeltaPct(price, medianNow) ?? 0) < 0,
        lastSeenAt: offer.lastSeenAt ?? offer.firstAt ?? "",
        disappearedAt: offer.disappearedAt ?? null,
        events: Array.isArray(offer.events) ? offer.events : [],
      });
      grouped.set(row.analysisId, list);
    }
  }

  const allCars = buildPriceWatchCars(
    rows.map((row) => ({ ...row, offers: grouped.get(row.analysisId) ?? [] })),
  );
  const ranked = rankPriceWatchCars(allCars, params);
  const detail = params.analysisId
    ? (allCars.find((car) => car.analysisId === params.analysisId) ?? null)
    : null;
  const brands = [...new Set(allCars.map((car) => car.brand))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
  const models = [...new Set(allCars.map((car) => car.model))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
  return { ...ranked, detail, brands, models };
}
