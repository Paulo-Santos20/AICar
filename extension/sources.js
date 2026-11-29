/* eslint-disable @typescript-eslint/no-unused-vars -- globals are loaded via importScripts/executeScript */
/** URLs de busca e extração no DOM — o parse final acontece no servidor. */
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
  };
}

/** Executado dentro da aba da Mobiauto (os cards vêm por JavaScript). */
function mobiautoExtract() {
  const ads = [];
  for (const a of document.querySelectorAll('a[href*="/detalhes/"]')) {
    const text = (a.innerText || "").replace(/\s+/g, " ").trim();
    const priceText = text.match(/R\$\s*([\d.]+)/);
    const href = a.getAttribute("href");
    if (!priceText || !href) continue;
    const price = Number(priceText[1].replace(/\./g, "").replace(",", ""));
    if (!Number.isFinite(price) || price <= 0) continue;
    const km = text.match(/([\d.]+)\s*km/i);
    const year = text.match(/\b(?:19|20)\d{2}\b/);
    ads.push({
      title: text.slice(0, 180),
      price,
      url: new URL(href, location.href).href,
      mileageKm: km ? Number(km[1].replace(/\./g, "")) : null,
      year: year ? Number(year[0]) : null,
      promotion: /bom pre[cç]o|super pre[cç]o|promo/i.test(text),
    });
  }
  return ads;
}
