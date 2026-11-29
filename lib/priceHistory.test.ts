import assert from "node:assert/strict";
import test from "node:test";
import { recordPriceWatch, type OfferLike, type PriceWatch } from "./priceHistory.ts";

const capturedAt = new Date("2026-01-01T12:00:00.000Z");
const now = new Date("2026-01-02T12:00:00.000Z");

function offer(id: number, price: number | null, url: string | null = `https://olx.com.br/anuncio/${id}`): OfferLike {
  return { id, title: `anúncio ${id}`, url, source: "olx.com.br", price, capturedAt };
}

test("histórico começa com captura e mediana da época", () => {
  const watch = recordPriceWatch(null, [], [offer(1, 60_000)], 70_000, now);
  assert.equal(watch.offers.length, 1);
  assert.equal(watch.offers[0].status, "ativo");
  assert.equal(watch.offers[0].price, 60_000);
  assert.equal(watch.offers[0].median, 70_000);
  assert.deepEqual(
    watch.offers[0].events.map((e) => e.event),
    ["captura"],
  );
});

test("mudança de preço guarda o valor antigo no evento", () => {
  const first = recordPriceWatch(null, [], [offer(1, 60_000)], 70_000, now);
  const changed = recordPriceWatch(first, [offer(1, 60_000)], [offer(1, 59_000)], 71_000, now);
  assert.equal(changed.offers[0].price, 59_000);
  assert.equal(changed.offers[0].events[0].price, 60_000);
  assert.equal(changed.offers[0].events.at(-1)?.event, "preco");
  assert.equal(changed.offers[0].events.at(-1)?.median, 71_000);
});

test("sumiço preserva o preço; volta gera evento sem apagar o histórico", () => {
  const seen = recordPriceWatch(null, [], [offer(1, 60_000)], 70_000, now);
  const gone: PriceWatch = recordPriceWatch(seen, [offer(1, 60_000)], [], 72_000, now);
  assert.equal(gone.offers[0].status, "sumiu");
  assert.equal(gone.offers[0].price, 60_000);
  assert.equal(gone.offers[0].disappearedAt, now.toISOString());
  assert.equal(gone.offers[0].events.at(-1)?.event, "sumiu");

  const back = recordPriceWatch(gone, [offer(1, 60_000)], [offer(1, 60_000)], 72_000, now);
  assert.equal(back.offers[0].status, "ativo");
  assert.equal(back.offers[0].disappearedAt, null);
  assert.equal(back.offers[0].events.at(-1)?.event, "voltou");
  assert.equal(back.offers[0].events.length, 3);
});

test("manual sem URL entra; leilão e preço nulo ficam fora", () => {
  const manual: OfferLike = { ...offer(9, 55_000, null), kind: "manual" };
  const auction = { ...offer(10, 50_000), auction: true };
  const noPrice = offer(11, null);
  const watch = recordPriceWatch(null, [], [manual, auction, noPrice], 70_000, now);
  assert.equal(watch.offers.length, 1);
  assert.equal(watch.offers[0].key, "manual:9");
});

test("teto mantém anúncios sumidos, não os mais novos", () => {
  const seen = recordPriceWatch(null, [], [offer(1, 60_000)], 70_000, now);
  const gone = recordPriceWatch(seen, [offer(1, 60_000)], [], 70_000, now);
  const key = gone.offers[0].key;
  const fresh = Array.from({ length: 200 }, (_, i) => offer(i + 2, 50_000 + i));
  const capped = recordPriceWatch(gone, [], fresh, 70_000, now);
  assert.equal(capped.offers.length, 200);
  assert.ok(capped.offers.some((o) => o.key === key && o.status === "sumiu" && o.price === 60_000));
});
