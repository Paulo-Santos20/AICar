import assert from "node:assert/strict";
import test from "node:test";
import { readKeys } from "./env.ts";
import {
  batchWindow,
  buildCarPayloads,
  canonicalUrl,
  carFamily,
  carGroupKey,
  completionPercent,
  extractJson,
  familyName,
  isAggregator,
  isAuction,
  isAutomaticCar,
  isDeal,
  isPromotion,
  matchCarLabel,
  mileageBandFromKm,
  mileageBandLabel,
  mileageFromText,
  normalizeFipe,
  offerMatchesCar,
  offerState,
  plausiblePrice,
  reliabilityCap,
  priceCondition,
  priceForListing,
  priceFromSnippet,
  rateWindow,
  searchYear,
  shortCarName,
} from "./pure.ts";
import { chatIds, chatKey } from "./chat.ts";
import { dateBR, dateTimeBR } from "./format.ts";
import { cleanWeights, offerMedian } from "./ranking.ts";
import {
  cleanDetails,
  consumoLabel,
  desempenhoLabel,
  isManualCar,
  sourceHref,
  specSourceMatches,
} from "./pure.ts";
import { csvCell, exportUrl, parseWeights, toCsv } from "./export.ts";
import { detailsPrompt, RANKING_UPDATE_SCHEMA, rankingPrompt } from "./prompts.ts";
import { cleanAds, isListingPage, parseNapistaItems, parseOlxCards } from "./scrape.ts";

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

test("lote envia carro achatado, sem wrapper que cause 400", () => {
  const [job] = buildCarPayloads(
    [
      {
        brandCode: "23",
        brandName: "GM - Chevrolet",
        modelCode: "8988",
        modelName: "ONIX HATCH 1.0",
        yearCode: "2021-5",
        yearName: "2021 Flex",
      },
    ],
    new Date("2026-11-28T00:00:00Z"),
  );
  assert.equal("car" in job, false);
  assert.equal(job.brand, "GM - Chevrolet");
  assert.equal(job.year, 2021);
  assert.equal(job.fuel, "Flex");
  assert.deepEqual(job.fipe, { brand: "23", model: "8988", year: "2021-5" });
});

test("4º carro na janela cai na fila em vez de virar 429", () => {
  const t = 1_000_000;
  assert.equal(rateWindow([t, t, t], 1, t + 1000).allowed, false);
  assert.equal(rateWindow([t, t], 1, t + 1000).allowed, true);
  assert.equal(rateWindow([t, t, t], 1, t + 11 * 60_000).allowed, true);
});

test("preço do anúncio é lido do trecho e validado contra a FIPE", () => {
  assert.equal(priceFromSnippet("Onix 2021 por R$ 58.506,00 à venda"), 58506);
  assert.equal(priceFromSnippet("faixa R$ 58506 a R$ 60000"), 58506);
  assert.equal(priceFromSnippet("sem valor"), null);
  assert.equal(plausiblePrice(58506, 58000), true);
  assert.equal(plausiblePrice(9000, 58000), false);
  assert.equal(plausiblePrice(120000, 58000), false);
  assert.equal(plausiblePrice(41990, 70710), false); // preço-chamariz de página de busca
  assert.equal(plausiblePrice(68900, 70710), true);
  assert.equal(priceCondition("Onix seminovo 2021", "usado"), "seminovo");
  assert.equal(priceCondition("Onix usado", "novo"), "usado");
  assert.equal(priceCondition("Onix zero km", "usado"), "novo");
  assert.equal(priceCondition("Onix zero km, 84.000 km", "novo", 84000), "seminovo");
  assert.equal(priceCondition("Onix 60.000 km", "novo", 60000), "seminovo");
});

