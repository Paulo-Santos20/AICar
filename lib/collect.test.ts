import assert from "node:assert/strict";
import test from "node:test";
import {
  parseCollectedPages,
  parseMobiautoCards,
  parseWebmotorsApi,
} from "./collectParsers.ts";

const webmotors = JSON.stringify({
  SearchResults: [
    {
      UniqueId: 82506840,
      Prices: { Price: 63990 },
      Specification: {
        Make: { Value: "Chevrolet" },
        Model: { Value: "Onix" },
        Version: { Value: "1.0 Turbo Flex Plus LTZ Manual" },
        YearFabrication: "2022",
        YearModel: "2022",
        Odometer: 27000,
        NumberPorts: 4,
        Auction: false,
      },
    },
  ],
});

const mobiauto = JSON.stringify({
  ads: [
    {
      title: "CHEVROLET ONIX 1.0 LT SPE/4 106.440km 2019/2019 Bom preço",
      price: 55900,
      url: "https://www.mobiauto.com.br/comprar/carros/mg-pouso-alegre/chevrolet/onix/2019/1-0-lt-spe-4/detalhes/33779083?page=detail",
      mileageKm: 106440,
      year: 2019,
      promotion: true,
    },
  ],
});

test("Webmotors: preço, km, ano e link do anúncio", () => {
  const [ad] = parseWebmotorsApi(webmotors);
  assert.equal(ad.price, 63990);
  assert.equal(ad.mileageKm, 27000);
  assert.equal(ad.year, 2022);
  assert.equal(ad.source, "webmotors.com.br");
  assert.ok(ad.url.endsWith("/2022-2022/82506840"));
});

test("Mobiauto: cards lidos do DOM viram ofertas", () => {
  const [ad] = parseMobiautoCards(mobiauto);
  assert.equal(ad.price, 55900);
  assert.equal(ad.year, 2019);
  assert.equal(ad.promotion, true);
  assert.equal(ad.condition, "usado");
});

test("páginas são roteadas para o parser da fonte", () => {
  const result = parseCollectedPages([
    { source: "webmotors.com.br", url: "https://www.webmotors.com.br/", content: webmotors },
    { source: "mobiauto.com.br", url: "https://www.mobiauto.com.br/", content: mobiauto },
  ]);
  assert.deepEqual(result.sources, ["webmotors.com.br", "mobiauto.com.br"]);
  assert.deepEqual(result.ads.map((ad) => ad.source), ["webmotors.com.br", "mobiauto.com.br"]);
});
