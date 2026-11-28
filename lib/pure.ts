/** Helpers puros, sem imports de DB/bundler — rodam no Node `--test` direto. */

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
