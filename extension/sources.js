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
  const brand = slug(car.brand);
  const model = slug(family);
  const query = encodeURIComponent(`${car.brand} ${family} ${year}`);
  return {
    // OLX pagina com `o`; Mobiauto com `page`; Napista não pagina, mas o ano muda o resultado.
    olx: [1, 2].map((o) => `https://www.olx.com.br/autos-e-pecas/carros-vans-e-utilitarios/estado-pe?q=${query}&o=${o}`),
    webmotors: [
      `https://www.webmotors.com.br/carros/estado-pe/${brand}/${model}?anoDe=${year - 1}&anoAte=${year + 1}`,
    ],
    mobiauto: [1, 2].map((page) => `https://www.mobiauto.com.br/comprar/carros/pe/${brand}/${model}?page=${page}`),
    napista: [year - 1, year, year + 1].map(
      (y) => `https://napista.com.br/busca/${brand}/${model}/${y}`,
    ),
    usadosbr: [1, 2].map(
      (pagina) => `https://www.usadosbr.com/carros/pe/${brand}/${model}?pagina=${pagina}`,
    ),
  };
}

function sourceOf(url) {
  const host = new URL(url).hostname.replace(/^www\./, "");
  if (host.endsWith("olx.com.br")) return "olx.com.br";
  if (host.endsWith("webmotors.com.br")) return "webmotors.com.br";
  if (host.endsWith("mobiauto.com.br")) return "mobiauto.com.br";
  if (host.endsWith("usadosbr.com")) return "usadosbr.com";
  return "napista.com.br";
}
