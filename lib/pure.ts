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

/** Janela de um lote do ranking: cada requisição processa só um pedaço. */
export function batchWindow(offset: number, limit: number, total: number) {
  const start = Math.max(0, Math.min(offset, total));
  const end = Math.min(start + limit, total);
  return { start, end, done: end >= total, next: end < total ? end : null };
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
  return price >= fipe * 0.8 && price <= fipe * 1.25;
}

/** Oferta muito boa: pelo menos 10% abaixo da FIPE, dentro da faixa plausível. */
export function isDeal(price: number | null | undefined, fipe: number | null | undefined) {
  if (!price || !fipe || fipe <= 0) return false;
  return price >= fipe * 0.8 && price <= fipe * 0.9;
}

/** Desconto sobre a FIPE em pontos percentuais inteiros (12 = 12% abaixo). */
export function dealDiscount(price: number | null | undefined, fipe: number | null | undefined) {
  if (!isDeal(price, fipe)) return null;
  return Math.round((1 - (price as number) / (fipe as number)) * 100);
}

/** Página de busca por ano/faixa ("até 2021", "preço até 150 mil") não é anúncio. */
export function isAggregator(text: string) {
  return /pre[çc]oate|at[ée][.\s-]*20\d{2}|a partir de r\$|comprar carro[^.]*at[ée]/i.test(text);
}

/** Câmbio no título do anúncio: "Aut.", "Auto", "Automático", "CVT", "Mec.", "Manual". */
const AUTO_GEARBOX = /(^|[^a-z])(aut|cvt|auto|autom[aá]tic[oa]s?)([^a-z]|$)/i;
const MANUAL_GEARBOX = /(^|[^a-z])(mec|manual)([^a-z]|$)/i;

/** Variantes que mudam o carro: "Onix Plus" não é "Onix", "Corolla Cross" não é "Corolla". */
const VARIANT_TOKENS = ["plus", "cross", "track", "cabine", "pickup", "pick-up", "sedan", "sed."];

/** Palavras que aparecem em qualquer versão e não identificam acabamento. */
const GENERIC_TOKENS = new Set([
  "hatch",
  "sed",
  "flex",
  "flexpower",
  "aut",
  "automatico",
  "automatica",
  "mec",
  "manual",
  "turbo",
  "tsi",
  "tb",
  "mpi",
  "msi",
  "gdi",
  "vvt",
  "total",
  "power",
]);

function hasToken(text: string, token: string) {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(text);
}

/** Acabamento da versão pedida (Highline, Allure, LTZ…), sem família/motor/câmbio. */
function trimTokens(model: string) {
  const family = new Set(carFamily(null, model).toLowerCase().split(/\s+/));
  return model
    .toLowerCase()
    .replace(/\b\d[\d.]*\b/g, " ")
    .split(/[^a-zà-ÿ.]+/)
    .filter(Boolean)
    .map((raw) => ({ text: raw.replace(/\.$/, ""), abbrev: raw.endsWith(".") }))
    .filter(({ text }) => text.length >= 2 && !family.has(text) && !GENERIC_TOKENS.has(text));
}

/** Anúncio tem que ser da mesma família, ano (±1), motor e câmbio da versão pedida. */
export function offerMatchesCar(
  car: { model: string; year: number },
  text: string,
  title = "",
) {
  // Página de loja mistura vários carros no texto; o título é o anúncio.
  const headline = (title || text).toLowerCase();
  const model = car.model.toLowerCase();
  if (!headline.includes(model.split(" ")[0])) return false;
  // Versão diferente (Plus/Cross/Sedan) é outro carro, mesmo com o mesmo motor.
  if (title) {
    for (const token of VARIANT_TOKENS) {
      if (hasToken(headline, token) && !hasToken(model, token)) return false;
    }
    // Acabamento diferente (Highline × Comfortline, Allure × Like) muda o preço.
    const words = headline.split(/[^a-zà-ÿ]+/).filter(Boolean);
    for (const { text: token, abbrev } of trimTokens(model)) {
      // "Long." abrevia "Longitude", mas "LT" não é "LTZ": só ponto autoriza prefixo.
      if (!words.some((word) => word === token || (abbrev && word.startsWith(token)))) {
        return false;
      }
    }
  }
  const wantsAuto = AUTO_GEARBOX.test(model);
  const wantsManual = MANUAL_GEARBOX.test(model);
  const hasManual = MANUAL_GEARBOX.test(headline);
  const hasAuto = AUTO_GEARBOX.test(headline);
  if (wantsManual && hasAuto && !hasManual) return false;
  if (wantsAuto && hasManual && !hasAuto) return false;
  const engine = model.match(/\b\d\.\d\b/)?.[0];
  const titleEngine = headline.match(/\b\d\.\d\b/)?.[0];
  if (engine && titleEngine && engine !== titleEngine) return false;
  const years = [...headline.matchAll(/\b(?:19|20)\d{2}\b/g)].map((m) => Number(m[0]));
  if (years.length && !years.some((y) => Math.abs(y - car.year) <= 1)) return false;
  return true;
}

