import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPriceWatchCars,
  parsePriceWatchParams,
  rankPriceWatchCars,
  type PriceWatchAnalysis,
  type PriceWatchParams,
  type PriceWatchRow,
} from "./priceWatchBoard.ts";

const base: PriceWatchParams = {
  view: "todos",
  carro: "",
  modelo: "",
  valor: null,
  page: 1,
  analysisId: null,
};

function priceDelta(price: number, median: number) {
  return Math.round(((price - median) / median) * 1000) / 10;
}

function offer(analysisId: number, price: number, status: "ativo" | "sumiu" = "ativo"): PriceWatchRow {
  return {
    analysisId,
    car: "carro",
    title: "anúncio",
    url: `https://olx.com.br/anuncio/${analysisId}`,
    source: "olx.com.br",
    status,
    price,
    medianNow: 70_000,
    deltaPct: priceDelta(price, 70_000),
    below: price < 70_000,
    lastSeenAt: "2026-01-01T12:00:00.000Z",
    disappearedAt: null,
    events: [],
  };
}

const analyses: PriceWatchAnalysis[] = [
  {
    analysisId: 1,
    brand: "Hyundai",
    model: "HB20S",
    year: 2020,
    median: 70_000,
    fipe: 65_000,
    offers: [offer(1, 50_000), offer(1, 60_000, "sumiu")],
  },
  {
    analysisId: 2,
    brand: "Toyota",
    model: "YARIS XS",
    year: 2022,
    median: 80_000,
    fipe: 55_000,
    offers: [],
  },
];

test("menor preço capturado vem primeiro; sem captura usa FIPE", () => {
  const cars = buildPriceWatchCars(analyses);
  const ranked = rankPriceWatchCars(cars, base);
  assert.equal(ranked.total, 2);
  assert.equal(ranked.cars[0].analysisId, 1);
  assert.equal(ranked.cars[0].priceSource, "achado");
  assert.equal(ranked.cars[0].bestPrice, 50_000);
  assert.equal(ranked.cars[1].analysisId, 2);
  assert.equal(ranked.cars[1].priceSource, "fipe");
  assert.equal(ranked.cars[1].bestPrice, 55_000);
  assert.equal(ranked.counts.sumidos, 1);
});

test("filtros de modelo/valor e estado sumidos reduz a lista", () => {
  const cars = buildPriceWatchCars(analyses);
  assert.equal(rankPriceWatchCars(cars, { ...base, modelo: "yaris" }).total, 1);
  assert.equal(rankPriceWatchCars(cars, { ...base, valor: 52_000 }).total, 1);
  const gone = rankPriceWatchCars(cars, { ...base, view: "sumidos" });
  assert.equal(gone.total, 1);
  assert.equal(gone.cars[0].bestPrice, 60_000);
  // O preço de um ativo mais barato não pode fazer o sumido passar no filtro.
  assert.equal(rankPriceWatchCars(cars, { ...base, view: "sumidos", valor: 55_000 }).total, 0);
});

test("paginação de 10 e parâmetros inválidos", () => {
  const many = Array.from({ length: 11 }, (_, i): PriceWatchAnalysis => ({
    ...analyses[1],
    analysisId: i + 10,
    fipe: 100_000 - i * 1_000,
  }));
  const page2 = rankPriceWatchCars(buildPriceWatchCars(many), { ...base, page: 2 });
  assert.equal(page2.cars.length, 1);
  assert.equal(page2.pages, 2);
  assert.deepEqual(parsePriceWatchParams({ view: "sumidos", page: "0", id: "x", valor: "80000" }), {
    ...base,
    view: "sumidos",
    valor: 80_000,
  });
});
