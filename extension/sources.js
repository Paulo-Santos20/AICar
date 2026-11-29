/* eslint-disable @typescript-eslint/no-unused-vars -- globais carregados por importScripts */
/** URLs de busca — o parse do HTML bruto acontece no servidor. */
const DEFAULT_BASE = "https://aicar-alpha.vercel.app";

function slug(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function searchUrls(car) {
  const family = car.family || car.model.split(" ")[0];
  const year = Number(car.year);
  // A FIPE traz "VW - VolksWagen" e "GM - Chevrolet"; os sites usam só a marca final.
  const brand = slug(String(car.brand).split(" - ").pop()?.trim() || car.brand);
  const model = slug(family);
  return {
    // OLX pagina com `o`; Mobiauto com `page`; Napista não pagina, mas o ano muda o resultado.
    // Sem o ano na query: a OLX devolve 17 cards na página 1 e zero na 2; o filtro de ano é feito no servidor.
    olx: [1, 2].map(
      (o) =>
        `https://www.olx.com.br/autos-e-pecas/carros-vans-e-utilitarios/estado-pe?q=${encodeURIComponent(`${car.brand} ${family}`)}&o=${o}`,
    ),
    webmotors: [
      `https://www.webmotors.com.br/carros/pe/${brand}/${model}?tipoveiculo=carros&estadocidade=Pernambuco&marca1=${brand}&modelo1=${model}&page=1`,
    ],
    mobiauto: [1, 2].map((page) => `https://www.mobiauto.com.br/comprar/carros/pe/${brand}/${model}?page=${page}`),
    napista: [year - 1, year, year + 1].map(
      (y) => `https://napista.com.br/busca/${brand}/${model}/${y}`,
    ),
    usadosbr: [1, 2].map(
      (pagina) => `https://www.usadosbr.com/carros/pe/${brand}/${model}?pagina=${pagina}`,
    ),
    // Lojas com estoque próprio em PE: não filtram por modelo na URL, o filtro é feito no servidor.
    servishopping: [1, 2].map(
      (pagina) => `https://www.servishopping.com.br/api/stock?pagina=${pagina}`,
    ),
    // Estoque da loja: os carros mais antigos (que batem com a FIPE) estão depois da página 2.
    lugardecomprarcarro: Array.from({ length: 12 }, (_, i) =>
      `https://www.lugardecomprarcarro.com.br/busca?categoria=carro&page=${i + 1}`,
    ),
    autoparvi: [1, 2].map(
      (page) => `https://www.autoparvi.com.br/seminovos?uf=PE&page=${page}`,
    ),
    carrosloja: ["https://www.carrosloja.com.br/estoque"],
    seucarrope: [1, 2].map(
      (page) => `https://seucarrope.com/estoque/?page=${page}`,
    ),
    fdveiculos: [1, 2].map(
      (page) => `https://www.fdveiculos.com.br/estoque/?page=${page}`,
    ),
    pbautomoveis: Array.from({ length: 4 }, (_, i) =>
      `https://www.pbautomoveis.com.br/estoque/?page=${i + 1}`,
    ),
    pernambucoautos: ["https://www.pernambucoautos.com.br/estoque/"],
    // Localiza pagina o estoque de Recife; Carregados traz todos os elétricos de PE numa página.
    "seminovos.localiza.com": [1, 2, 3].map(
      (page) => `https://seminovos.localiza.com/carros/pe-recife?page=${page}`,
    ),
    "carregados.com.br": ["https://carregados.com.br/carros?estado=pernambuco+%28pe%29"],
  };
}

function sourceOf(url) {
  const host = new URL(url).hostname.replace(/^www\./, "");
  if (host.endsWith("olx.com.br")) return "olx.com.br";
  if (host.endsWith("webmotors.com.br")) return "webmotors.com.br";
  if (host.endsWith("mobiauto.com.br")) return "mobiauto.com.br";
  if (host.endsWith("usadosbr.com")) return "usadosbr.com";
  if (host.endsWith("servishopping.com.br")) return "servishopping.com.br";
  if (host.endsWith("lugardecomprarcarro.com.br")) return "lugardecomprarcarro.com.br";
  if (host.endsWith("autoparvi.com.br")) return "autoparvi.com.br";
  if (host.endsWith("carrosloja.com.br")) return "carrosloja.com.br";
  if (host.endsWith("seucarrope.com")) return "seucarrope.com";
  if (host.endsWith("fdveiculos.com.br")) return "fdveiculos.com.br";
  if (host.endsWith("pbautomoveis.com.br")) return "pbautomoveis.com.br";
  if (host.endsWith("pernambucoautos.com.br")) return "pernambucoautos.com.br";
  if (host.endsWith("seminovos.localiza.com")) return "seminovos.localiza.com";
  if (host.endsWith("carregados.com.br")) return "carregados.com.br";
  return "napista.com.br";
}
