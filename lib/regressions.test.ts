import assert from "node:assert/strict";
import test from "node:test";
import { readKeys } from "./env.ts";
import { canonicalUrl, extractJson, normalizeFipe } from "./pure.ts";
import { cleanWeights } from "./ranking.ts";

test("rótulo de chave usa | e não é cortado por comentário de .env", () => {
  const original = process.env.GEMINI_KEYS;
  process.env.GEMINI_KEYS = "k1|principal,k2|reserva";
  try {
    assert.deepEqual(readKeys("gemini"), [
      { slot: 1, label: "principal", key: "k1" },
      { slot: 2, label: "reserva", key: "k2" },
    ]);
  } finally {
    if (original === undefined) delete process.env.GEMINI_KEYS;
    else process.env.GEMINI_KEYS = original;
  }
});

test("FIPE normaliza codigo numérico para string", () => {
  assert.deepEqual(normalizeFipe([{ codigo: 8988, nome: "Onix" }]), [
    { codigo: "8988", nome: "Onix" },
  ]);
});

test("extractJson ignora markdown e texto ao redor", () => {
  assert.deepEqual(extractJson<{ ok: boolean }>('oi\n```json\n{"ok":true}\n```\nfim'), {
    ok: true,
  });
});

test("allowlist tolera barra final, query e hash", () => {
  assert.equal(
    canonicalUrl("https://olx.com.br/onix/2021/?utm=x#a"),
    "https://olx.com.br/onix/2021",
  );
  assert.equal(canonicalUrl(null), null);
});

test("pesos aceitos só nos critérios conhecidos e entre 0 e 100", () => {
  const w = cleanWeights({ preco: 999, lixo: 50, consumo: -5 });
  assert.equal(w.preco, 100);
  assert.equal(w.consumo, 0);
  assert.equal("lixo" in w, false);
  assert.equal(w.revenda, 15);
});
