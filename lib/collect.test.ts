import assert from "node:assert/strict";
import test from "node:test";
import {
  ingestSchema,
  parseCollectedPages,
  parseDetailPages,
  parseMobiautoCards,
  parseMobiautoDetail,
  parseNapistaDetail,
  parseWebmotorsDetail,
  parseMobiautoNext,
  parseOlxDetail,
  parseUsadosbrDetail,
  parseUsadosbrNext,
  parseWebmotorsApi,
} from "./collectParsers.ts";
import { parseOlxCards } from "./scrape.ts";

const webmotors = JSON.stringify({
  SearchResults: [
    {
      UniqueId: 82506840,
      Prices: { Price: 63990 },
      PhotoPath: "2026\\202609\\20260909\\onix-WMIMAGEM02084334576.jpg",
      Media: {
        Photos: [
          { PhotoPath: "2026\\202609\\20260909\\onix-WMIMAGEM0209200444.jpg" },
        ],
      },
      Seller: {
        City: { Value: "Recife" },
        State: { Value: "PE" },
        FantasyName: { Value: "Loja Teste" },
      },
      Specification: {
        Make: { Value: "Chevrolet" },
        Model: { Value: "Onix" },
        Version: { Value: "1.0 Turbo Flex Plus LTZ Manual" },
        YearFabrication: "2022",
        YearModel: "2022",
        Odometer: 27000,
        NumberPorts: 4,
        Auction: false,
        Fuel: "Gasolina e álcool",
        Transmission: "Manual",
        Color: { Primary: "Prata" },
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

const mobiautoHtml = `<html><a href="https://www.mobiauto.com.br/comprar/carros/brasil/chevrolet/onix/2019/1-0-lt-spe-4/detalhes/33779083?page=detail"></a><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: {
    pageProps: {
      deals: {
        results: [
          {
            id: 33779083,
            price: 55900,
            km: 106440,
            priceTag: "GOOD_PRICE",
            trim: {
              name: "1.0 LT SPE/4",
              productionYear: 2019,
              make: { name: "Chevrolet" },
              model: { name: "Onix", year: 2019 },
              fuel: { name: "Flex" },
              transmission: { name: "Manual" },
            },
            dealer: { name: "1000 Valle", location: { city: "Pouso Alegre", state: "MG" } },
            images: [{ imageId: 747870847, position: 0 }],
          },
        ],
      },
    },
  },
})}</script></html>`;

const mobiautoDetailHtml = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: {
    pageProps: {
      deal: {
        price: 55900,
        comments: "Entrada de 3 Mil<br>Aceitamos FGTS",
        modelYear: 2019,
        trimName: "1.0 LT SPE/4",
        dealerName: "1000 Valle",
        dealerCity: "Pouso Alegre",
        dealerState: "MG",
        colorName: "Prata",
        fuelName: "Flex",
        transmissionName: "Manual",
        features: { CAR_COMFORT: [{ id: 2, name: "Ar condicionado" }] },
      },
      images: [{ imageSrc: "https://image1.mobiauto.com.br/images/api/images/v1.0/747870847/transform/x.jpg" }],
    },
  },
})}</script></html>`;

const napistaDetailHtml = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: {
    pageProps: {
      offer: {
        offer: {
          price: 60900,
          versionName: "Onix 1.0",
          description: "Onix Hatch<br>2020<br>97.000 km",
          modelYear: 2020,
          seller: "Jackstar Veículos",
          location: { city: "Curitiba", state: "Paraná" },
          color: "Prata",
          fuelType: "Flex",
          transmissionType: "Manual",
          endOfPlate: "4",
          equipments: [{ name: "Ar condicionado" }],
          features: [{ label: "Air bag" }],
          photos: [
            { url: "https://storage.napista.com.br/2.jpg", order: 1 },
            { url: "https://storage.napista.com.br/1.jpg", order: 0 },
          ],
        },
      },
    },
  },
})}</script></html>`;

const usadosbrHtml = `<html>
<a href="/carros-e-utilitarios/chevrolet/onix/1-0-lt/2021-azul-recife-pernambuco-164"></a>
<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: {
    pageProps: {
      dehydratedState: {
        queries: [
          {
            queryKey: ["veiculos", "carros", { estado: "pe", marca: "chevrolet", modelo: "onix" }],
            state: {
              status: "success",
              data: {
                vehicles: {
                  total: 1,
                  data: [
                    {
                      id: 164,
                      slug: "2021-azul-recife-pernambuco-164",
                      version: {
                        name: "1.0 LT",
                        model: { name: "Onix", brand: { name: "Chevrolet", slug: "chevrolet" } },
                      },
                      yearMod: 2021,
                      value: 67990,
                      km: 48278,
                      zero: 0,
                      fuel: { name: "Flex" },
                      shifter: { name: "Manual" },
                      image: { name: "/media/gallery/2021/onix.webp" },
                      advertiser: {
                        name: "Loja Recife",
                        city: { name: "Recife", state: { abbrev: "PE" } },
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  },
})}</script></html>`;

const usadosbrDetailHtml = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: {
    pageProps: {
      details: {
        vehicle: {
          value: 67990,
          comments: "Onix 1.0 LT<br>2021<br>48.278 km<br>Revisado, IPVA pago.",
          yearMod: 2021,
          version: { name: "1.0 LT", model: { name: "Onix", brand: { name: "Chevrolet" } } },
          images: [{ name: "/media/gallery/1.webp" }, { name: "/media/gallery/2.webp" }],
          optionals: [{ name: "Ar condicionado" }, { name: "Air bag" }],
          advertiser: { name: "Loja Recife", city: { name: "Recife", state: { abbrev: "PE" } } },
          color: { name: "Azul" },
          fuel: { name: "Flex" },
          shifter: { name: "Manual" },
        },
      },
    },
  },
})}</script></html>`;

const olxDetailHtml = `<html><script type="application/ld+json">${JSON.stringify({
  "@type": "Person",
  name: "M2 Autos",
  makesOffer: {
    itemOffered: {
      "@type": "Car",
      description: "Onix 1.0 LT<br>2022<br>76.000 km",
      image: [{ contentUrl: "https://img.olx.com.br/images/17/178601103588225.jpg" }],
    },
  },
})}</script></html>`;

const longDescription = `${"Descrição completa do vendedor. ".repeat(180)}<br>FIM DA DESCRIÇÃO`;
const badges = (items: string[]) =>
  items
    .map(
      (item) =>
        `<div class="advc-optional-subsection__item"><div class="olx-core-badge"><span>${item}</span></div></div>`,
    )
    .join("");

const olxFullDetailHtml = `<html>
<script type="application/ld+json">${JSON.stringify({
  "@type": "Person",
  name: "zeusmultimarcasadm",
  makesOffer: {
    itemOffered: {
      "@type": "Car",
      description: longDescription,
      image: Array.from({ length: 18 }, (_, i) => ({
        contentUrl: `https://img.olx.com.br/images/50/${i}.jpg`,
      })),
      modelDate: "2021",
    },
  },
})}</script>
<script>window.dataLayer = ${JSON.stringify([
  {
    page: {
      detail: {
        adDetail: {
          sellerName: "zeusmultimarcasadm",
          pictures: 18,
          version: "Hatch 1.0 12V Flex Mec. 4P",
          municipality: "Recife",
          state: "PE",
          carcolor: "Preto",
          fuel: "Flex",
          gearbox: "Manual",
          motorpower: "1.0",
          car_steering: "Elétrica",
          doors: "4 portas",
          end_tag: "4",
          gnv_kit: "Sim",
        },
      },
    },
  },
])};</script>
<div class="advc-optional-subsection"><span>Opcionais deste veículo</span><div class="advc-optional-subsection__content">${badges([
  "Air bag",
  "Ar condicionado",
  "Alarme",
  "Computador de bordo",
  "Conexão USB",
  "Interface bluetooth",
  "Sensor de ré",
  "Som",
  "Trava elétrica",
  "Vidro elétrico",
  "Volante multifuncional",
])}</div></div>
<div class="advc-optional-subsection"><span>Diferenciais do vendedor</span><div class="advc-optional-subsection__content">${badges([
  "Apoio na documentação",
  "Entrega do veículo",
  "Higienização do veículo",
  "Laudo cautelar",
])}</div></div>
<div class="advc-adview-section"><span>Informações adicionais</span><div class="olx-core-badge" aria-label="Com manual">Com manual</div><hr class="divider"></div>
</html>`;

test("Webmotors: preço, km, ano, foto e link do anúncio", () => {
  const [ad] = parseWebmotorsApi(webmotors);
  assert.equal(ad.price, 63990);
  assert.equal(ad.mileageKm, 27000);
  assert.equal(ad.year, 2022);
  assert.equal(ad.source, "webmotors.com.br");
  assert.ok(ad.url.endsWith("/2022-2022/82506840"));
  assert.equal(
    ad.photos?.[0],
    "https://image.webmotors.com.br/_fotos/anunciousados/gigante/2026/202609/20260909/onix-WMIMAGEM02084334576.jpg",
  );
  assert.equal(ad.photos?.length, 2);
  assert.equal(ad.city, "Recife");
  assert.equal(ad.gearbox, "Manual");
});

test("Webmotors: API de detalhe também devolve foto e descrição", () => {
  const detail = parseWebmotorsDetail(
    JSON.stringify({
      UniqueId: 82506840,
      PhotoPath: "2026\\202609\\20260909\\onix-WMIMAGEM02084334576.jpg",
      LongComment: "Carro revisado, IPVA pago.",
      Specification: { YearModel: "2022" },
    }),
  );
  assert.equal(detail?.year, 2022);
  assert.match(detail?.description ?? "", /IPVA pago/);
  assert.equal(detail?.photos?.length, 1);
});

test("Mobiauto: cards lidos do DOM viram ofertas", () => {
  const [ad] = parseMobiautoCards(mobiauto);
  assert.equal(ad.price, 55900);
  assert.equal(ad.year, 2019);
  assert.equal(ad.promotion, true);
  assert.equal(ad.condition, "usado");
});

test("Mobiauto: __NEXT_DATA__ da busca vira oferta com foto, versão e revenda", () => {
  const [ad] = parseMobiautoNext(mobiautoHtml);
  assert.equal(ad.price, 55900);
  assert.equal(ad.mileageKm, 106440);
  assert.equal(ad.city, "Pouso Alegre");
  assert.equal(ad.gearbox, "Manual");
  assert.equal(ad.promotion, true);
  assert.match(ad.url, /\/detalhes\/33779083/);
  assert.equal(ad.photos?.[0], "https://image1.mobiauto.com.br/images/api/images/v1.0/747870847/transform/fl_progressive,f_webp,q_70,w_800");
});

test("OLX: card de busca já traz uma foto", () => {
  const html = `<div data-testid="adcard-link" title="Chevrolet Onix 2022" href="https://pe.olx.com.br/grande-recife/chevrolet-onix-2022-1554070442"><img src="https://img.olx.com.br/thumbs700x500/29/294623821877602.webp">R$ 55.000</div>`;
  const [ad] = parseOlxCards(html);
  assert.equal(ad.price, 55000);
  assert.equal(ad.photos?.[0], "https://img.olx.com.br/thumbs700x500/29/294623821877602.webp");
});

test("OLX: detalhe traz descrição, galeria e vendedor", () => {
  const detail = parseOlxDetail(olxDetailHtml);
  assert.equal(detail?.seller, "M2 Autos");
  assert.match(detail?.description ?? "", /76\.000 km/);
  assert.equal(detail?.photos?.length, 1);
});

test("OLX: descrição integral, 18 fotos, specs e seções do anúncio", () => {
  const detail = parseOlxDetail(olxFullDetailHtml);
  assert.equal(detail?.photos?.length, 18);
  assert.equal(detail?.photoCount, 18);
  assert.ok((detail?.description?.length ?? 0) > 4000);
  assert.match(detail?.description ?? "", /FIM DA DESCRIÇÃO/);
  assert.equal(detail?.year, 2021);
  assert.equal(detail?.city, "Recife");
  assert.equal(detail?.color, "Preto");
  assert.equal(detail?.gearbox, "Manual");
  assert.equal(detail?.power, "1.0");
  assert.equal(detail?.steering, "Elétrica");
  assert.equal(detail?.doors, "4 portas");
  assert.equal(detail?.plateEnd, "4");
  assert.equal(detail?.gnv, "Sim");
  assert.equal(detail?.features?.length, 11);
  assert.equal(detail?.sellerHighlights?.length, 4);
  assert.deepEqual(detail?.additionalInfo, ["Com manual"]);
});

test("Mobiauto: detalhe traz itens de série e especificações", () => {
  const detail = parseMobiautoDetail(mobiautoDetailHtml);
  assert.equal(detail?.year, 2019);
  assert.equal(detail?.color, "Prata");
  assert.equal(detail?.features?.[0], "Ar condicionado");
  assert.equal(detail?.photos?.length, 1);
});

test("Napista: detalhe traz descrição, galeria ordenada e equipamentos", () => {
  const detail = parseNapistaDetail(napistaDetailHtml);
  assert.equal(detail?.year, 2020);
  assert.equal(detail?.seller, "Jackstar Veículos");
  assert.equal(detail?.city, "Curitiba");
  assert.equal(detail?.photoCount, 2);
  assert.equal(detail?.photos?.length, 2);
  assert.match(detail?.photos?.[0] ?? "", /\/1\.jpg$/);
  assert.match(detail?.description ?? "", /97\.000 km/);
  assert.deepEqual(detail?.features, ["Ar condicionado", "Air bag"]);
});

test("UsadosBR: busca traz anúncio de PE com preço, km e link do detalhe", () => {
  const [ad] = parseUsadosbrNext(usadosbrHtml);
  assert.equal(ad.price, 67990);
  assert.equal(ad.mileageKm, 48278);
  assert.equal(ad.year, 2021);
  assert.equal(ad.source, "usadosbr.com");
  assert.equal(ad.state, "PE");
  assert.equal(ad.city, "Recife");
  assert.equal(ad.gearbox, "Manual");
  assert.match(
    ad.url,
    /\/carros-e-utilitarios\/chevrolet\/onix\/1-0-lt\/2021-azul-recife-pernambuco-164$/,
  );
  assert.equal(ad.photos?.[0], "https://images.usadosbr.com/media/gallery/2021/onix.webp");
});

test("UsadosBR: detalhe traz descrição integral, galeria e opcionais", () => {
  const detail = parseUsadosbrDetail(usadosbrDetailHtml);
  assert.equal(detail?.year, 2021);
  assert.equal(detail?.seller, "Loja Recife");
  assert.equal(detail?.state, "PE");
  assert.match(detail?.description ?? "", /IPVA pago/);
  assert.equal(detail?.photos?.length, 2);
  assert.equal(detail?.photoCount, 2);
  assert.deepEqual(detail?.features, ["Ar condicionado", "Air bag"]);
});

test("lote dead aceita 404/410 e outra região", () => {
  const parsed = ingestSchema.parse({
    analysisId: 1,
    pages: [
      {
        type: "dead",
        source: "napista.com.br",
        url: "https://napista.com.br/anuncios/63d9af4b-cb3a-437c-8fa6-e5095841d924",
        content: "",
        status: 410,
        reason: "fora do ar",
      },
      {
        type: "dead",
        source: "napista.com.br",
        url: "https://napista.com.br/anuncios/a79ef1fb-143e-4ea1-8a94-a86b8dcc4fdb",
        content: "",
        reason: "outra região",
      },
    ],
  });
  assert.equal(parsed.pages.length, 2);
  assert.equal(parsed.pages[0].status, 410);
  assert.equal(parsed.pages[1].reason, "outra região");
});

test("páginas são roteadas para o parser da fonte", () => {
  const result = parseCollectedPages([
    { source: "webmotors.com.br", url: "https://www.webmotors.com.br/", content: webmotors },
    { source: "mobiauto.com.br", url: "https://www.mobiauto.com.br/", content: mobiautoHtml },
    {
      source: "usadosbr.com",
      url: "https://www.usadosbr.com/carros/pe/chevrolet/onix",
      content: usadosbrHtml,
    },
  ]);
  assert.deepEqual(result.sources, ["webmotors.com.br", "mobiauto.com.br", "usadosbr.com"]);
  assert.deepEqual(result.ads.map((ad) => ad.source), [
    "webmotors.com.br",
    "mobiauto.com.br",
    "usadosbr.com",
  ]);
});

test("detalhes são roteados sem virar novas ofertas", () => {
  const pages = [
    {
      type: "detail" as const,
      source: "olx.com.br" as const,
      url: "https://pe.olx.com.br/grande-recife/chevrolet-onix-2022-1554070442",
      content: olxDetailHtml,
    },
    {
      type: "detail" as const,
      source: "mobiauto.com.br" as const,
      url: "https://www.mobiauto.com.br/comprar/carros/brasil/chevrolet/onix/2019/1-0-lt-spe-4/detalhes/33779083",
      content: mobiautoDetailHtml,
    },
    {
      type: "detail" as const,
      source: "napista.com.br" as const,
      url: "https://napista.com.br/anuncios/d5446f8e-3138-44d9-953e-a5a9169db291",
      content: napistaDetailHtml,
    },
    {
      type: "detail" as const,
      source: "usadosbr.com" as const,
      url: "https://www.usadosbr.com/carros-e-utilitarios/chevrolet/onix/1-0-lt/2021-azul-recife-pernambuco-164",
      content: usadosbrDetailHtml,
    },
  ];
  assert.equal(parseCollectedPages(pages).ads.length, 0);
  const details = parseDetailPages(pages);
  assert.equal(details.length, 4);
  assert.equal(details[0].detail.seller, "M2 Autos");
  assert.equal(details[1].detail.year, 2019);
  assert.equal(details[2].detail.photoCount, 2);
  assert.equal(details[3].detail.photoCount, 2);
});