test("só entra o anúncio da versão pedida; agregador e preço-chamariz fora", () => {
  const etios = { model: "ETIOS X Sedan 1.5 Flex 16V 5p Aut.", year: 2021 };
  assert.equal(isAggregator("Etios até 2021 - veja modelos"), true);
  assert.equal(isAggregator("Etios X Sedan 1.5 Aut. 2021 em Recife"), false);
  // Listing de loja com anúncios reais não é página "até 20xx".
  assert.equal(isAggregator("Toyota Etios Usados, seminovos e Novos PE"), false);
  assert.equal(offerMatchesCar(etios, "Etios X Sedan 1.5 Aut. 2021 usado"), true);
  assert.equal(offerMatchesCar(etios, "Etios X Sedan 1.5 Mec. 2021 usado"), false);
  assert.equal(offerMatchesCar(etios, "Etios X Sedan 1.3 Aut. 2021 usado"), false);
  assert.equal(offerMatchesCar(etios, "Etios Sedan 1.5 Aut. 2019 usado"), false);
  assert.equal(offerMatchesCar(etios, "Etios Sedan 1.5 Aut. 2022 usado"), true);
  // Sedã não é hatch: o mesmo anúncio não pode entrar nas duas versões.
  const yarisSed = { model: "YARIS XL Plus Con. Sed. 1.5 Flex 16V Aut", year: 2020 };
  const yarisHatch = { model: "YARIS XL Plus Con. 1.5 Flex 16V 5p Aut.", year: 2021 };
  assert.equal(
    offerMatchesCar(yarisSed, "", "Toyota Yaris XL Plus Con. 1.5 Flex 16V 5P AUT 2021"),
    false,
  );
  assert.equal(
    offerMatchesCar(yarisHatch, "", "Toyota Yaris XL Plus Con. Sed. 1.5 Flex 16V AUT 2021"),
    false,
  );
  // "Onix Plus" e "Onix 1.0 Turbo Auto" não são o Onix hatch manual pedido.
  const onixMec = { model: "ONIX HATCH 1.0 12V Flex 5p Mec.", year: 2021 };
  assert.equal(
    offerMatchesCar(onixMec, "", "Chevrolet Onix Hatch 1.0 12V Flex Mec. 4P 2021"),
    true,
  );
  assert.equal(
    offerMatchesCar(onixMec, "", "Chevrolet Onix Plus 1.0 Turbo Ltz 2021"),
    false,
  );
  assert.equal(
    offerMatchesCar(onixMec, "", "Chevrolet Onix 1.0 Turbo Premier Auto 2021"),
    false,
  );
  assert.equal(
    offerMatchesCar({ model: "COROLLA XEI 2.0 Flex 16V Aut.", year: 2021 }, "", "Toyota Corolla Cross XRE 2021"),
    false,
  );
  // Acabamento é parte da versão: Highline não é Comfortline, Allure não é Like.
  const nivus = { model: "Nivus Highline 1.0 200 TSI Flex Aut.", year: 2023 };
  assert.equal(
    offerMatchesCar(nivus, "", "Volkswagen Nivus 1.0 200 Tsi Highline Auto 2023"),
    true,
  );
  assert.equal(
    offerMatchesCar(nivus, "", "Volkswagen Nivus 1.0 200 Tsi Comfortline Auto 2023"),
    false,
  );
  assert.equal(
    offerMatchesCar({ model: "208 Allure 1.0 Turbo Flex 5p Aut.", year: 2024 }, "", "Peugeot 208 1.0 Like 2024"),
    false,
  );
  // O título é o anúncio, não o texto agregado da página da loja.
  assert.equal(
    offerMatchesCar(
      etios,
      "Etios X Sedan 1.5 Aut. 2021 e Mec. 2020 na loja",
      "Etios X Sedan 1.5 Mec. 4P Usados e Novos",
    ),
    false,
  );
  assert.equal(
    offerMatchesCar(
      { model: "POLO Comfort. 200 TSI 1.0 Flex 12V Aut.", year: 2022 },
      "Polo 2022 usado na loja",
      "Polo Comfort. 200 TSI 1.0 Flex 12V Aut. 2019 Usados e Novos",
    ),
    false,
  );
  // Página de loja lista outros anos/motores no corpo; o título decide.
  assert.equal(
    offerMatchesCar(
      etios,
      "Etios X Sedan 1.5 Aut. 2021. Veja também 2018, 2019 e 1.3 Mec.",
      "Etios X Sedan 1.5 Aut. 2021",
    ),
    true,
  );
  assert.equal(
    priceForListing("Etios X Sedan 1.5 Aut. 2021 por R$ 68.900,00 em Recife", etios.model, 70710),
    68900,
  );
  assert.equal(
    priceForListing("Etios 2021 a partir de R$ 41.990 e R$ 68.900", etios.model, 70710),
    68900,
  );
  assert.equal(priceForListing("sem preço", etios.model, 70710), null);
});

