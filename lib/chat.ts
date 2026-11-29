/** Contexto do chat: tudo vem do servidor, o cliente só envia escopo/ids/mensagens. */

import { brl } from "./format.ts";
import { cleanDetails, consumoLabel, desempenhoLabel } from "./pure.ts";
import { consumoScore, CRITERIA } from "./ranking.ts";

export type ChatScope = "analise" | "comparativo";
export type ChatRole = "user" | "assistant";
export type ChatMessage = { role: ChatRole; content: string };
export type ChatRow = {
  car: { brand: string; model: string; year: number };
  analysis: {
    id: number;
    budget: number;
    fipePrice: number | null;
    marketMedian: number | null;
    meta: unknown;
  };
  scores: { criterion: string; score: number; rationale: string | null }[];
  offers: {
    title: string;
    price: number | null;
    source: string | null;
    capturedAt: Date;
    mileageKm: number | null;
    condition: string | null;
    auction: boolean;
    kind: string;
  }[];
  price: number | null;
};

/** Ordem dos ids não troca a conversa do comparativo. */
export function chatKey(scope: ChatScope, ids: number[]) {
  if (scope === "analise") return `a:${ids[0]}`;
  return `c:${ids.slice().sort((a, b) => a - b).join("-")}`;
}

export function chatIds(scope: ChatScope, raw: unknown): number[] | null {
  const list = Array.isArray(raw) ? raw : [raw];
  const ids = list
    .map((v) => (typeof v === "number" ? v : Number(v)))
    .filter((n) => Number.isInteger(n) && n > 0);
  const unique = [...new Set(ids)];
  if (scope === "analise" && unique.length === 1) return unique;
  if (scope === "comparativo" && unique.length === 2) return unique.sort((a, b) => a - b);
  return null;
}

const n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

export function describeCar(row: ChatRow) {
  const { car, analysis, scores, offers } = row;
  const meta = (analysis.meta ?? {}) as { summary?: string; details?: unknown };
  const details = cleanDetails(meta.details, car);
  const byCriterion = new Map(scores.map((s) => [s.criterion, s]));

  const notas = CRITERIA.map((c) => {
    const s = byCriterion.get(c.id);
    const calculado =
      (c.id === "consumo" && details?.consumo?.cidade != null) ||
      (c.id === "manutencao" && details?.manutencao?.nota != null);
    const score =
      c.id === "consumo" && calculado
        ? consumoScore(details?.consumo?.cidade)
        : c.id === "manutencao" && calculado
          ? details?.manutencao?.nota
          : s?.score;
    return score != null
      ? `${c.label}: ${n(score)}/10 — ${(s?.rationale ?? "sem justificativa").slice(0, 160)}`
      : `${c.label}: n/d`;
  }).join("; ");

  const consumo = consumoLabel(details);
  const desempenho = desempenhoLabel(details);
  const usage = [
    consumo
      ? `consumo ${consumo} (fonte: ${details?.consumo?.fonte ?? "n/d"})`
      : "consumo n/d",
    desempenho
      ? `desempenho ${desempenho} (fonte: ${details?.desempenho?.fonte ?? "n/d"})`
      : "desempenho n/d",
    `IPVA ${details?.ipva?.valor != null ? brl(details.ipva.valor) : "n/d"}${
      details?.ipva?.estado ? ` (${details.ipva.estado})` : ""
    }`,
    `revisão 10 mil km ${details?.manutencao?.revisao != null ? brl(details.manutencao.revisao) : "n/d"}`,
  ].join("; ");

  const observacoes = [
    `bons: ${details?.observacoes?.bons.join(" | ") || "n/d"}`,
    `ruins: ${details?.observacoes?.ruins.join(" | ") || "n/d"}`,
  ].join("; ");

  const ofertas = offers.slice(0, 5).map((o) =>
    [
      o.title.slice(0, 100),
      o.price != null ? brl(o.price) : "preço n/d",
      o.source ?? "fonte n/d",
      o.capturedAt.toISOString().slice(0, 10),
      `${o.mileageKm != null ? `${o.mileageKm} km` : "km n/d"}${
        o.condition ? ` · ${o.condition}` : ""
      }`,
      o.auction ? "leilão (fora da mediana)" : "",
      o.kind === "manual" ? "preço digitado pelo usuário" : "",
    ]
      .filter(Boolean)
      .join(" · "),
  );

  return [
    `${car.brand} ${car.model} ${car.year} — análise #${analysis.id}`,
    `orçamento ${brl(analysis.budget)} · FIPE ${brl(analysis.fipePrice)} · mediana ${brl(
      analysis.marketMedian,
    )} · preço no score ${brl(row.price)}`,
    `notas: ${notas}`,
    `custos/uso: ${usage}`,
    `observações: ${observacoes}`,
    `resumo: ${meta.summary || "n/d"}`,
    `ofertas (${offers.length} no total, até 5 abaixo): ${ofertas.join(" / ") || "nenhuma"}`,
  ].join("\n");
}

export function chatSystem(scope: ChatScope, rows: ChatRow[]) {
  const titulo = scope === "analise" ? "esta ficha" : "este comparativo (duas fichas)";
  return `Você é o assistente do CARAÍ, um especialista em carros usados no Brasil. Responda perguntas sobre ${titulo} usando SOMENTE os dados abaixo, que vêm do banco do app.

REGRAS:
- Responda em português do Brasil, em até 4 frases curtas, sem markdown e sem perguntar de volta.
- Cite números quando eles existirem (preço, km/l, segundos, km/h, notas). Nunca arredonde ou invente.
- Se o dado não estiver aqui, diga explicitamente "não consta nos dados". Não use conhecimento geral para completar.
- Ao comparar, diga qual dos dois ganha no ponto perguntado e por quê, com o número de cada um.
- Preços de leilão ficam fora da mediana; preços digitados pelo usuário entram. Respeite isso.
- "confiança ia" significa estimativa da IA, não medição; sinalize quando for o caso.

DADOS:
${rows.map(describeCar).join("\n\n---\n\n")}`;
}
