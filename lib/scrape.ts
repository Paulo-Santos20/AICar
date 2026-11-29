/**
 * Coletores diretos de anúncios (sem crédito de busca).
 * OLX e Napista entregam os anúncios no HTML da busca; Webmotors bloqueia bot
 * (PerimeterX) e por isso só entra pelo Tavily.
 */
import {
  canonicalUrl,
  carFamily,
  isAuction,
  isPromotion,
  offerMatchesCar,
  isPernambuco,
  plausiblePrice,
  priceCondition,
  stateFromUrl,
  type CarCondition,
} from "./pure.ts";

export type OfferExtras = {
  version?: string;
  city?: string;
  state?: string;
  color?: string;
  fuel?: string;
  gearbox?: string;
  seller?: string;
  features?: string[];
};

export type ScrapedAd = OfferExtras & {
  title: string;
  price: number;
  url: string;
  source: string;
  mileageKm: number | null;
  condition: CarCondition;
  auction: boolean;
  promotion: boolean;
  year: number | null;
  photos?: string[];
  description?: string;
};

/**
 * OLX bloqueia (403) user-agent de navegador forjado e libera o fetch padrão;
 * a Napista responde igual nos dois casos. Sem headers customizados.
 */
async function getHtml(url: string) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${new URL(url).hostname}`);
  return res.text();
}

function adYear(title: string) {
  return Number(title.match(/\b(19|20)\d{2}\b/)?.[0]) || null;
}

/** Cards SSR da busca da OLX: título, link, preço e km num só bloco. */
export function parseOlxCards(html: string): ScrapedAd[] {
  const out: ScrapedAd[] = [];
  for (const chunk of html.split('data-testid="adcard-link"').slice(1)) {
    const title = chunk.match(/\stitle="([^"]+)"/)?.[1]?.trim();
    const href = chunk.match(/\shref="([^"]+)"/)?.[1]?.trim();
    const priceText = chunk.match(/R\$\s*([\d.]+)/)?.[1];
    if (!title || !href || !priceText) continue;
    const price = Number(priceText.replace(/\./g, ""));
    if (!Number.isFinite(price) || price <= 0) continue;
    const kmText = chunk.match(/aria-label="([\d.]+)\s*quil[oô]metros rodados"/i)?.[1];
    const km = kmText ? Number(kmText.replace(/\./g, "")) : null;
    const mileageKm = km != null && Number.isFinite(km) ? km : null;
    const text = `${title}${mileageKm != null ? ` ${mileageKm} km` : ""}`;
    const photo = chunk
      .slice(0, 30000)
      .match(/https:\/\/img\.olx\.com\.br\/[^"\s]+\.(?:webp|jpg|jpeg)/)?.[0];
    out.push({
      title: title.slice(0, 180),
      price,
      url: href,
      source: "olx.com.br",
      mileageKm,
      condition: priceCondition(text, "usado", mileageKm),
      auction: isAuction(title),
      // "Reduziu o preço" aparece no card, fora do título.
      promotion: isPromotion(chunk.slice(0, 2500)),
      year: adYear(title),
      photos: photo ? [photo] : undefined,
    });
  }
  return out;
}

function parseKm(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  if (typeof value === "string") {
    const m = value.match(/(\d[\d.]*)\s*k/i);
    if (!m) return null;
    const n = Number(m[1].replace(/\./g, ""));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  if (value && typeof value === "object") {
    return parseKm((value as { value?: unknown }).value);
  }
  return null;
}

type NapistaItem = {
  "@id"?: string;
  name?: string;
  image?: string | string[];
  modelDate?: string;
  mileageFromOdometer?: unknown;
  itemCondition?: string;
  offers?: { priceSpecification?: { price?: string | number } }[];
};

/** A busca da Napista esconde cidade/UF no __NEXT_DATA__, fora do JSON-LD. */
function napistaLocations(html: string) {
  const map = new Map<string, { city?: string; state?: string }>();
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return map;
  try {
    const data = JSON.parse(match[1]);
    const offers = data?.props?.pageProps?.searchResult?.offers;
    for (const offer of Array.isArray(offers) ? offers : []) {
      if (!offer?.id) continue;
      map.set(String(offer.id), {
        city: text(offer.location?.city),
        state: text(offer.location?.state ?? offer.location?.uf),
      });
    }
  } catch {
    // HTML sem dados hidratados: segue só com o JSON-LD.
  }
  return map;
}

function text(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

/** JSON-LD `SearchResultsPage` da Napista: lista completa, com ano e km. */
export function parseNapistaItems(html: string): ScrapedAd[] {
  const out: ScrapedAd[] = [];
  const locations = napistaLocations(html);
  for (const match of html.matchAll(
    /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    let data: unknown;
    try {
      data = JSON.parse(match[1]);
    } catch {
      continue;
    }
    const blocks = (Array.isArray(data) ? data.flat() : [data]) as {
      "@type"?: string;
      mainEntity?: { itemListElement?: NapistaItem[] };
    }[];
    for (const block of blocks) {
      if (block?.["@type"] !== "SearchResultsPage") continue;
      for (const item of block.mainEntity?.itemListElement ?? []) {
        const url = item["@id"];
        const title = item.name?.trim();
        const price = Number(
          String(item.offers?.[0]?.priceSpecification?.price ?? "").replace(/[^\d]/g, ""),
        );
        if (!url || !title || !Number.isFinite(price) || price <= 0) continue;
        const year = Number(String(item.modelDate ?? "").slice(0, 4)) || null;
        const location = locations.get(url.split("/").pop() ?? "");
        out.push({
          city: location?.city || undefined,
          state: location?.state || undefined,
          title: title.slice(0, 180),
          price,
          url,
          source: "napista.com.br",
          mileageKm: parseKm(item.mileageFromOdometer),
          condition: /newcondition/i.test(String(item.itemCondition)) ? "novo" : "usado",
          auction: isAuction(title),
          promotion: isPromotion(title),
          year,
          photos: Array.isArray(item.image)
            ? item.image.filter((p) => p.startsWith("http"))
            : item.image?.startsWith("http")
              ? [item.image]
              : undefined,
        });
      }
    }
  }
  return out;
}

/** Página de busca/listagem não é anúncio: não pode virar "preço de mercado". */
export function isListingPage(value: string | null): boolean {
  const url = canonicalUrl(value);
  if (!url) return false;
  const u = new URL(url);
  const host = u.hostname.replace(/^www\./, "");
  const path = u.pathname;
  if (host.endsWith("olx.com.br")) return !/-\d{6,}$/.test(path);
  if (host === "napista.com.br") return path.startsWith("/busca/");
  if (host.endsWith("webmotors.com.br")) return !path.includes("/comprar/");
  if (host.endsWith("mercadolivre.com.br")) {
    return host.startsWith("lista.") || !/MLB-?\d{6,}/i.test(path);
  }
  if (host.endsWith("chavesnamao.com.br")) return !/^\/carro\/[^/]+\/.*\/id-\d+\/?$/.test(path);
  if (host.endsWith("comprecar.com.br")) return !/^\/carros-usados\/[^/]+\/[^/]+-\d+\/?$/.test(path);
  if (host.endsWith("trovit.com.br")) return true;
  if (host.endsWith("pegarex.com.br") || host.endsWith("tabelafipebrasil.com") || host.endsWith("tabelacarros.com")) return true;
  if (host.endsWith("mobiauto.com.br")) return path.includes("/catalogo/");
  if (host.endsWith("usadosbr.com")) return !path.startsWith("/carros-e-utilitarios/");
  if (host.endsWith("servishopping.com.br")) return !/\/carros\/[^/]+\/[^/]+\/\d{4}\/\d+\/?$/.test(path);
  if (host.endsWith("lugardecomprarcarro.com.br")) return !/^\/veiculos\/\d+-/.test(path);
  if (host.endsWith("autoparvi.com.br")) return !path.startsWith("/comprar/");
  if (host.endsWith("carrosloja.com.br")) return !path.startsWith("/veiculo/");
  if (host.endsWith("seminovos.localiza.com")) return !/^\/detalhes-carro\/[^/]+\/?$/.test(path);
  if (host.endsWith("carregados.com.br")) return !/^\/carros\/[^/]+-\d+\/?$/.test(path);
  if (
    host.endsWith("seucarrope.com") ||
    host.endsWith("fdveiculos.com.br") ||
    host.endsWith("pbautomoveis.com.br") ||
    host.endsWith("pernambucoautos.com.br")
  ) {
    return !/^\/estoque\/.+-\d+$/.test(path);
  }
  return false;
}

/** Título do anúncio é o dado confiável: mesma família, ano ±1, motor e câmbio. */
export function cleanAds(
  ads: ScrapedAd[],
  car: { brand: string; model: string; year: number },
  fipe: number | null,
) {
  const seen = new Set<string>();
  const out: ScrapedAd[] = [];
  for (const ad of ads) {
    const url = canonicalUrl(ad.url);
    if (!url || seen.has(url)) continue;
    if (!plausiblePrice(ad.price, fipe)) continue;
    const urlState = stateFromUrl(url);
    if (ad.state && !isPernambuco(ad.state)) continue;
    if (urlState && !isPernambuco(urlState)) continue;
    if (ad.year != null && Math.abs(ad.year - car.year) > 1) continue;
    if (!offerMatchesCar({ model: car.model, year: car.year }, ad.title, ad.title)) continue;
    seen.add(url);
    out.push({ ...ad, url });
  }
  return out;
}

function slug(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function olxListings(car: { brand: string; model: string; year: number }) {
  const query = encodeURIComponent(`${car.brand} ${carFamily(null, car.model)}`);
  const html = await getHtml(
    `https://www.olx.com.br/autos-e-pecas/carros-vans-e-utilitarios/estado-pe?q=${query}`,
  );
  return parseOlxCards(html);
}

/**
 * A Napista filtra ano na URL (/busca/marca/modelo/ano) e devolve 48 anúncios
 * daquele ano — sem isso, a busca geral traz só carros recentes e a versão
 * pedida some. Busca o ano e os dois vizinhos (faixa ±1 da FIPE).
 */
export async function napistaListings(car: { brand: string; model: string; year: number }) {
  const family = slug(carFamily(null, car.model));
  const base = `https://napista.com.br/busca/${slug(car.brand)}/${family}`;
  const pages = await Promise.allSettled(
    [car.year - 1, car.year, car.year + 1].map((year) => getHtml(`${base}/${year}`)),
  );
  const ads = pages.flatMap((page) =>
    page.status === "fulfilled" ? parseNapistaItems(page.value) : [],
  );
  if (ads.length || !family.includes("-")) return ads;
  // "onix-plus" não existe na Napista, mas "onix" sim.
  return parseNapistaItems(await getHtml(`https://napista.com.br/busca/${slug(car.brand)}/${family.split("-")[0]}`));
}