test("km, leilão e promoção são lidos do anúncio", () => {
  assert.equal(mileageFromText("Onix 45.000 km"), 45000);
  assert.equal(mileageFromText("Onix 45 mil km"), 45000);
  assert.equal(mileageFromText("sem km informado"), null);
  assert.equal(isAuction("lote de leilão, recuperável"), true);
  assert.equal(isAuction("loja em Recife"), false);
  assert.equal(isPromotion("desconto de R$ 2.000"), true);
  assert.equal(isPromotion("anúncio da loja"), false);
});

test("faixa de km e estado são campos independentes", () => {
  assert.equal(mileageBandLabel("zero"), "0 km");
  assert.equal(mileageBandLabel("media"), "média monta (30 a 80 mil km)");
  assert.equal(mileageBandLabel("inexistente"), null);
  assert.deepEqual(offerState("usado"), { condition: "usado", auction: false });
  assert.deepEqual(offerState("leilao"), { condition: "leilão", auction: true });
  assert.deepEqual(offerState(null), { condition: null, auction: false });
});

test("completude vira porcentagem a partir de n/n", () => {
  assert.equal(completionPercent("9/9"), 100);
  assert.equal(completionPercent(" 6 / 9 "), 67);
  assert.equal(completionPercent("—"), null);
  assert.equal(completionPercent(null), null);
});

test("mediana aceita manual sem URL, ignora leilão e preço fora da FIPE", () => {
  const fipe = 50_000;
  assert.equal(
    offerMedian(
      [
        { price: 50_000 },
        { price: 48_000, auction: true },
        { price: 9_000 },
        { price: null },
      ],
      fipe,
    ),
    50_000,
  );
  assert.equal(offerMedian([{ price: 48_000 }, { price: 52_000 }], fipe), 50_000);
  const fipeEtios = 70_710;
  assert.equal(
    offerMedian(
      [
        { price: 60_000, source: "olx.com.br" },
        { price: 62_000, source: "olx.com.br" },
      ],
      fipeEtios,
    ),
    fipeEtios,
  );
  assert.equal(
    offerMedian(
      [
        { price: 60_000, source: "olx.com.br" },
        { price: 68_000, source: "webmotors.com.br" },
      ],
      fipeEtios,
    ),
    64_000,
  );
  // Preço digitado pelo usuário continua valendo sozinho.
  assert.equal(offerMedian([{ price: 58_900, source: "manual" }], fipeEtios), 58_900);
});

test("busca usa ano mínimo quando o ano exato não importa", () => {
  assert.equal(searchYear(2021), "2021");
  assert.equal(searchYear(2016, 2016), "2016 ou mais novo");
});

test("nome curto remove ruído da FIPE e mantém motor e câmbio", () => {
  assert.equal(shortCarName("ONIX HATCH 1.0 12V Flex 5p Mec."), "Onix 1.0 Mec.");
  assert.equal(
    shortCarName("YARIS XL Plus Con. Sed. 1.5 Flex 16V Aut."),
    "Yaris XL Plus Con. Sed. 1.5 Aut.",
  );
  assert.equal(
    shortCarName("ONIX  Lollapalooza 1.0 F.Power 5p Mec."),
    "Onix Lollapalooza 1.0 F.Power Mec.",
  );
  assert.equal(familyName("YARIS X-WAY Connect 1.5 Flex 16V 5p Aut."), "Yaris");
  assert.equal(familyName("208 Active 1.0 Turbo 200 5p Aut."), "208");
});

test("campo de preço aceita carro digitado ou da lista", () => {
  const rows = [
    { id: 86, brand: "Toyota", model: "ETIOS X Sedan 1.5 Aut.", year: 2021 },
    { id: 15, brand: "Toyota", model: "YARIS XL Plus 1.5 Aut.", year: 2022 },
  ];
  assert.equal(matchCarLabel(rows, "Toyota Etios X Sedan 1.5 Aut. · 2021")?.id, 86);
  assert.equal(matchCarLabel(rows, "toyota etios 2021")?.id, 86);
  assert.equal(matchCarLabel(rows, "YARIS 2022")?.id, 15);
  assert.equal(matchCarLabel(rows, "Honda Civic 2020"), undefined);
});

