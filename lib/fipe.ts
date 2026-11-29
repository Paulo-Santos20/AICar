import { carFamily, isAutomaticCar, normalizeFipe } from "./pure";

const BASE = "https://parallelum.com.br/fipe/api/v1/carros";

export type FipeBrand = { codigo: string; nome: string };
export type FipeModel = { codigo: string; nome: string };
export type FipeYear = { codigo: string; nome: string };
export type FipeModelYear = FipeModel & { yearCode: string; yearName: string };
export type FipePrice = {
  price: number;
  brand: string;
  model: string;
  year: number;
  fuel: string;
  fipeCode: string;
  reference: string;
};

/**
 * A FIPE derruba com 429 quando pedimos muitos modelos de uma vez: espera e
 * tenta de novo antes de desistir. 404 é resposta real (modelo sem aquele ano).
 */
async function get<T>(path: string): Promise<T> {
  let last = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${BASE}${path}`, {
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) return res.json() as Promise<T>;
    last = `FIPE respondeu ${res.status}`;
    if (res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
  }
  throw new Error(last);
}

export function parseBrl(value: string): number | null {
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;
  return Number(digits) / 100;
}

export async function brands(): Promise<FipeBrand[]> {
  return normalizeFipe(await get<FipeBrand[]>("/marcas"));
}

/** Só versões automáticas/CVT da FIPE; manuais nunca chegam ao seletor. */
export async function models(brand: string): Promise<FipeModel[]> {
  const data = await get<{ modelos: FipeModel[] }>(`/marcas/${brand}/modelos`);
  return normalizeFipe(data.modelos).filter((m) => isAutomaticCar(m.nome));
}

export async function years(brand: string, model: string): Promise<FipeYear[]> {
  return normalizeFipe(await get<FipeYear[]>(`/marcas/${brand}/modelos/${model}/anos`));
}

/**
 * Modelos da marca que têm o ano pedido, já com o código do ano.
 * A FIPE lista ~600 modelos por marca, então só os que batem com o texto
 * digitado são consultados (o datalist pede 2 letras antes de buscar).
 */
export async function modelsByYear(
  brand: string,
  year: number,
  query: string,
  limit = 12,
): Promise<FipeModelYear[]> {
  const q = brandKey(query);
  if (q.length < 2) return [];
  const candidates = (await models(brand))
    .filter((m) => brandKey(m.nome).includes(q))
    .slice(0, limit);
  let failures = 0;
  const found = await mapLimit(candidates, 4, async (m) => {
    try {
      const list = await years(brand, m.codigo);
      const foundYear = list.find((y) => y.codigo.split("-")[0] === String(year));
      return foundYear
        ? { ...m, yearCode: foundYear.codigo, yearName: foundYear.nome }
        : null;
    } catch {
      failures++;
      return null;
    }
  });
  if (candidates.length && failures === candidates.length) {
    throw new Error("FIPE indisponível agora");
  }
  return found.filter((m): m is FipeModelYear => m !== null);
}

export type ResolvedCar = {
  brandCode: string;
  modelCode: string;
  yearCode: string;
  name: string;
  fuel: string;
  yearModel: number;
  fipeCode: string;
  price: number;
};

function brandKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLocaleLowerCase("pt-BR");
}

/** A FIPE derruba se pedir 30 modelos de uma vez: segura a concorrência. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += limit) {
    out.push(...(await Promise.all(items.slice(i, i + limit).map(fn))));
  }
  return out;
}

/**
 * Carro salvo só como marca+modelo+ano: acha a versão específica na FIPE.
 * Usa o ano pedido (ou o primeiro ano seguinte que existir — Polo 2016 não
 * existe) e o acabamento mais completo daquele ano.
 */
export async function resolveCar(
  brandName: string,
  modelName: string,
  year: number,
): Promise<ResolvedCar | null> {
  const all = await brands();
  const wanted = brandKey(brandName.split(/\s+/).pop() ?? brandName);
  const brand =
    all.find((b) => brandKey(b.nome) === brandKey(brandName)) ??
    all.find((b) => brandKey(b.nome).includes(wanted) || wanted.includes(brandKey(b.nome)));
  if (!brand) return null;

  const family = carFamily(brandName, modelName).toLocaleLowerCase("pt-BR");
  const data = await get<{ modelos: FipeModel[] }>(`/marcas/${brand.codigo}/modelos`);
  const sameFamily = normalizeFipe(data.modelos).filter(
    (m) =>
      isAutomaticCar(m.nome) &&
      carFamily(null, m.nome).toLocaleLowerCase("pt-BR") === family,
  );
  if (!sameFamily.length) return null;

  const dated = (
    await mapLimit(sameFamily, 4, async (m) => {
      try {
        const list = await years(brand.codigo, m.codigo);
        const next = list
          .map((y) => ({ code: y.codigo, year: Number(y.codigo.split("-")[0]) }))
          .filter((y) => Number.isFinite(y.year) && y.year >= year)
          .sort((a, b) => a.year - b.year)[0];
        return next ? { model: m, ...next } : null;
      } catch {
        return null;
      }
    })
  ).filter((c): c is { model: FipeModel; code: string; year: number } => c !== null);
  if (!dated.length) return null;

  // Só as versões do ano mais próximo do pedido entram na disputa; a FIPE
  // lista do acabamento mais simples ao mais completo, então o último é o topo.
  const earliest = Math.min(...dated.map((c) => c.year));
  const atYear = dated.filter((c) => c.year === earliest);
  const chosen = atYear[atYear.length - 1];

  let p: FipePrice;
  try {
    p = await price(brand.codigo, chosen.model.codigo, chosen.code);
  } catch {
    return null;
  }

  return {
    brandCode: brand.codigo,
    modelCode: chosen.model.codigo,
    yearCode: chosen.code,
    name: chosen.model.nome,
    fuel: p.fuel,
    yearModel: chosen.year,
    fipeCode: p.fipeCode,
    price: p.price,
  };
}

export async function price(brand: string, model: string, year: string): Promise<FipePrice> {
  const data = await get<{
    Valor: string;
    Marca: string;
    Modelo: string;
    AnoModelo: number;
    Combustivel: string;
    CodigoFipe: string;
    MesReferencia: string;
  }>(`/marcas/${brand}/modelos/${model}/anos/${year}`);
  return {
    price: parseBrl(data.Valor) ?? 0,
    brand: data.Marca,
    model: data.Modelo,
    year: data.AnoModelo,
    fuel: data.Combustivel,
    fipeCode: data.CodigoFipe,
    reference: data.MesReferencia?.trim() ?? "",
  };
}
