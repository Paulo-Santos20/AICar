/** Helpers puros, sem imports de DB/bundler — rodam no Node `--test` direto. */

/** Ano literal na busca comum; "2016 ou mais novo" quando só há ano mínimo. */
export function searchYear(year: number, minYear?: number) {
  return minYear ? `${minYear} ou mais novo` : String(year);
}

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

export type CarCondition = "usado" | "seminovo" | "novo";

export function priceCondition(
  text: string,
  fallback: CarCondition,
  mileageKm: number | null = null,
): CarCondition {
  if (/semi[- ]?novo/i.test(text)) return "seminovo";
  if (/\bzero km\b|\b0 km\b|\bnovo\b|\bnova\b/i.test(text)) {
    // Anúncio com km rodados não é 0 km, mesmo quando veio da busca "zero km".
    return mileageKm ? "seminovo" : "novo";
  }
  if (/\busad[oa]\b/i.test(text)) return "usado";
  // Sem palavra-chave no texto, o fallback da busca ainda não vale para carro com km.
  if (mileageKm) return fallback === "novo" ? "seminovo" : fallback;
  return fallback;
}

/** Quilometragem do anúncio: 45.000 km, 45 mil km ou 45mil km. */
export function mileageFromText(text: string): number | null {
  const m = text.match(/(\d{1,3}(?:\.\d{3})+|\d{1,6})\s*(mil)?\s*km\b/i);
  if (!m) return null;
  const km = Number(m[1].replace(/\./g, "")) * (m[2] ? 1000 : 1);
  return Number.isFinite(km) && km > 0 && km < 1_000_000 ? Math.round(km) : null;
}

/** Faixas de km escolhidas no registro manual de preço. */
export const MILEAGE_BANDS = [
  { value: "zero", label: "0 km" },
  { value: "baixa", label: "baixa monta (até 30 mil km)" },
  { value: "media", label: "média monta (30 a 80 mil km)" },
  { value: "alta", label: "alta monta (acima de 80 mil km)" },
] as const;

export function mileageBandLabel(value: string | null | undefined) {
  return MILEAGE_BANDS.find((b) => b.value === value)?.label ?? null;
}

/** Km digitado no registro manual define a faixa (usada só na exibição). */
export function mileageBandFromKm(km: number | null | undefined) {
  if (km == null || !Number.isFinite(km) || km < 0) return null;
  if (km === 0) return "zero";
  if (km <= 30_000) return "baixa";
  if (km <= 80_000) return "media";
  return "alta";
}

/** Estado é independente da quilometragem; leilão carrega o subtipo. */
export const OFFER_STATES = [
  { value: "", label: "estado n/d" },
  { value: "novo", label: "novo" },
  { value: "seminovo", label: "seminovo" },
  { value: "usado", label: "usado" },
  { value: "leilao", label: "leilão" },
  { value: "leilao_pequena", label: "leilão · pequena monta" },
  { value: "leilao_media", label: "leilão · média monta" },
  { value: "leilao_grande", label: "leilão · grande monta" },
  { value: "leilao_financeira", label: "leilão · financeira" },
  { value: "leilao_sem_documento", label: "leilão · não consta documento" },
] as const;

export function offerState(value: string | null | undefined): {
  condition: string | null;
  auction: boolean;
} {
  if (value === "novo" || value === "seminovo" || value === "usado") {
    return { condition: value, auction: false };
  }
  const state = OFFER_STATES.find((s) => s.value === value);
  if (state && value?.startsWith("leilao")) {
    return { condition: state.label, auction: true };
  }
  return { condition: null, auction: false };
}

/** Leilão/salvado não é comparável por preço — sinaliza, mas fica fora da mediana. */
export function isAuction(text: string) {
  return /leil[aã]o|arrematad|lance|lote|salvad|sucata|recuper[aá]vel/i.test(text);
}

export function isPromotion(text: string) {
  return /promo[cç][aã]o|desconto|oferta|pre[cç]o baix|baixa de pre[cç]o/i.test(text);
}

/** Completude salva como "9/9" em analyses.completeness.criteria. */
export function completionPercent(criteria: string | null | undefined) {
  const m = criteria?.match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
  if (!m || Number(m[2]) <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((Number(m[1]) / Number(m[2])) * 100)));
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

const NAME_NOISE = /\b(hatch|flex|multifuel|\d{1,2}v|[45]p)\b\.?/gi;

function baseName(model: string, lower = true) {
  const value = lower ? model.toLocaleLowerCase("pt-BR") : model;
  return value.replace(NAME_NOISE, " ").replace(/\s+/g, " ").trim();
}

/** Rótulo curto para cards, mantendo motor, câmbio e siglas como XL/TB. */
export function shortCarName(model: string): string {
  return baseName(model, false)
    .replace(/\b(aut|mec)\b\.?/gi, (_, v: string) => `${v[0].toUpperCase()}${v.slice(1).toLowerCase()}.`)
    .replace(/\b\w+\b/g, (word) =>
      /^[A-Z]{1,3}$/.test(word)
        ? word
        : word[0].toLocaleUpperCase("pt-BR") + word.slice(1).toLocaleLowerCase("pt-BR"),
    );
}

/**
 * Famílias conferidas modelo a modelo na FIPE (GM, VW, Jeep, Honda, Toyota).
 * A primeira palavra do nome nem sempre é o carro: "Grand Saveiro", "Band.Jipe",
 * "New Beetle" e "Grand Cherokee" quebrariam o agrupamento por primeira palavra.
 */
const FAMILY_RULES: [RegExp, string][] = [
  [/^grand\s+cherokee\b/i, "Grand Cherokee"],
  [/^cherokee\b/i, "Cherokee"],
  [/^corolla\s+cross\b/i, "Corolla Cross"],
  [/^etios\s+cross\b/i, "Etios Cross"],
  [/^corolla\b/i, "Corolla"],
  [/^band\.?\s*(jipe|picape)\b|^band(jipe|picape)\b/i, "Bandeirante"],
  [/^grand\s+saveiro\b/i, "Saveiro"],
  [/^new\s+beetle\b/i, "New Beetle"],
  [/^land\s+cruiser\b/i, "Land Cruiser"],
  [/^bz4x\b/i, "bZ4X"],
  [/^blazer\s+s-?10\b|^s-?10\b|^ss10\b/i, "S10"],
  [/^onix\s+sed/i, "Onix Plus"],
  [/^polo\s+sed/i, "Polo Sedan"],
];

/** Nome canônico do carro, sem versão/motor/câmbio. */
export function carFamily(brand: string | null | undefined, model: string) {
  for (const [pattern, family] of FAMILY_RULES) {
    if (pattern.test(model.trim())) return family;
  }
  const words = baseName(model, false).split(/\s+/).filter(Boolean);
  const first = words[0] ?? model;
  return shortCarName(/^(grand|new)$/i.test(first) ? words[1] ?? first : first);
}

/** Nome da família quando várias versões viraram um card só. */
export function familyName(model: string) {
  return carFamily(null, model);
}

const FIPE_CODE = /^\d{4,6}-\d$/;

/** Mesmo carro = mesmo código FIPE; sem código, nome+ano exatos. */
export function carGroupKey(car: {
  fipeCode?: string | null;
  model: string;
  year: number;
}): string {
  const code = car.fipeCode?.trim() ?? "";
  if (FIPE_CODE.test(code)) return `code:${code}`;
  const name = baseName(car.model)
    .replace(/\b(aut|mec)\b\.?/gi, " ")
    .replace(/\./g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return `name:${name}|${car.year}`;
}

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