test("agrupamento junta só fichas do mesmo carro, não versões parecidas", () => {
  assert.equal(
    carGroupKey({ fipeCode: "004519-5", model: "Onix", year: 2021 }),
    carGroupKey({ fipeCode: "004519-5", model: "ONIX HATCH 1.0 12V Flex 5p Mec.", year: 2021 }),
  );
  assert.notEqual(
    carGroupKey({ fipeCode: "004519-5", model: "ONIX HATCH 1.0 12V Flex 5p Mec.", year: 2021 }),
    carGroupKey({ fipeCode: "004511-0", model: "ONIX HATCH 1.0 12V TB Flex 5p Aut.", year: 2021 }),
  );
  assert.notEqual(
    carGroupKey({ fipeCode: null, model: "YARIS S 1.5 Flex 16V 5p Aut.", year: 2021 }),
    carGroupKey({ fipeCode: null, model: "YARIS X-WAY 1.5 Flex 16V 5p Aut.", year: 2021 }),
  );
});

test("lista de modelos encurta para a família do carro", () => {
  assert.equal(carFamily("", "Grand Saveiro Xtreme/Street 1.6/1.8/2.0"), "Saveiro");
  assert.equal(carFamily("", "Band.Jipe Capota De Lona Diesel"), "Bandeirante");
  assert.equal(carFamily("", "Band. Jipe 4x4 Sport 3.7 Diesel"), "Bandeirante");
  assert.equal(carFamily("", "Band.Picape CD Chassi Curto Diesel"), "Bandeirante");
  assert.equal(carFamily("", "New Beetle 2.0 Mi Mec./Aut."), "New Beetle");
  assert.equal(carFamily("", "ONIX HATCH 1.0 12V Flex 5p Mec."), "Onix");
  assert.equal(carFamily("", "ONIX SEDAN PLUS LT 1.0 TB Aut."), "Onix Plus");
  assert.equal(carFamily("", "COROLLA CROSS XRX 2.0 Aut."), "Corolla Cross");
  assert.equal(carFamily("", "ETIOS CROSS 1.5 Flex 16V 5p Mec."), "Etios Cross");
  assert.notEqual(
    carFamily("", "GRAND CHEROKEE LAREDO 3.6"),
    carFamily("", "CHEROKEE SPORT 4.0 Mec./Aut."),
  );
});

test("km digitada define a faixa; leilão carrega o subtipo no estado", () => {
  assert.equal(mileageBandFromKm(0), "zero");
  assert.equal(mileageBandFromKm(25_000), "baixa");
  assert.equal(mileageBandFromKm(60_000), "media");
  assert.equal(mileageBandFromKm(90_000), "alta");
  assert.equal(mileageBandFromKm(null), null);
  assert.deepEqual(offerState("leilao_media"), {
    condition: "leilão · média monta",
    auction: true,
  });
  assert.deepEqual(offerState("leilao_financeira"), {
    condition: "leilão · financeira",
    auction: true,
  });
  assert.deepEqual(offerState("leilao_sem_documento"), {
    condition: "leilão · não consta documento",
    auction: true,
  });
  assert.deepEqual(offerState("usado"), { condition: "usado", auction: false });
});

test("horário é sempre o de Brasília, mesmo com servidor em UTC", () => {
  assert.equal(dateTimeBR("2026-11-28T20:17:00Z"), "28/11/26, 17:17");
  assert.equal(dateBR("2026-11-29T02:30:00Z"), "28/11/26");
});

test("pesos aceitos só nos critérios conhecidos e entre 0 e 100", () => {
  const w = cleanWeights({ preco: 999, lixo: 50, consumo: -5 });
  assert.equal(w.preco, 100);
  assert.equal(w.consumo, 0);
  assert.equal("lixo" in w, false);
  assert.equal(w.revenda, 15);
});

test("acabamento curto não casa com versão maior (LT não é LTZ)", () => {
  const onix = { model: "ONIX HATCH LT 1.0 12V TB Flex 5p Aut.", year: 2022 };
  assert.equal(
    offerMatchesCar(onix, "", "Chevrolet Onix Hatch LTZ 1.0 12V TB Flex Aut. 2023"),
    false,
  );
  assert.equal(
    offerMatchesCar(onix, "", "Chevrolet Onix 1.0 LT 12V 2022"),
    true,
  );
});

