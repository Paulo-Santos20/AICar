import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "./db";
import { analyses, analysisQueue, cars, offers, runs, scores, type Completeness } from "./schema";
import {
  carGroupKey,
  cleanDetails,
  dealDiscount,
  MANUAL_FIPE_CODES,
  reliabilityCap,
  type CarDetails,
} from "./pure";
import { composite, consumoScore, priceScore } from "./ranking";

export type CarRow = typeof cars.$inferSelect;
export type AnalysisRow = typeof analyses.$inferSelect;

/** Filtro único de câmbio: automático/CVT, exceto códigos FIPE manuais conhecidos. */
const manualCodes = [...MANUAL_FIPE_CODES].map((code) => sql`${code}`);
export const automaticCarFilter = sql`(${cars.model} ilike '%aut%' or ${cars.model} ilike '%cvt%') and ${cars.model} not ilike '%mec.%' and ${cars.model} not ilike '%manual%' and coalesce(${cars.fipeCode}, '') not in (${sql.join(manualCodes, sql`, `)})`;

/**
 * Modelos em decisão: só estes são varridos pela extensão e pelo cron de preço.
 * HB20 cobre HB20S/HB20X; Onix cobre Onix Plus/Sedan.
 */
export const FOCUS_MODELS = ["yaris", "etios", "onix", "hb20", "polo", "fit"] as const;

export const focusCarFilter = sql`(${sql.join(
  FOCUS_MODELS.map((model) => sql`${cars.model} ilike ${`%${model}%`}`),
  sql` or `,
)})`;

export type AnalyzedCar = {
  analysis: AnalysisRow;
  car: CarRow;
  scores: Record<string, number>;
  composite: number;
  price: number | null;
  lastPriceAt: Date | null;
  summary: string;
};

export type DisplayedAnalyzedCar = AnalyzedCar & {
  repeatCount: number;
  siblings: { id: number; createdAt: Date }[];
};

