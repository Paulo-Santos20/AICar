import { carFamily, familyName, normalizeFipe } from "./pure";

const BASE = "https://parallelum.com.br/fipe/api/v1/carros";

export type FipeBrand = { codigo: string; nome: string };
export type FipeModel = { codigo: string; nome: string };
export type FipeYear = { codigo: string; nome: string };
export type FipePrice = {
  price: number;
  brand: string;
  model: string;
  year: number;
  fuel: string;
  fipeCode: string;
  reference: string;
};

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    next: { revalidate: 86400 },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`FIPE respondeu ${res.status}`);
  return res.json() as Promise<T>;
}

export function parseBrl(value: string): number | null {
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;
  return Number(digits) / 100;
}

export async function brands(): Promise<FipeBrand[]> {
  return normalizeFipe(await get<FipeBrand[]>("/marcas"));
}

/** Uma entrada por carro diferente: dezenas de versões da FIPE viram uma família. */
export async function models(brand: string): Promise<FipeModel[]> {
  const data = await get<{ modelos: FipeModel[] }>(`/marcas/${brand}/modelos`);
  const byFamily = new Map<string, FipeModel>();
  for (const m of normalizeFipe(data.modelos)) {
    const family = carFamily(null, m.nome).toLocaleLowerCase("pt-BR");
    if (!byFamily.has(family)) {
      byFamily.set(family, { codigo: m.codigo, nome: familyName(m.nome) });
    }
  }
  return [...byFamily.values()];
}

export async function years(brand: string, model: string): Promise<FipeYear[]> {
  return normalizeFipe(await get<FipeYear[]>(`/marcas/${brand}/modelos/${model}/anos`));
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