test("ficha técnica de outro modelo/ano não sustenta números", () => {
  const onix = { model: "ONIX HATCH LT 1.0 12V TB Flex 5p Aut.", year: 2022 };
  const errada =
    "Mobiauto — https://www.mobiauto.com.br/tabela-fipe/carros/chevrolet/onix-plus/2026/ltz-1-0-turbo-aut";
  assert.equal(specSourceMatches(errada, onix), false);
  assert.equal(
    specSourceMatches("Toyota — https://media.toyota.com.br/ea444936.pdf", onix),
    true,
  );
  const d = cleanDetails(
    {
      consumo: { cidade: 12.2, estrada: 16.8, fonte: errada },
      desempenho: { potencia: 116, fonte: errada },
      manutencao: { nota: 6.5 },
    },
    onix,
  );
  assert.equal(d?.consumo, undefined);
  assert.equal(d?.desempenho, undefined);
  assert.equal(d?.manutencao?.nota, 6.5);
});

test("confiança do Onix Turbo respeita a correia banhada a óleo", () => {
  const cap = reliabilityCap("ONIX HATCH LT 1.0 12V TB Flex 5p Aut.", 8.2);
  assert.equal(cap?.score, 6.5);
  assert.match(cap?.rationale ?? "", /correia dentada banhada a óleo/);
  assert.equal(reliabilityCap("ONIX HATCH LT 1.0 12V TB Flex 5p Aut.", 5.1), null);
  assert.equal(reliabilityCap("YARIS XS 1.5 Flex 16V Aut.", 9), null);
});

test("código FIPE identifica manual mesmo sem 'Mec.' no nome", () => {
  assert.equal(isManualCar("CRONOS DRIVE 1.3 8V Flex", "001505-9"), true);
  assert.equal(isManualCar("ONIX HATCH LT 1.0 12V TB Flex 5p Aut.", "004514-4"), false);
});

test("só automáticos entram nas buscas e listas", () => {
  assert.equal(isAutomaticCar("ONIX HATCH LT 1.0 12V TB Flex 5p Aut."), true);
  assert.equal(isAutomaticCar("POLO 200 TSI 1.0 Flex 12V CVT"), true);
  assert.equal(isAutomaticCar("ETIOS XS Sedan 1.5 Flex 16V 4p Mec."), false);
  assert.equal(isAutomaticCar("CRONOS DRIVE 1.3 8V Flex", "001505-9"), false);
  assert.equal(isAutomaticCar("CRONOS DRIVE 1.3 8V Flex"), false);
});

test("detalhes saneiam números e listas; sem evidência não inventa", () => {
  const d = cleanDetails({
    consumo: {
      cidade: "11,9 km/l",
      estrada: 15.54,
      fonte: "Inmetro — https://www.gov.br/inmetro/pt-br/assuntos",
    },
    ipva: { percentual: 4, valor: "R$ 2.135", estado: "SP" },
    manutencao: { revisao: 850, pecas: "média", nota: 6.55 },
    observacoes: { bons: ["econômico", 42, ""] },
  });
  assert.equal(d?.consumo?.cidade, 11.9);
  assert.equal(d?.consumo?.estrada, 15.5);
  assert.equal(d?.ipva?.valor, 2135);
  assert.equal(d?.manutencao?.nota, 6.6);
  assert.deepEqual(d?.observacoes?.bons, ["econômico"]);
  assert.equal(consumoLabel(d), "11,9 cidade · 15,5 estrada km/l");
  assert.equal(cleanDetails({ consumo: { cidade: "abc" } }), null);
  assert.equal(cleanDetails(null), null);
});

test("câmbio manual é reconhecido pelo nome da versão da FIPE", () => {
  assert.equal(isManualCar("ONIX HATCH 1.4 8V FlexPower 5p Mec."), true);
  assert.equal(isManualCar("208 Griffe 1.6 Flex 16V 5p Manual"), true);
  assert.equal(isManualCar("ONIX HATCH LTZ 1.0 12V TB Flex 5p Aut."), false);
  assert.equal(isManualCar("CITY Sedan EXL 1.5 Flex 16V Aut"), false);
});

test("lotes do ranking cobrem todas as fichas sem repetir e fecham no fim", () => {
  assert.deepEqual(batchWindow(0, 8, 64), { start: 0, end: 8, done: false, next: 8 });
  assert.deepEqual(batchWindow(56, 8, 64), { start: 56, end: 64, done: true, next: null });
  assert.deepEqual(batchWindow(99, 8, 64), { start: 64, end: 64, done: true, next: null });
});