/** Agrupa só para exibição: o mesmo carro em fichas repetidas vira um card. */
export function groupAnalyzedCars(rows: AnalyzedCar[]): DisplayedAnalyzedCar[] {
  const fallback = (row: AnalyzedCar) =>
    carGroupKey({ fipeCode: null, model: row.car.model, year: row.car.year });
  const codeByFallback = new Map<string, string>();
  for (const row of rows) {
    const key = carGroupKey(row.car);
    if (key.startsWith("code:")) codeByFallback.set(fallback(row), key);
  }

  const groups = new Map<string, AnalyzedCar[]>();
  for (const row of rows) {
    const own = carGroupKey(row.car);
    const key = own.startsWith("code:") ? own : (codeByFallback.get(fallback(row)) ?? own);
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  return [...groups.values()]
    .map((list) => {
      const main =
        list.find(
          (r) => r.analysis.status === "complete" || r.analysis.status === "partial",
        ) ?? list[0];
      return {
        ...main,
        repeatCount: list.length,
        siblings: list
          .filter((r) => r.analysis.id !== main.analysis.id)
          .map((r) => ({ id: r.analysis.id, createdAt: r.analysis.createdAt })),
      };
    })
    .sort((a, b) => b.composite - a.composite);
}

function priceOf(analysis: AnalysisRow) {
  return analysis.marketMedian ?? analysis.fipePrice ?? null;
}

function buildScores(
  analysis: AnalysisRow,
  rows: { criterion: string; score: number }[],
  details: CarDetails | null,
  model: string,
) {
  const map: Record<string, number> = {};
  for (const r of rows) map[r.criterion] = r.score;
  map.preco = priceScore(priceOf(analysis), analysis.budget);
  if (details?.consumo?.cidade != null) map.consumo = consumoScore(details.consumo.cidade);
  if (details?.manutencao?.nota != null) map.manutencao = details.manutencao.nota;
  const cap = reliabilityCap(model, map.confiabilidade);
  if (cap) map.confiabilidade = cap.score;
  return map;
}

/** Function morta no meio da análise não pode ficar "rodando" para sempre. */
export async function sweepStale() {
  await db()
    .update(analyses)
    .set({ status: "failed", errorReason: "análise interrompida (timeout)" })
    .where(
      and(eq(analyses.status, "running"), lt(analyses.createdAt, new Date(Date.now() - 180_000))),
    );
}

/** Última análise de cada carro — o dashboard nunca reanalisa sozinho. */
export async function analyzedCars(): Promise<AnalyzedCar[]> {
  const d = db();
  await sweepStale();
  const [rows, queued] = await Promise.all([
    d
      .select({ a: analyses, c: cars })
      .from(analyses)
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(automaticCarFilter)
      .orderBy(desc(analyses.createdAt)),
    d
      .select({ id: sql<string>`${analysisQueue.payload}->>'analysisId'` })
      .from(analysisQueue)
      .where(
        and(
          eq(analysisQueue.kind, "price"),
          sql`${analysisQueue.status} in ('pending', 'running')`,
        ),
      ),
  ]);

  // Na fila de checagem de preço, a ficha ainda não está pronta para a grade.
  const hidden = new Set(queued.map((q) => Number(q.id)).filter(Number.isInteger));
  const hiddenCars = new Set<number>();
  const latest = new Map<number, (typeof rows)[number]>();
  for (const row of rows) {
    if (hidden.has(row.a.id)) hiddenCars.add(row.c.id);
    if (hiddenCars.has(row.c.id)) continue;
    if (!latest.has(row.c.id)) latest.set(row.c.id, row);
  }
  const ids = [...latest.values()].map((r) => r.a.id);
  const [scoreRows, priceDates] = await Promise.all([
    ids.length ? d.select().from(scores).where(inArray(scores.analysisId, ids)) : [],
    ids.length
      ? d
          .select({ analysisId: offers.analysisId, at: sql<string>`max(${offers.capturedAt})` })
          .from(offers)
          .where(inArray(offers.analysisId, ids))
          .groupBy(offers.analysisId)
      : [],
  ]);

  const byAnalysis = new Map<number, { criterion: string; score: number }[]>();
  for (const s of scoreRows) {
    const list = byAnalysis.get(s.analysisId) ?? [];
    list.push({ criterion: s.criterion, score: s.score });
    byAnalysis.set(s.analysisId, list);
  }
  const byPriceDate = new Map(
    priceDates.map((r) => [r.analysisId, r.at ? new Date(r.at) : null]),
  );

  return [...latest.values()]
    .map(({ a, c }) => {
      const details = cleanDetails((a.meta as { details?: unknown } | null)?.details, {
        model: c.model,
        year: c.year,
      });
      const map = buildScores(a, byAnalysis.get(a.id) ?? [], details, c.model);
      return {
        analysis: a,
        car: c,
        scores: map,
        composite: composite(map, a.weights),
        price: priceOf(a),
        lastPriceAt: byPriceDate.get(a.id) ?? null,
        summary: String((a.meta as { summary?: string } | null)?.summary ?? ""),
      };
    })
    .sort((x, y) => y.composite - x.composite);
}

export async function getAnalysis(id: number) {
  const d = db();
  const [row] = await d
    .select({ a: analyses, c: cars })
    .from(analyses)
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(and(eq(analyses.id, id), automaticCarFilter))
    .limit(1);
  if (!row) return null;

  const [scoreRows, offerRows, runRows] = await Promise.all([
    d.select().from(scores).where(eq(scores.analysisId, id)),
    d.select().from(offers).where(eq(offers.analysisId, id)).orderBy(desc(offers.price)),
    d.select().from(runs).where(eq(runs.analysisId, id)).orderBy(runs.id),
  ]);

  const details = cleanDetails(
    (row.a.meta as { details?: unknown } | null)?.details,
    { model: row.c.model, year: row.c.year },
  );
  const map = buildScores(
    row.a,
    scoreRows.map((s) => ({ criterion: s.criterion, score: s.score })),
    details,
    row.c.model,
  );

  return {
    analysis: row.a,
    car: row.c,
    scores: scoreRows,
    scoreMap: map,
    composite: composite(map, row.a.weights),
    offers: offerRows,
    runs: runRows,
    price: priceOf(row.a),
  };
}

/** Fichas que a extensão varre, na ordem do próximo lote. */
export async function extensionCarRows() {
  return db()
    .select({ a: analyses, c: cars })
    .from(analyses)
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(and(sql`${analyses.status} in ('complete', 'partial')`, automaticCarFilter, focusCarFilter))
    .orderBy(sql`${analyses.lastPriceCheckAt} nulls first`, analyses.id);
}

export type BestDeal = { analysisId: number; price: number; discount: number };

/** Melhor oferta (10%+ abaixo da FIPE, fora de leilão) por análise. */
export async function bestDeals(ids: number[]): Promise<Map<number, BestDeal>> {
  const out = new Map<number, BestDeal>();
  if (!ids.length) return out;
  const rows = await db()
    .select({ analysisId: offers.analysisId, price: offers.price, fipe: analyses.fipePrice })
    .from(offers)
    .innerJoin(analyses, eq(offers.analysisId, analyses.id))
    .where(
      and(
        inArray(offers.analysisId, ids),
        inArray(offers.kind, ["grounding", "manual"]),
        eq(offers.auction, false),
        sql`${offers.url} is not null`,
      ),
    );
  for (const row of rows) {
    const discount = dealDiscount(row.price, row.fipe);
    if (discount == null) continue;
    const current = out.get(row.analysisId);
    if (!current || discount > current.discount) {
      out.set(row.analysisId, {
        analysisId: row.analysisId,
        price: row.price as number,
        discount,
      });
    }
  }
  return out;
}

export async function runningCount() {
  await sweepStale();
  const rows = await db()
    .select({ id: analyses.id })
    .from(analyses)
    .where(eq(analyses.status, "running"));
  return rows.length;
}

export async function recentRuns(limit = 40) {
  return db()
    .select({ run: runs, car: cars, analysisId: analyses.id })
    .from(runs)
    .innerJoin(analyses, eq(runs.analysisId, analyses.id))
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .orderBy(desc(runs.id))
    .limit(limit);
}

export type { Completeness };
