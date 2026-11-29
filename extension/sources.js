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
  return {
    olx: `https://www.olx.com.br/autos-e-pecas/carros-vans-e-utilitarios/estado-pe?q=${encodeURIComponent(`${car.brand} ${family} ${car.year}`)}`,
    webmotors: `https://www.webmotors.com.br/carros/brasil/${slug(car.brand)}/${slug(family)}?anoDe=${car.year}&anoAte=${car.year}`,
    mobiauto: `https://www.mobiauto.com.br/comprar/carros/brasil/${slug(car.brand)}/${slug(family)}`,
    napista: `https://napista.com.br/busca/${slug(car.brand)}/${slug(family)}/${car.year}`,
  };
}

function sourceOf(url) {
  const host = new URL(url).hostname.replace(/^www\./, "");
  if (host.endsWith("olx.com.br")) return "olx.com.br";
  if (host.endsWith("webmotors.com.br")) return "webmotors.com.br";
  if (host.endsWith("mobiauto.com.br")) return "mobiauto.com.br";
  return "napista.com.br";
}