/**
 * Ficha técnica só sustenta números se não apontar para outro carro. URL sem
 * modelo/ano identificável (PDF do fabricante, por exemplo) é aceita.
 */
export function specSourceMatches(
  source: string | null | undefined,
  car: { model: string; year: number },
) {
  if (!source) return false;
  const text = source.toLowerCase();
  for (const token of VARIANT_TOKENS) {
    if (hasToken(text, token) && !hasToken(car.model.toLowerCase(), token)) return false;
  }
  const years = [...text.matchAll(/(?<!\d)(?:19|20)\d{2}(?!\d)/g)].map((m) => Number(m[0]));
  return !years.length || years.some((y) => Math.abs(y - car.year) <= 1);
}

/**
 * Motor 1.0 Turbo da família Onix usa correia dentada banhada a óleo. Sem
 * histórico de troca na fonte, nota alta de confiabilidade é otimismo.
 * ponytail: teto fixo só para esta família; amplie quando outro motor tiver risco comprovado.
 */
export function reliabilityCap(model: string, score: number | null | undefined) {
  if (score == null || !/onix/i.test(model) || !/\b(?:tb|turbo)\b/i.test(model) || score <= 6.5) {
    return null;
  }
  return {
    score: 6.5,
    rationale:
      "Motor 1.0 Turbo com correia dentada banhada a óleo: exige histórico de troca comprovado, sem ele a confiabilidade fica limitada.",
  };
}

/** Preço do carro na página: chamariz fora da faixa, Centro dos preços restantes. */
export function priceForListing(text: string, model: string, fipe: number | null): number | null {
  const at = text.toLowerCase().indexOf(model.toLowerCase().split(" ")[0]);
  if (at < 0) return null;
  const prices = [...text.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+|\d{4,})(?:,\d{2})?/g)]
    .filter((m) => (m.index ?? 0) - at >= 0 && (m.index ?? 0) - at < 400)
    .map((m) => Math.round(Number(m[1].replace(/\./g, ""))))
    .filter((p) => plausiblePrice(p, fipe))
    .sort((a, b) => a - b);
  if (!prices.length) return null;
  const mid = Math.floor(prices.length / 2);
  return prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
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
  return /promo[cç][aã]o|desconto|oferta|pre[cç]o baix|baixa de pre[cç]o|reduziu o pre[cç]o|baixou o pre[cç]o/i.test(
    text,
  );
}

