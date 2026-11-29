import { plausiblePrice } from "./pure.ts";

export type CriterionId =
  | "preco"
  | "manutencao"
  | "consumo"
  | "confiabilidade"
  | "revenda"
  | "conforto"
  | "tecnologia"
  | "desempenho"
  | "uso";

export type Criterion = {
  id: CriterionId;
  label: string;
  group: "essencial" | "complementar";
  weight: number;
  /** Âncoras da rubrica absoluta 0–10, para a nota não virar opinião. */
  anchors: string;
};

export const CRITERIA: Criterion[] = [
  {
    id: "preco",
    label: "Preço / aquisição",
    group: "essencial",
    weight: 30,
    anchors: "Calculado: 10 até metade do orçamento, 5 no teto, 0 em 1,5× o teto.",
  },
  {
    id: "manutencao",
    label: "Manutenção / peças",
    group: "essencial",
    weight: 20,
    anchors: "10 = peças baratas e revisão < R$600 · 5 = média nacional · 0 = importado raro.",
  },
  {
    id: "consumo",
    label: "Consumo / eficiência",
    group: "essencial",
    weight: 15,
    anchors: "10 = >16 km/l urbano · 5 = 10–12 km/l · 0 = <6 km/l.",
  },
  {
    id: "confiabilidade",
    label: "Confiabilidade / mecânica",
    group: "essencial",
    weight: 20,
    anchors: "10 = projeto maduro sem recall relevante · 5 = defeitos conhecidos caros · 0 = crônico.",
  },
  {
    id: "revenda",
    label: "Liquidez / revenda",
    group: "essencial",
    weight: 15,
    anchors: "10 = vende em <15 dias sem deságio · 5 = 30–60 dias · 0 = encalha.",
  },
  {
    id: "conforto",
    label: "Espaço / conforto",
    group: "complementar",
    weight: 0,
    anchors: "10 = 5 adultos + bagagem com folga · 5 = 4 adultos ok · 0 = 2 lugares apertados.",
  },
  {
    id: "tecnologia",
    label: "Tecnologia / segurança",
    group: "complementar",
    weight: 0,
    anchors: "10 = 6 airbags + ESP + ADAS · 5 = 2 airbags + ESP · 0 = sem ESP.",
  },
  {
    id: "desempenho",
    label: "Desempenho",
    group: "complementar",
    weight: 0,
    anchors: "10 = 0–100 < 8 s · 5 = 10–12 s · 0 = >16 s.",
  },
  {
    id: "uso",
    label: "Urbano / estrada",
    group: "complementar",
    weight: 0,
    anchors:
      "Julgue livremente de 0 a 10 o equilíbrio entre uso urbano e estrada com base nas fontes (consumo cidade/estrada, torque e câmbio, espaço e observações repetidas). Sem nota pré-definida: cite a evidência na justificativa.",
  },
];

export const CRITERION_IDS = CRITERIA.map((c) => c.id);

export const DEFAULT_WEIGHTS: Record<string, number> = Object.fromEntries(
  CRITERIA.map((c) => [c.id, c.weight]),
);

export function clamp(n: number, min = 0, max = 10) {
  return Math.min(max, Math.max(min, n));
}

/**
 * Âncora do critério preço: 10 até 0,5×orçamento, 5 no teto, 0 em 1,5×orçamento.
 * Linear nos dois trechos — estável quando o conjunto de carros cresce.
 */
export function priceScore(price: number | null | undefined, budget: number) {
  if (!price || price <= 0) return 5;
  if (!budget || budget <= 0) return 5;
  const half = budget * 0.5;
  if (price <= half) return 10;
  if (price <= budget) return clamp(10 - (5 * (price - half)) / half);
  if (price <= budget * 1.5) return clamp(5 - (5 * (price - budget)) / (budget * 0.5));
  return 0;
}

/**
 * Âncora de consumo é urbana: 0 em 6 km/l, 5 em 10–12, 10 em 16+.
 * Sem número válido fica 5 (neutro), como preço sem dados.
 */
export function consumoScore(city: number | null | undefined) {
  if (city == null || !Number.isFinite(city) || city <= 0) return 5;
  const tenths = Math.round(city * 10);
  const n =
    tenths >= 160
      ? 10
      : tenths >= 120
        ? 5 + (tenths - 120) / 8
        : tenths >= 60
          ? ((tenths - 60) * 5) / 60
          : 0;
  return Math.round(n * 10) / 10;
}

export function composite(
  scores: Record<string, number>,
  weights: Record<string, number> = DEFAULT_WEIGHTS,
) {
  let sum = 0;
  let total = 0;
  for (const [id, w] of Object.entries(weights)) {
    const s = scores[id];
    if (!w || typeof s !== "number") continue;
    sum += s * w;
    total += w;
  }
  return total === 0 ? 0 : sum / total;
}

/** Só critérios conhecidos, 0–100. Entrada vem de API aberta, não confiar no cliente. */
export function cleanWeights(input?: Record<string, number>) {
  return Object.fromEntries(
    CRITERION_IDS.map((id) => {
      const n = input?.[id] ?? DEFAULT_WEIGHTS[id];
      return [id, Number.isFinite(n) ? Math.round(clamp(n, 0, 100)) : DEFAULT_WEIGHTS[id]];
    }),
  );
}

export function median(values: number[]) {
  const clean = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (!clean.length) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

/** Mediana das ofertas: leilão fora, faixa plausível da FIPE; manual entra sem URL. */
export function offerMedian(
  offers: { price?: number | null; auction?: boolean | null; source?: string | null }[],
  fipe: number | null,
) {
  const clean = offers.filter((o) => !o.auction && plausiblePrice(o.price ?? null, fipe));
  const sites = new Set(clean.map((o) => o.source).filter((s) => s && s !== "manual"));
  // Um único site com vários anúncios não prova o mercado: volta para a FIPE.
  if (fipe && sites.size === 1 && !clean.some((o) => o.source === "manual")) return fipe;
  const sorted = clean.map((o) => o.price as number).sort((a, b) => a - b);
  return median(sorted.length >= 5 ? sorted.slice(1, -1) : sorted);
}
