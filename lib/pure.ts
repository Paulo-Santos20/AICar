/** Helpers puros, sem imports de DB/bundler — rodam no Node `--test` direto. */

export const RATE_WINDOW_MS = 10 * 60_000;
export const RATE_MAX = 3;

/** Decide se `count` carros cabem na janela; o que sobra vai para a fila. */
export function rateWindow(hits: number[], count: number, now = Date.now()) {
  const recent = hits.filter((t) => now - t < RATE_WINDOW_MS);
  return { recent, allowed: recent.length + count <= RATE_MAX };
}

/** Preço escrito no trecho do Tavily: R$ 58.506 ou R$ 58506,00. */
export function priceFromSnippet(text: string): number | null {
  const m = text.match(/R\$\s*(\d{1,3}(?:\.\d{3})+|\d{4,})(?:,\d{2})?/);
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** Sem FIPE, aceita apenas faixa plausível de carro brasileiro. */
export function plausiblePrice(price: number | null, fipe: number | null) {
  if (!price || price <= 0) return false;
  if (!fipe || fipe <= 0) return price >= 5000 && price <= 5_000_000;
  return price >= fipe * 0.5 && price <= fipe * 2;
}

export function priceCondition(text: string, fallback: "usado" | "novo") {
  if (/zero km|seminovo|\bnovo\b/i.test(text)) return "novo" as const;
  if (/\busado\b|\busada\b/i.test(text)) return "usado" as const;
  return fallback;
}

/** Compara links ignorando barra final, query e hash — o modelo copia com variações. */
export function canonicalUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return `${u.origin}${u.pathname.replace(/\/$/, "")}`;
  } catch {
    return null;
  }
}

export function extractJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Resposta do modelo sem JSON");
  return JSON.parse(raw.slice(start, end + 1)) as T;
}

/** A FIPE devolve `codigo` ora string, ora number. */
export function normalizeFipe<T extends { codigo: unknown }>(rows: T[]) {
  return rows.map((r) => ({ ...r, codigo: String(r.codigo) }));
}

export type PickedCar = {
  brandCode: string;
  brandName: string;
  modelCode: string;
  modelName: string;
  yearCode: string;
  yearName: string;
};

/** Formato achatado esperado por POST /api/analyses — sem wrapper `car`. */
export function buildCarPayloads(picked: PickedCar[], now = new Date()) {
  return picked.map((p) => {
    const yearNum =
      p.yearCode === "32000" ? now.getFullYear() : Number(p.yearCode.split("-")[0]);
    const fuel = p.yearName.replace(/^\d{4}\s*/, "").trim() || null;
    return {
      brand: p.brandName,
      model: p.modelName,
      year: yearNum,
      version: p.modelName,
      fuel,
      fipeCode: null,
      fipe: { brand: p.brandCode, model: p.modelCode, year: p.yearCode },
    };
  });
}