/** UF visível na URL de sites que incluem o estado no caminho do anúncio. */
export function stateFromUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const u = new URL(value);
    const host = u.hostname.replace(/^www\./, "");
    if (host.endsWith("chavesnamao.com.br")) {
      return u.pathname.match(/\/carro\/([a-z]{2})-/i)?.[1]?.toUpperCase() ?? null;
    }
    if (host.endsWith("olx.com.br")) {
      return u.pathname.match(/\/estado-([a-z]{2})(?:\/|$)/i)?.[1]?.toUpperCase() ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

/** Estado conhecido e diferente de PE fora da mediana; desconhecido fica. */
export function isPernambuco(value: string | null | undefined) {
  const state = String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  return /\bpernambuco\b|\bpe\b/.test(state);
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

/** Custos e uso extraídos das fontes — tudo opcional: sem fonte, fica n/d. */
export type CarDetails = {
  consumo?: { cidade: number | null; estrada: number | null; fonte: string | null };
  desempenho?: {
    motor: string | null;
    potencia: number | null;
    torque: number | null;
    zeroA100: number | null;
    velocidadeMax: number | null;
    peso: number | null;
    fonte: string | null;
  };
  ipva?: { percentual: number | null; valor: number | null; estado: string | null };
  manutencao?: { revisao: number | null; pecas: string | null; nota: number | null };
  observacoes?: { bons: string[]; ruins: string[] };
};

function detailNumber(value: unknown, max: number): number | null {
  let text: string;
  if (typeof value === "number") text = String(value);
  else if (typeof value === "string") text = value.trim();
  else return null;
  text = text.replace(/[^\d,.-]/g, "");
  if (!text) return null;
  // "2.135" é milhar no pt-BR; "11,9" é decimal.
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) text = text.replace(/\./g, "").replace(",", ".");
  else text = text.replace(",", ".");
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  return Math.round(n * 10) / 10;
}

function detailText(value: unknown, max = 160): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

/** Vídeo, rede social, marketplace e loja não publicam medição: não sustentam números. */
const UNTRUSTED_HOSTS = [
  "youtube.com",
  "youtu.be",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "mercadolivre.com.br",
  "mercadolivre.com",
  "comprecar.com.br",
  "hondaservopa.com.br",
  "novostemposvolks.com.br",
];

function trustedSource(value: unknown): string | null {
  const text = detailText(value, 240);
  const url = text?.match(/https?:\/\/[^\s)]+/)?.[0];
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return UNTRUSTED_HOSTS.some((bad) => host === bad || host.endsWith(`.${bad}`))
      ? null
      : text;
  } catch {
    return null;
  }
}

function sourceFor(value: unknown, car?: { model: string; year: number }): string | null {
  const text = trustedSource(value);
  return text && car && !specSourceMatches(text, car) ? null : text;
}

function detailList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => detailText(v, 160))
    .filter((v): v is string => Boolean(v))
    .slice(0, 5);
}

/** Saneia o bloco `details` do modelo; null quando não veio nada aproveitável. */
export function cleanDetails(
  input: unknown,
  car?: { model: string; year: number },
): CarDetails | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const obj = (key: string) =>
    raw[key] && typeof raw[key] === "object" ? (raw[key] as Record<string, unknown>) : {};
  const consumo = obj("consumo");
  const ipva = obj("ipva");
  const manutencao = obj("manutencao");
  const observacoes = obj("observacoes");

  const out: CarDetails = {};
  const consumoFonte = sourceFor(consumo.fonte, car);
  const c = {
    cidade: consumoFonte ? detailNumber(consumo.cidade, 50) : null,
    estrada: consumoFonte ? detailNumber(consumo.estrada, 50) : null,
    fonte: consumoFonte,
  };
  if (c.cidade != null || c.estrada != null) out.consumo = c;

  const p = obj("desempenho");
  const perfFonte = sourceFor(p.fonte, car);
  const torque = detailNumber(p.torque, 1500);
  const perf = {
    motor: detailText(p.motor, 80),
    potencia: perfFonte ? detailNumber(p.potencia, 1500) : null,
    // ponytail: <100 assume kgf·m; ficha com Nm abaixo disso exigiria unidade explícita na fonte.
    torque:
      perfFonte && torque != null && torque > 0 && torque < 100
        ? Math.round(torque * 9.80665 * 10) / 10
        : perfFonte
          ? torque
          : null,
    zeroA100: perfFonte ? detailNumber(p.zeroA100, 60) : null,
    velocidadeMax: perfFonte ? detailNumber(p.velocidadeMax, 500) : null,
    peso: perfFonte ? detailNumber(p.peso, 6000) : null,
    fonte: perfFonte,
  };
  if (
    perf.motor ||
    perf.potencia != null ||
    perf.torque != null ||
    perf.zeroA100 != null ||
    perf.velocidadeMax != null ||
    perf.peso != null
  ) {
    out.desempenho = perf;
  }

  const i = {
    percentual: detailNumber(ipva.percentual, 10),
    valor: detailNumber(ipva.valor, 100_000),
    estado: detailText(ipva.estado, 40),
  };
  if (i.percentual != null || i.valor != null) out.ipva = i;

  const m = {
    revisao: detailNumber(manutencao.revisao, 100_000),
    pecas: detailText(manutencao.pecas, 60),
    nota: detailNumber(manutencao.nota, 10),
  };
  if (m.revisao != null || m.pecas != null || m.nota != null) out.manutencao = m;

  // Ausência de item incomum na categoria não é defeito do carro.
  const missingItem = /aus[êe]ncia|falta|sem|n[ãa]o (vem|tem|possui)/i;
  const categoryNoise = /teto solar|adas|assist[êe]ncia|computador de bordo|sensor|limpador autom[aá]tico/i;
  const o = {
    bons: detailList(observacoes.bons),
    ruins: detailList(observacoes.ruins).filter(
      (s) => !(missingItem.test(s) && categoryNoise.test(s)),
    ),
  };
  if (o.bons.length || o.ruins.length) out.observacoes = o;

  return Object.keys(out).length ? out : null;
}

