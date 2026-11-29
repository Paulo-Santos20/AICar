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
  parseWebmotorsSearchIds,
  parseServishoppingNext,
  parseServishoppingDetail,
  parseLugarCards,
  parseLugarDetail,
  parseAutoparviNext,
  parseAutoparviDetail,
  parseCarroslojaNext,
  parseCarroslojaDetail,
  parseLua4autoNext,
  parseLua4autoDetail,
  parseLocalizaCards,
  parseCarregadosCards,
} from "./collectParsers.ts";
import { isListingPage, parseOlxCards } from "./scrape.ts";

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

test("Webmotors: IDs da busca identificam quais anúncios ainda estão no ar", () => {
  assert.deepEqual(parseWebmotorsSearchIds(webmotors), [82506840]);
  assert.deepEqual(parseWebmotorsSearchIds("Markdown Content: { quebrado"), []);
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

/* ---------------------- lojas de estoque em PE ---------------------- */

const servishoppingJson = JSON.stringify({
  total: 44,
  total_paginas: 3,
  data: [
    {
      id: 1073762,
      marca_nome: "Renault",
      marca_apelido: "Renault",
      marca_slug: "renault",
      modelopai_nome: "DUSTER",
      modelo_nome: "DUSTER Intense Plus 1.6 16V Flex Aut.",
      modelo_slug: "duster-intense-plus-1-6-16v-flex-aut",
      anofabricacao: "2024",
      anomodelo: "2025",
      km: 47895,
      valorvenda: "106800.00",
      valorpromocao: null,
      zero_km: 0,
      cor_nome: "Prata",
      combustivel_nome: "Flex",
      cambio_nome: "Automático",
      revenda_nome: "Annauto",
      versao_descricao: "Intense Plus",
      descricao_anuncio: "Carro revisado, IPVA pago.",
      fotos: [{ url: "https://autoconf-production.s3.amazonaws.com/veiculos/fotos/1073762/a.jpg" }],
    },
  ],
});

const lugarHtml = `<html><a href="https://www.lugardecomprarcarro.com.br/veiculos/6100-jeep-commander-20-td380-turbo-diesel-limited-at9" class="carsearchcard__content flex">
<strong class="carsearchcard__name roboto-700 trucante"> JEEP • COMMANDER </strong>
<span class="carsearchcard__description roboto-400 truncate block mt-1"> 2023 / 2024 • 26.175 km • 2.0 TD380 TURBO DIESEL LIMITED AT9 • 2 </span>
<span class="carsearchcard__oldprice line-through text-gray-500">R$ 164.990</span>
<strong class="carsearchcard__currentprice roboto-600"> 159.990 </strong>
</a></html>`;

const lugarDetailHtml = `<html><div>Informações básicas Unidade Recife Loja Grupo R1 Lj16</div>
<div>Equipamento destacado</div><div>Alarme</div><div>Ar condicionado</div><div>Ver todos (23)</div>
<div>Ano 2023 / 2024</div><div>Versão 2.0 TD380 TURBO DIESEL LIMITED AT9</div>
<img src="https://www.lugardecomprarcarro.com.br/storage/94253/Fotos-(7).webp">
<img src="https://www.lugardecomprarcarro.com.br/storage/94254/Fotos-(8).webp"></html>`;

const autoparviHtml = `<html><script type="application/ld+json">${JSON.stringify([
  {
    "@type": "OfferCatalog",
    itemListElement: [
      {
        "@type": "ListItem",
        url: "https://www.autoparvi.com.br/comprar/toyota/yaris/1-5-16v-flex-xl-multidrive/4-portas/2023/26975383",
        name: "Toyota YARIS 1.5 16V FLEX XL MULTIDRIVE",
      },
    ],
  },
])}</script><a><span class="truncate">2023</span><span class="truncate">33.507 km</span><span class="truncate">Automático</span><span class="truncate">Flex</span><p>R$ 79.900</p></a>
<a href="/comprar/toyota/yaris/1-5-16v-flex-xl-multidrive/4-portas/2023/26975383">Ver</a></html>`;

const autoparviDetailHtml = `<html><img src="https://production.autoforce.com/uploads/picture/image/289236932/comprar-yaris-1.jpg">
<img src="https://production.autoforce.com/uploads/picture/image/289236948/comprar-yaris-2.jpg">
<div>Ano 2022/2023</div><div>Cor Cinza</div><div>Portas 4 portas</div>
<h2>Descrição do anunciante</h2><p>Veículos revisados por especialistas.</p><h2>Quem está vendendo</h2>
<div>Itens e opcionais do Toyota Yaris</div><div>Ar condicionado</div><div>Vidros elétricos</div><div>Compare os preços</div></html>`;

const carroslojaHtml = `<html><a href="/veiculo/caoa-chery-tiggo-7-2025-15-tci-turbo-flex-sport-cvt-2971" class="home_destaque_chamada ativa">
<div class="home_destaque_chamada_foto" style="background-image:url(/controlli/uploads/veiculos/SOG3D67/20261125160007510.jpg);"></div>
<div class="home_destaque_chamada_conteudo"><div class="home_destaque_chamada_conteudo_ano">2024/2025</div>
<div class="home_destaque_chamada_conteudo_km">24799Km</div>
<div class="home_destaque_chamada_conteudo_marca">CAOA CHERY</div>
<div class="home_destaque_chamada_conteudo_modelo">TIGGO 7</div>
<div class="home_destaque_chamada_conteudo_versao">1.5 TCI TURBO FLEX SPORT CVT</div>
<div class="home_destaque_chamada_preco"><span>R$ </span>125.000<span>,00</span></div></div></a></html>`;

const luaHtml = `<html><div class="card-carro"><div class="caixa-foto">
<span href="/estoque/prisma-prisma-10mt-joye-2016-2017-157" class="botao-default">Ver Oferta</span>
<img src="/lua4auto/lua4auto/application/libs/generate_thumb.php?img=/lua4auto/public/uploads/seminovos/veiculo_157_6b0c1415acf86.jpg&w=360&h=240"></div>
<div class="caixa-de-valor"><span class="nome-do-carro"><strong><a href="/estoque/prisma-prisma-10mt-joye-2016-2017-157" class="stretched-link"> CHEVROLET PRISMA </a></strong></span>
<span class="versao">PRISMA 10MT JOYE</span><div class="valor-do-carro"><span class="cifrao">R$</span><span class="valor">44.900,00</span></div></div>
<ul class="caixa-specs"><li><span class="car-icon ano"></span><span class="car-icon"> 2016/2017 </li></span>
<li><span class="car-icon quilometragem"></span><span class="car-icon "> 160832 km </span></li>
<li><span class="car-icon combustivel"></span><span class="car-icon "> GNV </span></li></ul></div></html>`;

const luaDetailHtml = `<html><div>CHEVROLET ONIX R$ 83.000,00 Final Placa 7 Quilometragem 41.765 Ano 2024/2025 Câmbio Automático Portas 4 Combustível Flex</div>
<div>Caracteristicas: Opcionais: Air Bag Ar condicionado Detalhes: Veículo revisado, IPVA pago. Recife/PE</div>
<img src="/lua4auto/public/uploads/seminovos/veiculo_1220_6af46a6a283a1.jpg">
<img src="/lua4auto/public/uploads/seminovos/veiculo_1220_6af46a6a283a2.jpg"></html>`;

test("ServiceShopping: API de estoque vira oferta com preço, ficha e galeria", () => {
  const [ad] = parseServishoppingNext(servishoppingJson);
  assert.equal(ad.price, 106800);
  assert.equal(ad.year, 2025);
  assert.equal(ad.mileageKm, 47895);
  assert.equal(ad.state, "PE");
  assert.equal(ad.seller, "Annauto");
  assert.equal(ad.source, "servishopping.com.br");
  assert.match(ad.url, /\/carros\/renault\/duster-intense-plus-1-6-16v-flex-aut\/2025\/1073762\/$/);
  assert.equal(ad.photos?.length, 1);
});

test("ServiceShopping: detalhe lê descrição e galeria da API de estoque", () => {
  const detail = parseServishoppingDetail(
    servishoppingJson,
    "https://www.servishopping.com.br/carros/renault/duster/2025/1073762/",
  );
  assert.equal(detail?.description, "Carro revisado, IPVA pago.");
  assert.equal(detail?.photos?.length, 1);
  assert.equal(detail?.version, "Intense Plus");
});

test("Shopping do Automóvel: card SSR traz promoção, km e versão", () => {
  const [ad] = parseLugarCards(lugarHtml);
  assert.equal(ad.price, 159990);
  assert.equal(ad.year, 2024);
  assert.equal(ad.mileageKm, 26175);
  assert.equal(ad.promotion, true);
  assert.match(ad.title, /JEEP COMMANDER 2\.0 TD380/);
  assert.equal(ad.source, "lugardecomprarcarro.com.br");
});

test("Shopping do Automóvel: detalhe traz galeria e equipamentos", () => {
  const detail = parseLugarDetail(lugarDetailHtml);
  assert.equal(detail?.photoCount, 2);
  assert.equal(detail?.city, "Recife");
  assert.equal(detail?.year, 2024);
  assert.ok(detail?.features?.includes("Alarme"));
});

test("Auto Parvi: JSON-LD + preço do card viram oferta", () => {
  const [ad] = parseAutoparviNext(autoparviHtml);
  assert.equal(ad.price, 79900);
  assert.equal(ad.year, 2023);
  assert.equal(ad.mileageKm, 33507);
  assert.equal(ad.fuel, "Flex");
  assert.equal(ad.gearbox, "Automático");
  assert.match(ad.title, /Toyota YARIS/);
  assert.equal(ad.source, "autoparvi.com.br");
});

test("Auto Parvi: detalhe traz fotos, descrição e ano", () => {
  const detail = parseAutoparviDetail(autoparviDetailHtml);
  assert.equal(detail?.photoCount, 2);
  assert.equal(detail?.year, 2023);
  assert.equal(detail?.color, "Cinza");
  assert.match(detail?.description ?? "", /revisados por especialistas/);
});

test("Carro's: card e detalhe trazem marca, modelo e galeria", () => {
  const [ad] = parseCarroslojaNext(carroslojaHtml);
  assert.equal(ad.price, 125000);
  assert.equal(ad.year, 2025);
  assert.equal(ad.mileageKm, 24799);
  assert.match(ad.title, /CAOA CHERY TIGGO 7/);
  assert.equal(ad.photos?.[0], "https://www.carrosloja.com.br/controlli/uploads/veiculos/SOG3D67/20261125160007510.jpg");

  const detail = parseCarroslojaDetail(`<html><div class="background" style="background-image:url(/controlli/uploads/veiculos/A/1.jpg);"></div><div>2024/2025</div></html>`);
  assert.equal(detail?.photoCount, 1);
  assert.equal(detail?.year, 2025);
});

test("Lua4auto: um parser cobre as 4 lojas com template de card", () => {
  for (const source of ["seucarrope.com", "fdveiculos.com.br", "pbautomoveis.com.br", "pernambucoautos.com.br"]) {
    const [ad] = parseLua4autoNext(luaHtml, source);
    assert.equal(ad.price, 44900, source);
    assert.equal(ad.year, 2017, source);
    assert.equal(ad.mileageKm, 160832, source);
    assert.equal(ad.fuel, "GNV", source);
    assert.equal(ad.source, source);
    assert.match(ad.url, /\/estoque\/prisma-prisma-10mt-joye-2016-2017-157$/, source);
    assert.match(ad.photos?.[0] ?? "", /veiculo_157_6b0c1415acf86\.jpg$/, source);
  }
});

test("Lua4auto: detalhe traz todas as fotos, descrição e ficha", () => {
  const detail = parseLua4autoDetail(luaDetailHtml, "fdveiculos.com.br");
  assert.equal(detail?.photoCount, 2);
  assert.match(detail?.description ?? "", /IPVA pago/);
  assert.equal(detail?.year, 2025);
  assert.equal(detail?.gearbox, "Automático");
  assert.equal(detail?.doors, "4");
  assert.equal(detail?.state, "PE");
  assert.match(detail?.photos?.[0] ?? "", /^https:\/\/fdveiculos\.com\.br\/lua4auto/);
});

test("novas fontes são roteadas e não confundem listagem com anúncio", () => {
  const result = parseCollectedPages([
    { source: "servishopping.com.br", url: "https://www.servishopping.com.br/api/stock?pagina=1", content: servishoppingJson },
    { source: "autoparvi.com.br", url: "https://www.autoparvi.com.br/seminovos?uf=PE", content: autoparviHtml },
    { source: "pernambucoautos.com.br", url: "https://www.pernambucoautos.com.br/estoque/", content: luaHtml },
  ]);
  assert.deepEqual(result.ads.map((ad) => ad.source), [
    "servishopping.com.br",
    "autoparvi.com.br",
    "pernambucoautos.com.br",
  ]);

  assert.equal(isListingPage("https://www.servishopping.com.br/api/stock?pagina=1"), true);
  assert.equal(isListingPage("https://www.servishopping.com.br/carros/renault/duster/2025/1073762/"), false);
  assert.equal(isListingPage("https://www.autoparvi.com.br/seminovos?uf=PE"), true);
  assert.equal(isListingPage("https://www.autoparvi.com.br/comprar/toyota/yaris/4-portas/2023/26975383"), false);
  assert.equal(isListingPage("https://www.lugardecomprarcarro.com.br/busca?categoria=carro"), true);
  assert.equal(isListingPage("https://www.lugardecomprarcarro.com.br/veiculos/6100-jeep-commander"), false);
  assert.equal(isListingPage("https://www.carrosloja.com.br/estoque"), true);
  assert.equal(isListingPage("https://www.carrosloja.com.br/veiculo/fiat-strada-5918"), false);
  assert.equal(isListingPage("https://seucarrope.com/estoque/?page=2"), true);
  assert.equal(isListingPage("https://seucarrope.com/estoque/prisma-2016-2017-157"), false);
  assert.equal(isListingPage("https://www.pbautomoveis.com.br/estoque/dolphin-2026-2027-1601"), false);
});

const localizaHtml = `<script type="application/ld+json">${JSON.stringify({
  "@graph": [
    {
      "@type": "ItemList",
      itemListElement: [
        {
          "@type": "ListItem",
          item: {
            "@type": ["Product", "Car"],
            name: "Volkswagen Polo Comfortline 1.0 12v Tsi Flex Automatico 2025",
            description: "Volkswagen Polo Comfortline 1.0 12v Tsi Flex Automatico 2025, Cor Cinza Platinum com 35080 km, Gasolina/etanol, Automatico",
            image: "https://cdn-site-seminovos.localiza.com/1-thumb.webp",
            offers: { price: 97290, areaServed: { name: "Recife" }, url: "https://seminovos.localiza.com/detalhes-carro/volkswagen-polo-comfortline-491884" },
          },
        },
      ],
    },
  ],
})}</script>`;

const localizaDetailHtml = `<script id="__NEXT_DATA__">${JSON.stringify({
  props: {
    pageProps: {
      product: {
        modelYear: 2025,
        factoryYear: 2024,
        photos: [{ url: "https://cdn-site-seminovos.localiza.com/1.jpg" }, { url: "https://cdn-site-seminovos.localiza.com/2.jpg" }],
        model: { description: "Polo", doorsDescription: "4 portas" },
        color: { description: "Cinza Platinum" },
        vehicleTransmitionType: { description: "Automático" },
        vehicleFuelType: { description: "Flex" },
        store: { name: "Imbiribeira", city: { description: "RECIFE", state: { acronym: "PE" } } },
        optionals: [{ description: "Ar-Condicionado" }],
      },
    },
  },
})}</script>`;

const carregadosHtml = `<script type="application/ld+json">${JSON.stringify({
  "@type": "ItemList",
  itemListElement: [
    {
      "@type": "ListItem",
      url: "https://carregados.com.br/carros/byd-dolphin-gs-2027-branco-0km-28902",
      item: {
        "@type": "Vehicle",
        name: "BYD Dolphin Gs",
        brand: "byd",
        model: "dolphin",
        vehicleModelDate: 2027,
        offers: { price: 124990, url: "https://carregados.com.br/carros/byd-dolphin-gs-2027-branco-0km-28902" },
        image: "https://imgproxy.carregados.com.br/1.webp",
      },
    },
  ],
})}</script>`;

const carregadosDetailHtml = `<script type="application/ld+json">${JSON.stringify({
  "@type": ["Product", "Car"],
  name: "BYD Dolphin Gs 2027 à venda em Recife, Pernambuco (PE) — 0 km",
  description: "BYD Dolphin Gs 2027 à venda em Recife, Pernambuco (PE). 0 km, Branco.",
  model: "Dolphin",
  color: "Branco",
  vehicleModelDate: "2027",
  image: ["https://imgproxy.carregados.com.br/1.webp", "https://imgproxy.carregados.com.br/2.webp"],
  offers: { price: 124990, url: "https://carregados.com.br/carros/byd-dolphin-gs-2027-branco-0km-28902" },
})}</script>`;

test("Localiza: JSON-LD da busca e __NEXT_DATA__ do detalhe viram oferta completa", () => {
  const [ad] = parseLocalizaCards(localizaHtml);
  assert.equal(ad.source, "seminovos.localiza.com");
  assert.equal(ad.price, 97290);
  assert.equal(ad.year, 2025);
  assert.equal(ad.mileageKm, 35080);
  assert.equal(ad.city, "Recife");
  assert.equal(ad.state, "PE");
  assert.match(ad.title, /Polo Comfortline/);
  assert.equal(ad.title.match(/2025/g)?.length, 1);

  const detail = parseDetailPages([
    { source: "seminovos.localiza.com", url: ad.url, content: localizaDetailHtml, type: "detail" },
  ])[0]?.detail;
  assert.equal(detail?.photoCount, 2);
  assert.equal(detail?.year, 2025);
  assert.equal(detail?.gearbox, "Automático");
  assert.equal(detail?.state, "PE");
  assert.match(detail?.features?.join() ?? "", /Ar-Condicionado/);
});

test("Carregados: JSON-LD da busca e do detalhe viram oferta de PE", () => {
  const [ad] = parseCarregadosCards(carregadosHtml);
  assert.equal(ad.source, "carregados.com.br");
  assert.equal(ad.price, 124990);
  assert.equal(ad.year, 2027);
  assert.equal(ad.url, "https://carregados.com.br/carros/byd-dolphin-gs-2027-branco-0km-28902");
  assert.match(ad.title, /BYD dolphin/i);

  const detail = parseDetailPages([
    { source: "carregados.com.br", url: ad.url, content: carregadosDetailHtml, type: "detail" },
  ])[0]?.detail;
  assert.equal(detail?.photoCount, 2);
  assert.equal(detail?.city, "Recife");
  assert.equal(detail?.state, "PE");
  assert.equal(detail?.year, 2027);
  assert.match(detail?.description ?? "", /0 km/);
});

test("Localiza e Carregados: listagens não viram anúncio", () => {
  assert.equal(isListingPage("https://seminovos.localiza.com/carros/pe-recife?page=2"), true);
  assert.equal(isListingPage("https://seminovos.localiza.com/detalhes-carro/volkswagen-polo-comfortline-491884"), false);
  assert.equal(isListingPage("https://carregados.com.br/carros?estado=pernambuco+%28pe%29"), true);
  assert.equal(isListingPage("https://carregados.com.br/carros/byd-dolphin-gs-2027-branco-0km-28902"), false);
});
