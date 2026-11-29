import { and, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { gemini, groq, type LlmResult } from "./llm";
import {
  batchWindow,
  cleanDetails,
  consumoLabel,
  desempenhoLabel,
  extractJson,
  isManualCar,
  reliabilityCap,
} from "./pure";
import { RANKING_UPDATE_SCHEMA, rankingPrompt } from "./prompts";
import { clamp, CRITERIA, median } from "./ranking";
import { analyses, cars, offers, rankingState, scores } from "./schema";

/** Preço, consumo e manutenção quando há nota são calculados; a IA só revisa o resto. */
const CALCULATED = new Set(["preco", "consumo", "manutencao"]);
const REVIEWED: string[] = CRITERIA.filter((c) => !CALCULATED.has(c.id)).map((c) => c.id);

type Update = { analysisId?: unknown; scores?: unknown };

export type RankingRefreshResult = {
  updated: number;
  cars: number;
  total: number;
  done: boolean;
  next: number | null;
  at: string;
  model: string;
};

/**
 * Recalcula um lote com IA. Cada chamada Gemini leva ~30 s, então o chamador
 * percorre os lotes; cada lote já grava a hora do ranking.
 */
export async function refreshRanking(offset = 0, limit = 8): Promise<RankingRefreshResult> {
  const d = db();
  const [rows, offerRows, scoreRows] = await Promise.all([
    d
      .select({
        id: analyses.id,
        budget: analyses.budget,
        median: analyses.marketMedian,
        fipe: analyses.fipePrice,
        meta: analyses.meta,
        brand: cars.brand,
        model: cars.model,
        year: cars.year,
        fipeCode: cars.fipeCode,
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

  const eligible = rows.filter((r) => !isManualCar(r.model, r.fipeCode));
  const now = new Date();
  const total = eligible.length;
  const { start, end, done, next } = batchWindow(offset, limit, total);
  const batch = eligible.slice(start, end);
  const ids = new Set(batch.map((r) => r.id));
  const allIds = new Set(eligible.map((r) => r.id));
  const modelById = new Map(eligible.map((r) => [r.id, r.model]));
  const payload = batch.map((r) => {
    const own = offerRows.filter((o) => o.analysisId === r.id);
    const priced = own
      .filter((o) => !o.auction && o.price && o.price > 0)
      .map((o) => o.price as number);
    const details = cleanDetails((r.meta as { details?: unknown } | null)?.details, {
      model: r.model,
      year: r.year,
    });
    return {
      id: r.id,
      carro: `${r.brand} ${r.model} ${r.year}`,
      orcamento: Math.round(r.budget),
      fipe: r.fipe ? Math.round(r.fipe) : null,
      precoAtual: r.median ? Math.round(r.median) : null,
      consumo: consumoLabel(details) ?? "n/d",
      consumoFonte: details?.consumo?.fonte ?? "n/d",
      desempenho: desempenhoLabel(details) ?? "n/d",
      desempenhoFonte: details?.desempenho?.fonte ?? "n/d",
      manutencao: details?.manutencao
        ? {
            nota: details.manutencao.nota ?? "n/d",
            pecas: details.manutencao.pecas ?? "n/d",
            revisao: details.manutencao.revisao ?? "n/d",
          }
        : "n/d",
      observacoes: {
        bons: details?.observacoes?.bons ?? [],
        ruins: details?.observacoes?.ruins ?? [],
      },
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
  if (batch.length) {
    const prompt = rankingPrompt(payload);
    let result: LlmResult;
    try {
      result = await gemini(prompt, RANKING_UPDATE_SCHEMA, 6000);
    } catch {
      // Gemini em alta demanda (503) não pode travar o ranking: usa o Groq.
      try {
        result = await groq(prompt, 6000);
      } catch {
        throw new Error("IA indisponível no momento (Gemini e Groq). Tente novamente em instantes.");
      }
    }
    model = result.model;
    updates.push(...(extractJson<{ updates?: Update[] }>(result.text).updates ?? []));
  }

  if (updates.length) {
    await d.transaction(async (tx) => {
      for (const update of updates) {
        const analysisId = Number(update.analysisId);
        if (!ids.has(analysisId) || !Array.isArray(update.scores)) continue;
        for (const raw of update.scores) {
          const item = raw as {
            id?: unknown;
            score?: unknown;
            rationale?: unknown;
            confidence?: unknown;
          };
          const criterion = String(item.id ?? "");
          if (!REVIEWED.includes(criterion)) continue;
          if (typeof item.score !== "number" || !Number.isFinite(item.score)) continue;
          let score = Math.round(clamp(item.score) * 10) / 10;
          let rationale = String(item.rationale ?? "").slice(0, 300);
          const confidence = item.confidence === "baixa" ? "baixa" : "ia";
          if (criterion === "confiabilidade") {
            const cap = reliabilityCap(modelById.get(analysisId) ?? "", score);
            if (cap) {
              score = cap.score;
              rationale = cap.rationale;
            }
          }
          await tx
            .insert(scores)
            .values({ analysisId, criterion, score, rationale, confidence })
            .onConflictDoUpdate({
              target: [scores.analysisId, scores.criterion],
              set: { score, rationale, confidence },
            });
          changed++;
        }
      }
    });
  }

  // Grava a cada lote: se a função for cortada por timeout, o ranking já avançou.
  const notas = scoreRows.filter((s) => allIds.has(s.analysisId)).length;
  const detail = `${notas} nota(s) · ${total} ficha(s) · ${model}`;
  await d
    .insert(rankingState)
    .values({ id: 1, updatedAt: now, detail })
    .onConflictDoUpdate({ target: rankingState.id, set: { updatedAt: now, detail } });

  return {
    updated: changed,
    cars: batch.length,
    total,
    done,
    next,
    at: now.toISOString(),
    model,
  };
}
