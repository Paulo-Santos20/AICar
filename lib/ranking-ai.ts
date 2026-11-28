import { and, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { gemini } from "./llm";
import { extractJson } from "./pure";
import { RANKING_UPDATE_SCHEMA, rankingPrompt } from "./prompts";
import { clamp, CRITERIA, median } from "./ranking";
import { analyses, cars, offers, rankingState, scores } from "./schema";

/** "preco" é calculado pela mediana atual; a IA só revisa notas qualitativas. */
const REVIEWED: string[] = CRITERIA.filter((c) => c.id !== "preco").map((c) => c.id);

type Update = { analysisId?: unknown; scores?: unknown };

/** Recalcula as notas com IA e grava a hora em que o ranking foi atualizado. */
export async function refreshRanking() {
  const d = db();
  const [rows, offerRows, scoreRows] = await Promise.all([
    d
      .select({
        id: analyses.id,
        budget: analyses.budget,
        median: analyses.marketMedian,
        fipe: analyses.fipePrice,
        brand: cars.brand,
        model: cars.model,
        year: cars.year,
      })
      .from(analyses)
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(
        and(
          sql`${analyses.status} in ('complete', 'partial')`,
          sql`${cars.model} not ilike '%mec.%'`,
          sql`${cars.model} not ilike '%manual%'`,
        ),
      )
      .orderBy(analyses.id),
    d.select({
      analysisId: offers.analysisId,
      kind: offers.kind,
      price: offers.price,
      auction: offers.auction,
    }).from(offers),
    d.select().from(scores),
  ]);

  const now = new Date();
  const ids = new Set(rows.map((r) => r.id));
  const payload = rows.map((r) => {
    const own = offerRows.filter((o) => o.analysisId === r.id);
    const priced = own
      .filter((o) => !o.auction && o.price && o.price > 0)
      .map((o) => o.price as number);
    return {
      id: r.id,
      carro: `${r.brand} ${r.model} ${r.year}`,
      orcamento: Math.round(r.budget),
      fipe: r.fipe ? Math.round(r.fipe) : null,
      precoAtual: r.median ? Math.round(r.median) : null,
      notas: Object.fromEntries(
        scoreRows.filter((s) => s.analysisId === r.id).map((s) => [s.criterion, s.score]),
      ),
      ofertas: {
        total: own.length,
        manuais: own.filter((o) => o.kind === "manual").length,
        leiloes: own.filter((o) => o.auction).length,
        min: priced.length ? Math.round(Math.min(...priced)) : null,
        max: priced.length ? Math.round(Math.max(...priced)) : null,
        mediana: median(priced),
      },
    };
  });

  let changed = 0;
  let model = "sem IA";
  const updates: Update[] = [];
  // Lote pequeno: a resposta completa de 44 carros estoura o teto de tokens e
  // deixava parte das fichas com a justificativa antiga.
  for (let i = 0; i < payload.length; i += 12) {
    const result = await gemini(
      rankingPrompt(payload.slice(i, i + 12)),
      RANKING_UPDATE_SCHEMA,
      6000,
    );
    model = result.model;
    updates.push(...(extractJson<{ updates?: Update[] }>(result.text).updates ?? []));
  }

  if (updates.length) {
    await d.transaction(async (tx) => {
      for (const update of updates) {
        const analysisId = Number(update.analysisId);
        if (!ids.has(analysisId) || !Array.isArray(update.scores)) continue;
        for (const raw of update.scores) {
          const item = raw as { id?: unknown; score?: unknown; rationale?: unknown };
          const criterion = String(item.id ?? "");
          if (!REVIEWED.includes(criterion)) continue;
          if (typeof item.score !== "number" || !Number.isFinite(item.score)) continue;
          const score = Math.round(clamp(item.score) * 10) / 10;
          const rationale = String(item.rationale ?? "").slice(0, 300);
          await tx
            .insert(scores)
            .values({ analysisId, criterion, score, rationale, confidence: "ia" })
            .onConflictDoUpdate({
              target: [scores.analysisId, scores.criterion],
              set: { score, rationale, confidence: "ia" },
            });
          changed++;
        }
      }
    });
  }

  const detail = `${changed} nota(s) · ${rows.length} ficha(s) · ${model}`;
  await d
    .insert(rankingState)
    .values({ id: 1, updatedAt: now, detail })
    .onConflictDoUpdate({ target: rankingState.id, set: { updatedAt: now, detail } });

  return { updated: changed, cars: rows.length, at: now.toISOString(), model };
}
