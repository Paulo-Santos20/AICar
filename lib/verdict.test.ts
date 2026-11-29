import assert from "node:assert/strict";
import test from "node:test";
import type { ChatRow } from "./chat.ts";
import { fallbackVerdict, verdictHash } from "./verdict.ts";

function car(
  id: number,
  brand: string,
  model: string,
  year: number,
  scores: Record<string, number>,
): ChatRow {
  return {
    car: { brand, model, year },
    analysis: { id, budget: 80000, fipePrice: 70000, marketMedian: 72000, meta: {} },
    scores: Object.entries(scores).map(([criterion, score]) => ({
      criterion,
      score,
      rationale: "",
    })),
    offers: [],
    price: 72000,
  };
}

const etios = car(86, "Toyota", "ETIOS X Sedan", 2021, {
  preco: 8,
  manutencao: 9,
  consumo: 9,
  confiabilidade: 9,
  revenda: 9,
  conforto: 6,
});
const onix = car(15, "Chevrolet", "Onix LT", 2022, {
  preco: 7,
  manutencao: 7,
  consumo: 8,
  confiabilidade: 7,
  revenda: 8,
  conforto: 9,
});

test("hash do veredito é estável, mas muda com a ordem e com os dados", () => {
  assert.equal(verdictHash([etios, onix]), verdictHash([etios, onix]));
  assert.notEqual(verdictHash([etios, onix]), verdictHash([onix, etios]));
  const onixPior = {
    ...onix,
    scores: onix.scores.map((s) =>
      s.criterion === "consumo" ? { ...s, score: 5 } : s,
    ),
  };
  assert.notEqual(verdictHash([etios, onix]), verdictHash([etios, onixPior]));
});

test("fallback escolhe o carro de maior nota e cita os pontos de cada um", () => {
  const text = fallbackVerdict([etios, onix]);
  assert.match(text, /ETIOS X Sedan/);
  assert.match(text, /Onix LT/);
  assert.match(text, /conforto/i);
  assert.match(text, /escolha é Toyota ETIOS X Sedan/);
});