test("CSV usa ;, aspas duplas e vírgula decimal", () => {
  assert.equal(csvCell('a;b "c"'), '"a;b ""c"""');
  assert.equal(csvCell(6.4), "6,4");
  assert.equal(csvCell(null), "");
  assert.equal(toCsv([["a", "b"], [1, 2]]), "\uFEFFa;b\r\n1;2\r\n");
  assert.match(exportUrl({ scope: "ranking", top: 30, weights: { preco: 25 } }), /top=30/);
  assert.match(exportUrl({ scope: "analise", id: 7 }), /scope=analise&id=7/);
  const w = parseWeights("preco:25,lixo:5");
  assert.equal(w.preco, 25);
  assert.equal("lixo" in w, false);
});

test("refresh do ranking exige rationale por critério e rubrica no prompt", () => {
  const item = RANKING_UPDATE_SCHEMA.properties.updates.items.properties.scores.items;
  assert.equal(item.properties.rationale.type, "STRING");
  assert.ok(item.required.includes("rationale"));
  const prompt = rankingPrompt({});
  assert.match(prompt, /uma casa decimal/i);
  assert.match(prompt, /Julgue livremente de 0 a 10 o equilíbrio/);
  assert.doesNotMatch(prompt, /claramente urbano/);
  assert.match(prompt, /vende em <15 dias sem deságio/);
  assert.match(prompt, /ofertas\.total/);
  assert.match(prompt, /desempenhoFonte/);
  assert.match(prompt, /confidence.*baixa/i);
});

test("desempenho saneia números e mostra 0-100 em segundos", () => {
  const d = cleanDetails({
    desempenho: {
      motor: "1.0 Turbo Flex",
      potencia: 116,
      torque: "200 Nm",
      zeroA100: "9,8 s",
      velocidadeMax: 190,
      peso: "1.120 kg",
      fonte: "Quatro Rodas — https://quatrorodas.abril.com.br/testes",
    },
  });
  assert.equal(
    desempenhoLabel(d),
    "1.0 Turbo Flex · 116 cv · 200 Nm · 0-100 em 9,8 s · 190 km/h · 1.120 kg · 10 kg/cv",
  );
  assert.equal(
    sourceHref(d?.desempenho?.fonte),
    "https://quatrorodas.abril.com.br/testes",
  );
  assert.equal(cleanDetails({ desempenho: { zeroA100: "abc" } }), null);
  const longa = cleanDetails({
    consumo: { cidade: 12, fonte: "Inmetro — https://exemplo.com.br/" + "a".repeat(200) },
  });
  assert.equal(longa?.consumo?.fonte?.endsWith("a".repeat(200)), true);
});

test("fonte de vídeo/loja não sustenta números e torque kgf·m vira Nm", () => {
  const ruim = cleanDetails({
    consumo: { cidade: 12, estrada: 15, fonte: "YouTube — https://www.youtube.com/watch?v=x" },
    desempenho: {
      motor: "1.5",
      potencia: 105,
      torque: 14.9,
      fonte: "Loja — https://www.facebook.com/loja/videos/x",
    },
  });
  assert.equal(ruim?.consumo, undefined);
  assert.equal(ruim?.desempenho?.potencia, null);
  assert.equal(ruim?.desempenho?.torque, null);
  assert.equal(ruim?.desempenho?.motor, "1.5");

  const bom = cleanDetails({
    consumo: { cidade: 12, estrada: 15, fonte: "Inmetro — https://media.toyota.com.br/ficha.pdf" },
    desempenho: { torque: 14.9, fonte: "Carros na Web — https://www.carrosnaweb.com.br/ficha" },
  });
  assert.equal(bom?.consumo?.cidade, 12);
  assert.equal(bom?.desempenho?.torque, 146.1);
  const prompt = detailsPrompt(
    { brand: "Toyota", model: "Yaris", year: 2020 },
    [],
    "full",
  );
  assert.match(prompt, /kgf·m/);
  assert.match(prompt, /Proibido como fonte de número/);
});

test("prompt de desempenho não confunde 0-100 com velocidade", () => {
  const p = detailsPrompt(
    { brand: "Toyota", model: "Yaris", year: 2020 },
    [{ title: "teste", url: "https://x", content: "0 a 100 em 10,5 s" }],
    "desempenho",
  );
  assert.match(p, /zeroA100 em SEGUNDOS/);
  assert.match(p, /velocidadeMax em km\/h/);
  assert.match(p, /Preencha só o bloco desempenho/);
});

