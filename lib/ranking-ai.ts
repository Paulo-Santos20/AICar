import { eq, sql } from "drizzle-orm";
import { db } from "./db";
import { gemini } from "./llm";
import { extractJson, familyName } from "./pure";
import { clamp, CRITERIA, median } from "./ranking";
import { analyses, cars, offers, rankingState, scores } from "./schema";

/** "preco" é calculado pela mediana atual; a IA só revisa notas qualitativas. */
const REVIEWED: string[] = CRITERIA.filter((c) => c.id !== "preco").map((c) => c.id);

const UPDATE_SCHEMA = {
  type: "OBJECT",
  properties: {
    updates: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          analysisId: { type: "INTEGER" },
          scores: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: { id: { type: "STRING" }, score: { type: "NUMBER" } },
              required: ["id", "score"],
            },
          },
          rationale: { type: "STRING" },
        },
        required: ["analysisId", "scores", "rationale"],
      },
    },
  },
  required: ["updates"],
};

type Update = { analysisId?: unknown; scores?: unknown; rationale?: unknown };

function rankingPrompt(payload: unknown) {
  return `Você mantém o ranking de custo-benefício do CARAÍ. Revise as notas 0–10 dos critérios qualitativos de cada carro com base nos preços atuais (incluindo os digitados pelo usuário), na FIPE, no orçamento e nas estatísticas das ofertas.

DADOS:
${JSON.stringify(payload).slice(0, 12000)}

REGRAS:
1. Responda só JSON: {"updates":[{"analysisId":n,"scores":[{"id":"criterio","score":0}],"rationale":"1 frase em pt-BR"}]}.
2. Copie analysisId da lista. Nunca invente id nem critério. Não envie "preco": ele é calculado pelo sistema.
3. Devolva uma nota para TODOS os critérios de TODOS os carros da lista. Use os preços atuais (inclusive os manuais), a FIPE, o orçamento e o volume de ofertas. Sem evidência nova, devolva a nota atual.
4. rationale curto, em português, citando o que motivou a mudança.
5. Critérios permitidos: ${REVIEWED.join(", ")}.`;
}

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
      .where(sql`${analyses.status} in ('complete', 'partial')`)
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
      carro: `${r.brand} ${familyName(r.model)} ${r.year}`,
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
  if (payload.length) {
    const result = await gemini(rankingPrompt(payload), UPDATE_SCHEMA, 12000);
    model = result.model;
    const parsed = extractJson<{ updates?: Update[] }>(result.text);
    await d.transaction(async (tx) => {
      for (const update of parsed.updates ?? []) {
        const analysisId = Number(update.analysisId);
        if (!ids.has(analysisId) || !Array.isArray(update.scores)) continue;
        const rationale = String(update.rationale ?? "").slice(0, 300);
        for (const raw of update.scores) {
          const item = raw as { id?: unknown; score?: unknown };
          const criterion = String(item.id ?? "");
          if (!REVIEWED.includes(criterion)) continue;
          if (typeof item.score !== "number" || !Number.isFinite(item.score)) continue;
          const score = Math.round(clamp(item.score) * 10) / 10;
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
