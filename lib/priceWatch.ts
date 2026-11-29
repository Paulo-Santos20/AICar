/** Leitura do histórico salvo — nunca raspa site e nunca altera a mediana. */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "./db";
import type { PriceEvent, PriceWatch } from "./priceHistory";
import { automaticCarFilter } from "./queries";
import { analyses, cars } from "./schema";

export type PriceWatchView = "todos" | "sumidos" | "abaixo";

export type PriceWatchRow = {
  analysisId: number;
  car: string;
  title: string;
  url: string | null;
  source: string | null;
  status: "ativo" | "sumiu";
  price: number;
  medianNow: number | null;
  deltaPct: number | null;
  below: boolean;
  lastSeenAt: string;
  disappearedAt: string | null;
  events: PriceEvent[];
};

/**
 * postgres-js já manda string JSON como jsonb; sem ::text::jsonb o `||` gera
 * array [meta antiga, string] em vez de mesclar o campo.
 */
export function priceWatchMeta(priceWatch: PriceWatch) {
  return sql`coalesce(${analyses.meta}, '{}'::jsonb) || ${JSON.stringify({ priceWatch })}::text::jsonb`;
}

export function priceWatchView(value: string | string[] | undefined): PriceWatchView {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "sumidos" || raw === "abaixo" ? raw : "todos";
}

export async function listPriceWatch(view: PriceWatchView) {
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

  const all: PriceWatchRow[] = [];
  for (const row of rows) {
    const watch = (row.meta as { priceWatch?: PriceWatch } | null)?.priceWatch;
    if (!watch || !Array.isArray(watch.offers)) continue;
    const medianNow = row.median ?? row.fipe ?? null;
    for (const offer of watch.offers) {
      if (!offer || typeof offer.key !== "string") continue;
      const price = offer.price;
      if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) continue;
      const deltaPct =
        medianNow && medianNow > 0 ? Math.round(((price - medianNow) / medianNow) * 1000) / 10 : null;
      all.push({
        analysisId: row.analysisId,
        car: `${row.brand} ${row.model} ${row.year}`,
        title: offer.title || "anúncio",
        url: offer.url ?? null,
        source: offer.source ?? null,
        status: offer.status === "sumiu" ? "sumiu" : "ativo",
        price,
        medianNow,
        deltaPct,
        below: deltaPct != null && deltaPct < 0,
        lastSeenAt: offer.lastSeenAt ?? offer.firstAt ?? "",
        disappearedAt: offer.disappearedAt ?? null,
        events: Array.isArray(offer.events) ? offer.events : [],
      });
    }
  }

  const counts = {
    todos: all.length,
    sumidos: all.filter((row) => row.status === "sumiu").length,
    abaixo: all.filter((row) => row.below).length,
  };

  const ordered = [...all].sort((a, b) => {
    if (a.status !== b.status) return a.status === "sumiu" ? -1 : 1;
    const deltaA = a.deltaPct ?? Number.POSITIVE_INFINITY;
    const deltaB = b.deltaPct ?? Number.POSITIVE_INFINITY;
    if (deltaA !== deltaB) return deltaA - deltaB;
    return (
      Date.parse(b.disappearedAt ?? b.lastSeenAt) - Date.parse(a.disappearedAt ?? a.lastSeenAt)
    );
  });

  const filtered =
    view === "sumidos"
      ? ordered.filter((row) => row.status === "sumiu")
      : view === "abaixo"
        ? ordered.filter((row) => row.below)
        : ordered;
  return { rows: filtered, counts };
}