test("prompt de ranking não deixa a IA recalcular consumo/manutenção nem elogiar marca", () => {
  const p = rankingPrompt([{ id: 1 }]);
  assert.match(p, /Não envie "preco", "consumo" ou "manutencao"/);
  assert.match(p, /"marca confiável", anúncio e loja não são evidência/);
  const research = detailsPrompt(
    { brand: "GM - Chevrolet", model: "ONIX HATCH LT 1.0 12V TB Flex 5p Aut.", year: 2022 },
    [],
    "full",
  );
  assert.match(research, /correia banhada a óleo/);
});

test("prompt exige consumo medido e IPVA de Pernambuco quando a fonte omite", () => {
  const p = detailsPrompt({ brand: "Toyota", model: "Etios", year: 2021 }, [], "full", 70_710);
  assert.match(p, /NUNCA use "relatos de proprietários"/);
  assert.match(p, /Pernambuco \(2,4%/);
  assert.match(p, /FIPE DE REFERÊNCIA: R\$ 70710/);
  assert.match(p, /NUNCA liste como defeito/);
});

test("observações não acusam ausência de item incomum na categoria", () => {
  const d = cleanDetails({
    observacoes: {
      bons: ["econômico"],
      ruins: ["Falta de computador de bordo", "Ausência de teto solar", "Câmbio de 4 marchas"],
    },
  });
  assert.deepEqual(d?.observacoes?.ruins, ["Câmbio de 4 marchas"]);
});

test("chave do chat é estável e troca a ordem do comparativo não muda a conversa", () => {
  assert.equal(chatKey("analise", [7]), "a:7");
  assert.equal(chatKey("comparativo", [7, 12]), "c:7-12");
  assert.equal(chatKey("comparativo", [12, 7]), "c:7-12");
  assert.deepEqual(chatIds("comparativo", ["12", "7", "12"]), [7, 12]);
  assert.deepEqual(chatIds("analise", ["7"]), [7]);
  assert.equal(chatIds("analise", ["7", "8"]), null);
  assert.equal(chatIds("comparativo", ["7"]), null);
});

test("scraper da OLX lê título, preço, km e promoção do card", () => {
  const html = `
    <section class="olx-adcard">
      <a data-testid="adcard-link" class="olx-adcard__link"
         title="Toyota Yaris XL 1.3 Flex 16V 5P Aut. 2020"
         href="https://pe.olx.com.br/grande-recife/autos-e-pecas/carros-vans-e-utilitarios/toyota-yaris-xl-1-3-flex-16v-5p-aut-2020-1532241557">
        <h2>Toyota Yaris XL 1.3 Flex 16V 5P Aut. 2020</h2>
      </a>
      <div class="olx-adcard__detail" aria-label="32356 quilômetros rodados"></div>
      <p>Reduziu o preço</p><span>R$ 75.900</span>
    </section>`;
  const [ad] = parseOlxCards(html);
  assert.equal(ad.title, "Toyota Yaris XL 1.3 Flex 16V 5P Aut. 2020");
  assert.equal(ad.price, 75_900);
  assert.equal(ad.mileageKm, 32_356);
  assert.equal(ad.year, 2020);
  assert.equal(ad.source, "olx.com.br");
  assert.equal(ad.promotion, true);
  assert.equal(ad.auction, false);
  assert.deepEqual(parseOlxCards("<html>sem card</html>"), []);
});

test("scraper da Napista lê o JSON-LD da busca", () => {
  const item = {
    "@type": "Vehicle",
    "@id": "https://napista.com.br/anuncios/a79ef1fb-143e-4ea1-8a94-a86b8dcc4fdb",
    name: "Toyota Yaris 1.3 Xl Plus Tech Cvt",
    image: "https://storage.napista.com.br/static/photos/yaris.jpg",
    modelDate: "2019",
    mileageFromOdometer: "94000 KMT",
    itemCondition: "UsedCondition",
    offers: [{ priceSpecification: { price: "65990" } }],
  };
  const html = `<script type="application/ld+json">${JSON.stringify({
    "@type": "SearchResultsPage",
    mainEntity: { itemListElement: [item] },
  })}</script><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        searchResult: {
          offers: [
            {
              id: "a79ef1fb-143e-4ea1-8a94-a86b8dcc4fdb",
              location: { city: "Recife", state: "Pernambuco", uf: "PE" },
            },
          ],
        },
      },
    },
  })}</script>`;
  const [ad] = parseNapistaItems(html);
  assert.equal(ad.state, "Pernambuco");
  assert.equal(ad.city, "Recife");
  assert.equal(ad.price, 65_990);
  assert.equal(ad.mileageKm, 94_000);
  assert.equal(ad.year, 2019);
  assert.equal(ad.source, "napista.com.br");
  assert.equal(ad.condition, "usado");
  assert.deepEqual(ad.photos, ["https://storage.napista.com.br/static/photos/yaris.jpg"]);
  assert.deepEqual(parseNapistaItems("<html>sem json-ld</html>"), []);
});

test("cleanAds descarta estado conhecido de fora de Pernambuco", () => {
  const car = { brand: "Toyota", model: "Yaris", year: 2019 };
  const ad = {
    title: "Toyota Yaris 1.3 Xl Cvt",
    price: 65_990,
    url: "https://napista.com.br/anuncios/a79ef1fb-143e-4ea1-8a94-a86b8dcc4fdb",
    source: "napista.com.br",
    mileageKm: 94_000,
    condition: "usado" as const,
    auction: false,
    promotion: false,
    year: 2019,
  };
  assert.equal(cleanAds([{ ...ad, state: "Pernambuco" }], car, null).length, 1);
  assert.equal(cleanAds([{ ...ad, state: "Pará" }], car, null).length, 0);
  assert.equal(cleanAds([{ ...ad, state: "PE" }], car, null).length, 1);
  assert.equal(cleanAds([{ ...ad, state: "Pernambuco (PE)" }], car, null).length, 1);
  assert.equal(cleanAds([{ ...ad, state: "SP" }], car, null).length, 0);
  assert.equal(cleanAds([ad], car, null).length, 1);
  assert.equal(
    cleanAds([{ ...ad, url: "https://www.chavesnamao.com.br/carro/rj-rio-de-janeiro/toyota-yaris/id-7762949" }], car, null).length,
    0,
  );
  assert.equal(
    cleanAds([{ ...ad, url: "https://www.olx.com.br/autos-e-pecas/carros/estado-pe/toyota-yaris-xl-1532241557" }], car, null).length,
    1,
  );
});

test("página de listagem não é confundida com anúncio", () => {
  assert.equal(
    isListingPage("https://pe.olx.com.br/grande-recife/autos-e-pecas/toyota-yaris-xl-1532241557"),
    false,
  );
  assert.equal(isListingPage("https://www.olx.com.br/autos-e-pecas/carros/estado-pe"), true);
  assert.equal(isListingPage("https://napista.com.br/anuncios/a79ef1fb"), false);
  assert.equal(isListingPage("https://napista.com.br/busca/pe/recife/toyota/yaris"), true);
  assert.equal(isListingPage("https://www.webmotors.com.br/comprar/toyota/etios/2020/82714514"), false);
  assert.equal(isListingPage("https://www.webmotors.com.br/carros/estoque/toyota/etios"), true);
  assert.equal(isListingPage("https://lista.mercadolivre.com.br/toyota-yaris-2020"), true);
  assert.equal(isListingPage("https://www.usadosbr.com/carros/pe/chevrolet/onix?pagina=1"), true);
  assert.equal(
    isListingPage("https://www.usadosbr.com/carros-e-utilitarios/chevrolet/onix/1-0-lt/2021-azul-recife-pernambuco-164"),
    false,
  );
  assert.equal(isListingPage("https://www.chavesnamao.com.br/carro/rj-rio-de-janeiro/volkswagen-t-cross/id-7762949"), false);
  assert.equal(isListingPage("https://www.comprecar.com.br/honda-fit"), true);
  assert.equal(isListingPage("https://www.comprecar.com.br/carros-usados/jundiai/polo-2327361"), false);
  assert.equal(isListingPage("https://carros.trovit.com.br/renegade-diesel-sao-paulo"), true);
  assert.equal(isListingPage("https://tabelacarros.com/modelo/carros/gm/onix/2020"), true);
});

test("oferta muito boa fica entre 80% e 90% da FIPE", () => {
  const fipe = 100_000;
  assert.equal(isDeal(79_000, fipe), false);
  assert.equal(isDeal(80_000, fipe), true);
  assert.equal(isDeal(90_000, fipe), true);
  assert.equal(isDeal(91_000, fipe), false);
  assert.equal(isDeal(null, fipe), false);
  assert.equal(isDeal(90_000, null), false);
});
