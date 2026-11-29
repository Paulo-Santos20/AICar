import assert from "node:assert/strict";
import test from "node:test";
import { composite, consumoScore, median, priceScore, DEFAULT_WEIGHTS } from "./ranking.ts";

test("priceScore respeita a âncora do orçamento", () => {
  assert.equal(priceScore(40000, 80000), 10); // metade do orçamento
  assert.equal(priceScore(80000, 80000), 5); // no teto
  assert.equal(priceScore(120000, 80000), 0); // 1,5× o teto
  assert.equal(priceScore(60000, 80000), 7.5); // meio do primeiro trecho
  assert.equal(priceScore(null, 80000), 5);
});

test("consumoScore respeita a âncora urbana", () => {
  assert.equal(consumoScore(16), 10);
  assert.equal(consumoScore(12), 5);
  assert.equal(consumoScore(12.9), 6.1);
  assert.equal(consumoScore(12.2), 5.3);
  assert.equal(consumoScore(11.9), 4.9);
  assert.equal(consumoScore(6), 0);
  assert.equal(consumoScore(null), 5);
});

test("composite ignora critério sem nota e peso zero", () => {
  const scores = { preco: 10, manutencao: 5, conforto: 0 };
  const weights = { preco: 50, manutencao: 50, conforto: 0 };
  assert.equal(composite(scores, weights), 7.5);
  assert.equal(composite({}, DEFAULT_WEIGHTS), 0);
});

test("median descarta preços inválidos", () => {
  assert.equal(median([50000, 60000, 70000]), 60000);
  assert.equal(median([50000, 70000]), 60000);
  assert.equal(median([0, -1]), null);
});
