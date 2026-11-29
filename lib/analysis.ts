import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { price as fipePrice, resolveCar } from "./fipe";
import { extractJson, gemini, groq, KeyError } from "./llm";
import { APPROVED_SOURCES } from "./collect";
import { canonicalUrl, cleanDetails, isPernambuco, searchYear, stateFromUrl } from "./pure";
import { isListingPage } from "./scrape";
import { webSearch, type SearchHit } from "./search";
import { reviewPrompt, researchPrompt, type CarInput } from "./prompts";
import { clamp, cleanWeights, median } from "./ranking";
import { analyses, cars, offers as offersTable, runs, scores as scoresTable } from "./schema";

export type ProgressEvent =
  | { type: "step"; step: string; status: "start" | "ok" | "warn" | "fail"; detail?: string }
  | { type: "done"; analysisId: number }
  | { type: "error"; message: string };

export type AnalysisInput = {
  car: CarInput & { fipeCode?: string | null };
  fipe?: { brand: string; model: string; year: string } | null;
  minYear?: number;
  budget: number;
  weights?: Record<string, number>;
};

const CriterionSchema = z.object({
  id: z.string(),
  score: z.number(),
  rationale: z.string().nullish(),
  confidence: z.string().nullish(),
});

const ResearchSchema = z.object({
  criteria: z.array(CriterionSchema).default([]),
  offers: z
    .array(
      z.object({
        title: z.string(),
        price: z.unknown().optional(),
        url: z.unknown().optional(),
        source: z.unknown().optional(),
      }),
    )
    .default([]),
  summary: z.string().nullish(),
  notes: z.string().nullish(),
  details: z.unknown().optional(),
});

type Research = z.infer<typeof ResearchSchema>;
type ScoreRow = { id: string; score: number; rationale: string; confidence: string };

const REVIEWED = [
  "manutencao",
  "consumo",
  "confiabilidade",
  "revenda",
  "conforto",
  "tecnologia",
  "desempenho",
  "uso",
];

function toPrice(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.round(value);
  if (typeof value === "string") {
    const n = Number(value.replace(/[^\d,.]/g, "").replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
  }
  return null;
}

function toUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return /^https?:\/\//i.test(value.trim()) ? value.trim() : null;
}