/**
 * A FIPE marca câmbio manual como "Mec." ou "Manual", mas nem sempre.
 * ponytail: códigos conhecidos entram aqui; adicione quando outro modelo sem marcação aparecer.
 */
export const MANUAL_FIPE_CODES = new Set(["001505-9"]); // Cronos Drive 1.3 2022

export function isManualCar(model: string, fipeCode?: string | null) {
  return (
    /\bmec\.|\bmanual\b/i.test(model) ||
    (!!fipeCode && MANUAL_FIPE_CODES.has(fipeCode.trim()))
  );
}

/** Só entra quem a FIPE marca como automático/CVT e não está na lista de manuais. */
export function isAutomaticCar(model: string, fipeCode?: string | null) {
  return !isManualCar(model, fipeCode) && AUTO_GEARBOX.test(model);
}

/** "11,9 cidade · 15,5 estrada km/l" — null quando não há número. */
export function consumoLabel(details: CarDetails | null | undefined) {
  const c = details?.consumo;
  if (!c) return null;
  const n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const parts = [
    c.cidade != null ? `${n(c.cidade)} cidade` : null,
    c.estrada != null ? `${n(c.estrada)} estrada` : null,
  ].filter(Boolean);
  return parts.length ? `${parts.join(" · ")} km/l` : null;
}

/** "1.0 Turbo · 116 cv · 200 Nm · 0-100 em 9,8 s · 190 km/h" — n/d se vazio. */
export function desempenhoLabel(details: CarDetails | null | undefined) {
  const p = details?.desempenho;
  if (!p) return null;
  const n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const parts = [
    p.motor,
    p.potencia != null ? `${n(p.potencia)} cv` : null,
    p.torque != null ? `${n(p.torque)} Nm` : null,
    p.zeroA100 != null ? `0-100 em ${n(p.zeroA100)} s` : null,
    p.velocidadeMax != null ? `${n(p.velocidadeMax)} km/h` : null,
    p.peso != null
      ? `${n(p.peso)} kg${p.potencia != null ? ` · ${Math.round(p.peso / p.potencia)} kg/cv` : ""}`
      : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** Primeira URL de uma fonte em texto, para virar link na ficha. */
export function sourceHref(source: string | null | undefined) {
  const match = source?.match(/https?:\/\/\S+/);
  return match ? match[0].replace(/[.),;]+$/, "") : null;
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

/** Compara rótulos de carro digitados com os salvos, ignorando acento e pontuação. */
export function carKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLocaleLowerCase("pt-BR");
}

/** Casa o rótulo digitado no campo de preço com um carro já analisado. */
export function matchCarLabel<T extends { brand: string; model: string; year: number }>(
  rows: T[],
  text: string,
): T | undefined {
  const typed = carKey(text);
  if (!typed) return undefined;
  const tokens = typed.match(/\d+|[a-z]+/g) ?? [];
  const label = (r: T) => carKey(`${r.brand} ${r.model} ${r.year}`);
  return (
    rows.find((r) => label(r) === typed) ??
    rows.find((r) => tokens.length > 0 && tokens.every((t) => label(r).includes(t)))
  );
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
