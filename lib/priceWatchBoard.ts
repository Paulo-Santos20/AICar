/** Regras puras do acompanhamento: ordenar, filtrar e paginar. Sem DB, sem rede. */
import type { PriceEvent } from "./priceHistory.ts";

export type PriceWatchView = "todos" | "sumidos" | "abaixo";

export type PriceWatchParams = {
  view: PriceWatchView;
  carro: string;
  modelo: string;
  valor: number | null;
  page: number;
  analysisId: number | null;
};

export type PriceWatchRow = {
  analysisId: number;
  car: string;
  title: string;
  url: string | null;
  source: string | null;
  status: "ativo" | "sumiu";
  price: number;
  medianNow: number | null;
  deltaPct: number | null;
  below: boolean;
  lastSeenAt: string;
  disappearedAt: string | null;
  events: PriceEvent[];
};

export type PriceWatchAnalysis = {
  analysisId: number;
  brand: string;
  model: string;
  year: number;
  median: number | null;
  fipe: number | null;
  offers: PriceWatchRow[];
};

export type PriceWatchCar = {
  analysisId: number;
  brand: string;
  model: string;
  year: number;
  car: string;
  bestPrice: number;
  priceSource: "achado" | "fipe";
  medianNow: number | null;
  deltaPct: number | null;
  fipe: number | null;
  offerCount: number;
  sumidos: number;
  abaixo: number;
  offers: PriceWatchRow[];
};

export type PriceWatchResult = {
  cars: PriceWatchCar[];
  detail: PriceWatchCar | null;
  total: number;
  page: number;
  pages: number;
  perPage: number;
  counts: Record<PriceWatchView, number>;
  brands: string[];
  models: string[];
};

const PER_PAGE = 10;

export function priceDeltaPct(price: number, median: number | null) {
  return median && median > 0 ? Math.round(((price - median) / median) * 1000) / 10 : null;
}

export function priceWatchView(value: string | string[] | undefined): PriceWatchView {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "sumidos" || raw === "abaixo" ? raw : "todos";
}

export function parsePriceWatchParams(raw: Record<string, string | string[] | undefined> = {}) {
  const one = (key: string) => {
    const value = raw[key];
    return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
  };
  const valor = Number(one("valor"));
  const page = Number(one("page"));
  const id = Number(one("id"));
  return {
    view: priceWatchView(one("view")),
    carro: one("carro").slice(0, 80),
    modelo: one("modelo").slice(0, 120),
    valor: Number.isFinite(valor) && valor > 0 ? valor : null,
    page: Number.isInteger(page) && page > 0 ? page : 1,
    analysisId: Number.isInteger(id) && id > 0 ? id : null,
  } satisfies PriceWatchParams;
}

function norm(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
}

/** Menor preço capturado; sem captura, usa FIPE. Nada disso entra na mediana. */
export function buildPriceWatchCars(rows: PriceWatchAnalysis[]): PriceWatchCar[] {
  return rows.flatMap((row) => {
    const offers = [...row.offers].sort((a, b) => a.price - b.price);
    const bestPrice = offers[0]?.price ?? row.fipe ?? null;
    if (bestPrice == null) return [];
    const medianNow = row.median ?? row.fipe ?? null;
    return [
      {
        analysisId: row.analysisId,
        brand: row.brand,
        model: row.model,
        year: row.year,
        car: `${row.brand} ${row.model} ${row.year}`,
        bestPrice,
        priceSource: offers.length ? ("achado" as const) : ("fipe" as const),
        medianNow,
        deltaPct: priceDeltaPct(bestPrice, medianNow),
        fipe: row.fipe ?? null,
        offerCount: offers.length,
        sumidos: offers.filter((o) => o.status === "sumiu").length,
        abaixo: offers.filter((o) => o.below).length,
        offers,
      },
    ];
  });
}

function withView(car: PriceWatchCar, view: PriceWatchView) {
  if (view === "todos") return car;
  const offers = car.offers.filter((offer) =>
    view === "sumidos" ? offer.status === "sumiu" : offer.below,
  );
  if (!offers.length) return null;
  const bestPrice = offers[0].price; // offers já vem ordenado por preço
  return {
    ...car,
    offers,
    bestPrice,
    priceSource: "achado" as const,
    deltaPct: priceDeltaPct(bestPrice, car.medianNow),
    offerCount: offers.length,
    sumidos: offers.filter((o) => o.status === "sumiu").length,
    abaixo: offers.filter((o) => o.below).length,
  } satisfies PriceWatchCar;
}

/** Ordena por menor preço e aplica filtros/paginação; puro, sem I/O. */
export function rankPriceWatchCars(cars: PriceWatchCar[], params: PriceWatchParams) {
  const carro = norm(params.carro);
  const modelo = norm(params.modelo);
  const base = cars.filter(
    (car) =>
      (!carro || norm(`${car.brand} ${car.model} ${car.year}`).includes(carro)) &&
      (!modelo || norm(car.model).includes(modelo)),
  );
  const candidates: Record<PriceWatchView, PriceWatchCar[]> = {
    todos: base,
    sumidos: base.flatMap((car) => withView(car, "sumidos") ?? []),
    abaixo: base.flatMap((car) => withView(car, "abaixo") ?? []),
  };
  const max = params.valor;
  const withinPrice = (list: PriceWatchCar[]) =>
    max == null ? list : list.filter((car) => car.bestPrice <= max);
  const counts: Record<PriceWatchView, number> = {
    todos: withinPrice(candidates.todos).reduce((n, car) => n + car.offerCount, 0),
    sumidos: withinPrice(candidates.sumidos).reduce((n, car) => n + car.offerCount, 0),
    abaixo: withinPrice(candidates.abaixo).reduce((n, car) => n + car.offerCount, 0),
  };

  const ranked = [...withinPrice(candidates[params.view])];
  ranked.sort((a, b) => a.bestPrice - b.bestPrice || a.car.localeCompare(b.car, "pt-BR"));

  const pages = Math.max(1, Math.ceil(ranked.length / PER_PAGE));
  const page = Math.min(params.page, pages);
  return {
    cars: ranked.slice((page - 1) * PER_PAGE, page * PER_PAGE),
    total: ranked.length,
    page,
    pages,
    perPage: PER_PAGE,
    counts,
  };
}