function normalizeCriteria(research: Research): ScoreRow[] {
  const seen = new Set<string>();
  const out: ScoreRow[] = [];
  for (const c of research.criteria) {
    if (!REVIEWED.includes(c.id) || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push({
      id: c.id,
      score: Math.round(clamp(c.score) * 10) / 10,
      rationale: (c.rationale ?? "").trim(),
      confidence: (c.confidence ?? "media").toLowerCase(),
    });
  }
  return out;
}

/** Discorda em 2+ pontos? Média as duas e rebaixa a confiança. */
function mergeScores(primary: ScoreRow[], review: ScoreRow[]): ScoreRow[] {
  const byId = new Map(review.map((r) => [r.id, r]));
  return primary.map((p) => {
    const r = byId.get(p.id);
    if (!r || Math.abs(p.score - r.score) < 2) return p;
    return {
      ...p,
      score: Math.round(((p.score + r.score) / 2) * 10) / 10,
      confidence: "baixa",
      rationale: `${p.rationale} · revisão Groq: ${r.rationale || "nota divergente"}`,
    };
  });
}

export async function runAnalysis(
  input: AnalysisInput,
  emit: (event: ProgressEvent) => void,
): Promise<number> {
  const d = db();
  const { car } = input;
  const weights = cleanWeights(input.weights);

  // Carro sem versão da FIPE (ex.: "Onix 2016") vira a versão específica antes
  // de buscar: o anúncio precisa do nome completo para achar o preço certo.
  let fipeInput = input.fipe ?? null;
  if (!fipeInput) {
    const resolved = await resolveCar(car.brand, car.model, car.year).catch(() => null);
    if (resolved) {
      car.model = resolved.name;
      car.version = resolved.name;
      car.year = resolved.yearModel;
      car.fuel = resolved.fuel || car.fuel;
      car.fipeCode = resolved.fipeCode;
      fipeInput = {
        brand: resolved.brandCode,
        model: resolved.modelCode,
        year: resolved.yearCode,
      };
    }
  }

  const existing = await d
    .select({ id: cars.id })
    .from(cars)
    .where(
      and(
        eq(cars.brand, car.brand),
        eq(cars.model, car.model),
        eq(cars.year, car.year),
        eq(sql`coalesce(${cars.version}, '')`, car.version ?? ""),
      ),
    )
    .limit(1);
  let carId = existing[0]?.id;
  if (!carId) {
    const [created] = await d
      .insert(cars)
      .values({
        fipeCode: car.fipeCode ?? null,
        brand: car.brand,
        model: car.model,
        version: car.version ?? null,
        year: car.year,
        fuel: car.fuel ?? null,
      })
      .returning({ id: cars.id });
    carId = created.id;
  }

  const [analysis] = await d
    .insert(analyses)
    .values({ carId, budget: input.budget, weights, status: "running" })
    .returning({ id: analyses.id });
  const analysisId = analysis.id;

  try {
    // 01 · FIPE
    let fipe: number | null = null;
    let fipeRef = "";
    if (fipeInput) {
      emit({ type: "step", step: "fipe", status: "start" });
      const t = Date.now();
      try {
        const p = await fipePrice(fipeInput.brand, fipeInput.model, fipeInput.year);
        fipe = p.price;
        fipeRef = p.reference;
        if (p.fipeCode && !car.fipeCode) {
          await d.update(cars).set({ fipeCode: p.fipeCode }).where(eq(cars.id, carId));
        }
        await d.insert(runs).values({
          analysisId,
          provider: "fipe",
          status: "ok",
          latencyMs: Date.now() - t,
          detail: `R$ ${p.price.toFixed(0)} · ${p.reference}`,
        });
        emit({
          type: "step",
          step: "fipe",
          status: "ok",
          detail: `R$ ${p.price.toLocaleString("pt-BR")} · ${p.reference}`,
        });
      } catch (err) {
        await d.insert(runs).values({
          analysisId,
          provider: "fipe",
          status: "failed",
          latencyMs: Date.now() - t,
          errorCode: "fipe",
          detail: (err as Error).message,
        });
        emit({ type: "step", step: "fipe", status: "warn", detail: "FIPE indisponível" });
      }
    }

    // 02 · Busca na web (Tavily)
    emit({ type: "step", step: "busca", status: "start" });
    const tSearch = Date.now();
    const yearHint = searchYear(car.year, input.minYear);
    const yearRule = input.minYear
      ? `\n\nANO MÍNIMO: use somente veículos ${input.minYear} ou mais novos.`
      : "";
    const queries = [
      `${car.brand} ${car.model} ${yearHint} câmbio automático preço usado à venda anúncio`,
      `${car.brand} ${car.model} ${yearHint} câmbio automático problemas manutenção consumo confiabilidade`,
    ];
    const found = await Promise.allSettled(queries.map((q) => webSearch(q, 6)));
    const seenUrl = new Set<string>();
    let hits: SearchHit[] = [];
    const searchErrors: string[] = [];
    let searchStatus: number | null = null;
    for (const result of found) {
      if (result.status !== "fulfilled") {
        searchStatus = (result.reason as Error & { status?: number })?.status ?? searchStatus;
        searchErrors.push((result.reason as Error)?.message ?? "busca falhou");
        continue;
      }
      for (const hit of result.value) {
        const key = hit.url.replace(/\/$/, "");
        if (seenUrl.has(key)) continue;
        seenUrl.add(key);
        hits.push(hit);
      }
    }
    hits = hits.slice(0, 10);
    const searched = hits.length > 0;
    await d.insert(runs).values({
      analysisId,
      provider: "tavily",
      status: searched ? "ok" : searchErrors.length ? "failed" : "partial",
      latencyMs: Date.now() - tSearch,
      errorCode: searchErrors.length ? "tavily" : null,
      httpStatus: searchStatus,
      detail: searchErrors.length
        ? `${searchErrors[0]} (${queries.length - searchErrors.length}/${queries.length} ok)`
        : `${hits.length} resultados · ${queries.length} consultas`,
    });
    emit({
      type: "step",
      step: "busca",
      status: searched ? "ok" : "warn",
      detail: searchErrors.length ? searchErrors[0] : `${hits.length} resultados`,
    });

    // 03 · Gemini estrutura
    emit({ type: "step", step: "gemini", status: "start" });
    const tGemini = Date.now();
    const g = await gemini(researchPrompt(car, input.budget, fipe, hits) + yearRule, undefined, 6000);
    await d.insert(runs).values({
      analysisId,
      provider: "gemini",
      keySlot: g.slot,
      status: "ok",
      httpStatus: 200,
      latencyMs: Date.now() - tGemini,
      attempts: g.attempts,
      detail: `${g.model} · ${g.label}`,
    });
    const parsed = ResearchSchema.safeParse(extractJson<unknown>(g.text));
    if (!parsed.success) throw new Error("Gemini devolveu JSON fora do formato");
    let criteria = normalizeCriteria(parsed.data);
    let offers = parsed.data.offers;
    let reviewNotes: string | null = null;
    let reviewDetails: unknown = null;
    emit({
      type: "step",
      step: "gemini",
      status: "ok",
      detail: `#${g.slot} ${g.label} · ${criteria.length} critérios · ${offers.length} ofertas`,
    });

    // 04 · Groq revisor
    emit({ type: "step", step: "groq", status: "start" });
    const tGroq = Date.now();
    try {
      const r = await groq(reviewPrompt(car, input.budget, parsed.data) + yearRule);
      const review = ResearchSchema.safeParse(extractJson<unknown>(r.text));
      if (review.success) {
        criteria = mergeScores(criteria, normalizeCriteria(review.data));
        reviewNotes = review.data.notes ?? null;
        reviewDetails = review.data.details ?? null;
        const urls = new Set(offers.map((o) => toUrl(o.url)).filter(Boolean));
        offers = [...offers, ...review.data.offers.filter((o) => !urls.has(toUrl(o.url)))];
        await d.insert(runs).values({
          analysisId,
          provider: "groq",
          keySlot: r.slot,
          status: "ok",
          httpStatus: 200,
          latencyMs: Date.now() - tGroq,
          attempts: r.attempts,
          detail: `${r.model} · ${r.label}`,
        });
        emit({
          type: "step",
          step: "groq",
          status: "ok",
          detail: `#${r.slot} ${r.label} · revisão aplicada`,
        });
      } else {
        throw new Error("JSON do revisor fora do formato");
      }
    } catch (err) {
      await d.insert(runs).values({
        analysisId,
        provider: "groq",
        status: "failed",
        latencyMs: Date.now() - tGroq,
        httpStatus: err instanceof KeyError ? err.status : null,
        errorCode: "groq",
        detail: (err as Error).message,
      });
      emit({ type: "step", step: "groq", status: "warn", detail: "sem revisão, seguindo com Gemini" });
    }

    // 05 · Persistir
    if (!criteria.length) throw new Error("Nenhum critério retornado pelas IAs");

    await d.delete(scoresTable).where(eq(scoresTable.analysisId, analysisId));
    await d.insert(scoresTable).values(
      criteria.map((c) => ({
        analysisId,
        criterion: c.id,
        score: c.score,
        rationale: c.rationale,
        confidence: c.confidence,
      })),
    );

    const allowedUrls = new Set(hits.map((h) => canonicalUrl(h.url)).filter(Boolean));
    const seen = new Set<string>();
    const offerRows: (typeof offersTable.$inferInsert)[] = offers
      .map((o) => {
        // Só vale link que veio da busca: o modelo inventa URL com convicção.
        const raw = toUrl(o.url);
        const url = searched && raw && allowedUrls.has(canonicalUrl(raw)) ? raw : null;
        return {
          analysisId,
          title: o.title.slice(0, 180),
          price: toPrice(o.price),
          url,
          source: typeof o.source === "string" ? o.source.slice(0, 60) : null,
          kind: url ? ("grounding" as const) : ("estimate" as const),
          verified: Boolean(url),
        };
      })
      // Tabela FIPE é referência, não anúncio: não entra na mediana de mercado.
      .filter((o) => !/tabela-fipe|fipe\./i.test(o.url ?? ""))
      .filter((o) => {
        const key = o.url ?? `${o.title}|${o.price}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      // Só anúncio verificável de fonte aprovada: busca, FIPE e outro estado não entram.
      .filter((o) => {
        if (!o.url) return true;
        try {
          const host = new URL(o.url).hostname.replace(/^www\./, "");
          if (!APPROVED_SOURCES.some((s) => host === s || host.endsWith(`.${s}`))) return false;
          const state = stateFromUrl(o.url);
          return !isListingPage(o.url) && (!state || isPernambuco(state));
        } catch {
          return false;
        }
      })
      .slice(0, 12);

    if (fipe) {
      offerRows.unshift({
        analysisId,
        title: "FIPE — preço de referência",
        price: fipe,
        url: "https://veiculos.fipe.org.br/",
        source: "fipe",
        kind: "fipe" as const,
        verified: true,
      });
    }
    if (offerRows.length) await d.insert(offersTable).values(offerRows);

    const verifiedPrices = offerRows
      .filter((o) => o.verified && o.price && o.kind !== "fipe")
      .map((o) => o.price as number);
    const marketMedian = median(verifiedPrices);
    const verifiedCount = offerRows.filter((o) => o.verified && o.kind !== "fipe").length;

    const status = criteria.length >= 6 && verifiedCount > 0 ? "complete" : "partial";
    const missing: string[] = [];
    if (criteria.length < 8) missing.push(`${8 - criteria.length} critérios sem nota`);
    if (verifiedCount === 0) missing.push("nenhuma oferta com URL");
    if (!fipe) missing.push("preço FIPE");
    if (!searched) missing.push("busca sem resultados (Tavily)");

    await d
      .update(analyses)
      .set({
        status,
        fipePrice: fipe,
        marketMedian,
        finishedAt: new Date(),
        errorReason: missing.length ? missing.join("; ") : null,
        completeness: {
          criteria: `${criteria.length + 1}/9`,
          offers: `${verifiedCount}/${offerRows.length}`,
          missing,
        },
        meta: {
          summary: parsed.data.summary ?? "",
          review: reviewNotes,
          model: g.model,
          searched,
          fipeReference: fipeRef,
          details:
            cleanDetails(parsed.data.details, car) ?? cleanDetails(reviewDetails, car),
          sources: hits.map((h) => h.url).slice(0, 12),
        },
      })
      .where(eq(analyses.id, analysisId));

    emit({ type: "done", analysisId });
    return analysisId;
  } catch (err) {
    await d
      .update(analyses)
      .set({
        status: "failed",
        errorReason: (err as Error).message.slice(0, 300),
        finishedAt: new Date(),
      })
      .where(eq(analyses.id, analysisId));
    throw err;
  }
}
