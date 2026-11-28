import { cleanWeights } from "./ranking.ts";

/** Célula CSV: aspas quando tem separador, quebra de linha ou aspas. */
export function csvCell(value: unknown): string {
  if (value == null) return "";
  const text = typeof value === "number" ? String(value).replace(".", ",") : String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Excel pt-BR: `;` como separador, vírgula decimal e BOM para os acentos. */
export function toCsv(rows: unknown[][]): string {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(";")).join("\r\n")}\r\n`;
}

export function weightsParam(weights: Record<string, number>) {
  return Object.entries(weights)
    .map(([id, w]) => `${id}:${w}`)
    .join(",");
}

/** Pesos vêm da URL: só critérios conhecidos, 0–100, como na API. */
export function parseWeights(raw: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of raw?.split(",") ?? []) {
    const [id, value] = part.split(":");
    const n = Number(value);
    if (id && Number.isFinite(n)) out[id] = n;
  }
  return cleanWeights(out);
}

export function exportUrl(params: {
  scope: "ranking" | "analise" | "comparativo";
  id?: number;
  a?: string;
  b?: string;
  top?: number;
  weights?: Record<string, number>;
}) {
  const q = new URLSearchParams({ scope: params.scope });
  if (params.id) q.set("id", String(params.id));
  if (params.a) q.set("a", params.a);
  if (params.b) q.set("b", params.b);
  if (params.top) q.set("top", String(params.top));
  if (params.weights) q.set("w", weightsParam(params.weights));
  return `/api/export?${q.toString()}`;
}
