/** Parsers puros das páginas trazidas pela extensão (sem DB, testável no Node). */
import { z } from "zod";
import { isAuction, isPromotion, priceCondition } from "./pure.ts";
import { parseNapistaItems, parseOlxCards, type ScrapedAd } from "./scrape.ts";

export const ingestSchema = z.object({
  analysisId: z.number().int().positive(),
  pages: z
    .array(
      z.object({
        source: z.enum([
          "olx.com.br",
          "webmotors.com.br",
          "mobiauto.com.br",
          "napista.com.br",
          "usadosbr.com",
        ]),
        url: z.string().url().max(2000),
        content: z.string().max(8_000_000),
        // Busca troca ofertas; detalhe enriquece; dead apaga anúncio fora do ar/de outra região.
        type: z.enum(["search", "detail", "dead"]).optional(),
        status: z.number().int().optional(),
        reason: z.string().max(40).optional(),
      }),
    )
    .min(1)
    .max(12),
});

export type OfferDetail = {
  description?: string;
  photos?: string[];
  photoCount?: number;
  year?: number;
  version?: string;
  city?: string;
  state?: string;
  color?: string;
  fuel?: string;
  gearbox?: string;
  seller?: string;
  power?: string;
  steering?: string;
  doors?: string;
  plateEnd?: string;
  gnv?: string;
  features?: string[];
  sellerHighlights?: string[];
  additionalInfo?: string[];
};

type Obj = Record<string, unknown>;
const asObj = (value: unknown): Obj | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : null;

function slug(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function num(value: unknown): number | null {
  const raw = value && typeof value === "object" && "Value" in value ? (value as { Value: unknown }).Value : value;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "Value" in value) return String((value as { Value: unknown }).Value ?? "");
  return "";
}

function cleanText(value: unknown): string | undefined {
  const raw = text(value)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#(?:39|x27);/gi, "'")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return raw || undefined;
}

const MAX_PHOTOS = 40;

function httpUrls(values: unknown[]): string[] {
  return [
    ...new Set(
      values
        .map((v) => text(asObj(v)?.contentUrl ?? asObj(v)?.url ?? v))
        .filter((u) => u.startsWith("http")),
    ),
  ].slice(0, MAX_PHOTOS);
}

const WM_PHOTO_BASE = "https://image.webmotors.com.br/_fotos/anunciousados/gigante/";

/** Webmotors guarda o caminho da foto em `PhotoPath` ou `Media.Photos[]`. */
function wmPhotos(rec: Obj): string[] {
  const media = asObj(rec.Media) ?? {};
  const list = Array.isArray(media.Photos) ? media.Photos : [];
  const paths = [rec.PhotoPath, ...list.map((item) => asObj(item)?.PhotoPath ?? asObj(item)?.photoPath)];
  const urls = paths
    .filter((p): p is string => typeof p === "string" && p.length > 0)
    .map((p) => {
      if (p.startsWith("http")) return p;
      if (/sem.?foto|placeholder|indispon/i.test(p)) return "";
      return `${WM_PHOTO_BASE}${p.replace(/\\/g, "/").replace(/^\/+/, "")}`;
    })
    .filter(Boolean);
  return [...new Set(urls)].slice(0, MAX_PHOTOS);
}

function wmFields(rec: Obj): OfferDetail {
  const spec = asObj(rec.Specification) ?? {};
  const seller = asObj(rec.Seller) ?? {};
  const color = asObj(spec.Color);
  const photos = wmPhotos(rec);
  return {
    photos,
    photoCount: photos.length,
    version: text(spec.Version) || undefined,
    city: text(seller.City) || undefined,
    state: text(seller.State) || undefined,
    color: text(color?.Primary ?? color?.Value ?? color) || undefined,
    fuel: text(spec.Fuel) || undefined,
    gearbox: text(spec.Transmission) || undefined,
    seller: text(seller.FantasyName) || undefined,
  };
}

function jsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  for (const match of html.matchAll(
    /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const data: unknown = JSON.parse(match[1]);
      if (Array.isArray(data)) blocks.push(...data);
      else blocks.push(data);
    } catch {
      // HTML parcial não invalida os outros blocos.
    }
  }
  return blocks;
}

function nextData(html: string): Obj | null {
  const start = html.indexOf('id="__NEXT_DATA__"');
  if (start < 0) return null;
  const open = html.indexOf(">", start);
  const close = html.indexOf("</script>", open);
  if (open < 0 || close < 0) return null;
  try {
    return asObj(JSON.parse(html.slice(open + 1, close)));
  } catch {
    return null;
  }
}

const USADOSBR_PHOTO_BASE = "https://images.usadosbr.com";

function usadosbrPhotos(values: unknown): string[] {
  const photos = (Array.isArray(values) ? values : [])
    .map((item) => text(asObj(item)?.name ?? item))
    .filter(Boolean)
    .map((name) => (name.startsWith("http") ? name : `${USADOSBR_PHOTO_BASE}${name}`));
  return [...new Set(photos)].slice(0, MAX_PHOTOS);
}

function usadosbrHrefs(content: string) {
  const map = new Map<string, string>();
  for (const match of content.matchAll(/href="([^"]*\/carros-e-utilitarios\/[^"]+)"/g)) {
    const href = match[1].replace(/&amp;/g, "&");
    const key = href.split("/").filter(Boolean).pop();
    if (key) map.set(key, new URL(href, "https://www.usadosbr.com").toString());
  }
  return map;
}

/** __NEXT_DATA__ da busca da UsadosBR: typeof/ano/km e revenda com cidade/UF. */
export function parseUsadosbrNext(content: string): ScrapedAd[] {
  const queries = asObj(
    asObj(
      asObj(asObj(nextData(content)?.props)?.pageProps)?.dehydratedState,
    ),
  )?.queries;
  const query = (Array.isArray(queries) ? queries : [])
    .map((item) => asObj(item))
    .find((item) => Array.isArray(item?.queryKey) && item.queryKey[0] === "veiculos");
  const vehicles = asObj(asObj(asObj(query?.state)?.data)?.vehicles);
  const results = Array.isArray(vehicles?.data) ? (vehicles.data as Obj[]) : [];
  if (!results.length) return [];

  const hrefs = usadosbrHrefs(content);
  const out: ScrapedAd[] = [];
  for (const item of results) {
    const version = asObj(item.version) ?? {};
    const model = asObj(version.model) ?? {};
    const brand = text(asObj(model.brand)?.name);
    const modelName = text(model.name);
    const year = num(item.yearMod);
    const price = num(item.value);
    const adSlug = text(item.slug);
    if (!price || !modelName || !adSlug) continue;

    const title = `${[brand, modelName, text(version.name)].filter(Boolean).join(" ")} ${year ?? ""}`.trim();
    const km = num(item.km);
    const city = asObj(asObj(item.advertiser)?.city) ?? {};
    out.push({
      title: title.slice(0, 180),
      price: Math.round(price),
      url:
        hrefs.get(adSlug) ??
        [
          "https://www.usadosbr.com/carros-e-utilitarios",
          slug(brand),
          slug(modelName),
          slug(text(version.name)),
          adSlug,
        ].join("/"),
      source: "usadosbr.com",
      mileageKm: km ? Math.round(km) : null,
      condition: priceCondition(title, item.zero ? "novo" : "usado", km ? Math.round(km) : null),
      auction: isAuction(title),
      promotion: isPromotion(title),
      year: year ?? null,
      photos: usadosbrPhotos([item.image]),
      version: text(version.name) || undefined,
      city: text(city.name) || undefined,
      state: text(asObj(city.state)?.abbrev) || undefined,
      fuel: text(asObj(item.fuel)?.name) || undefined,
      gearbox: text(asObj(item.shifter)?.name) || undefined,
      seller: text(asObj(item.advertiser)?.name) || undefined,
    });
  }
  return out;
}

/** Resposta de /api/search/car capturada dentro da página do Webmotors. */
export function parseWebmotorsApi(content: string): ScrapedAd[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return [];
  }
  const results = (data as { SearchResults?: unknown[] })?.SearchResults;
  if (!Array.isArray(results)) return [];

  const out: ScrapedAd[] = [];
  for (const item of results) {
    const ad = asObj(item);
    if (!ad) continue;
    const spec = asObj(ad.Specification) ?? {};
    const uniqueId = num(ad.UniqueId);
    const price = num(asObj(ad.Prices)?.Price);
    const make = text(spec.Make);
    const model = text(spec.Model);
    const version = text(spec.Version);
    if (!uniqueId || !price || !model) continue;

    const yearFab = num(spec.YearFabrication) ?? num(spec.YearModel);
    const yearModel = num(spec.YearModel) ?? yearFab;
    const km = num(spec.Odometer);
    const year = yearModel ?? null;
    const title = `${[make, model, version].filter(Boolean).join(" ")} ${year ?? ""}`.trim();
    const url = `https://www.webmotors.com.br/comprar/${[make, model, version].map(slug).join("/")}/${num(spec.NumberPorts) ?? 4}-portas/${yearFab}-${yearModel}/${uniqueId}`;
    out.push({
      title,
      price: Math.round(price),
      url,
      source: "webmotors.com.br",
      mileageKm: km ? Math.round(km) : null,
      condition: priceCondition(title, "usado", km ? Math.round(km) : null),
      auction: Boolean(spec.Auction) || isAuction(title),
      promotion: isPromotion(title),
      ...wmFields(ad),
      year,
    });
  }
  return out;
}

/** Cards lidos do DOM da Mobiauto (formato antigo, mantido para compatibilidade). */
export function parseMobiautoCards(content: string): ScrapedAd[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return [];
  }
  const ads = (Array.isArray(data) ? data : (data as { ads?: unknown[] })?.ads) ?? [];
  const out: ScrapedAd[] = [];
  for (const item of ads as Obj[]) {
    const title = String(item.title ?? "").trim();
    const price = num(item.price);
    const url = String(item.url ?? "");
    if (!title || !price || !url.startsWith("https://www.mobiauto.com.br/")) continue;
    const year = num(item.year);
    const km = num(item.mileageKm);
    const all = `${title} ${year ?? ""} ${km ? `${km} km` : ""}`;
    out.push({
      title: all.trim().slice(0, 180),
      price: Math.round(price),
      url,
      source: "mobiauto.com.br",
      mileageKm: km ? Math.round(km) : null,
      condition: priceCondition(all, "usado", km ? Math.round(km) : null),
      auction: isAuction(all),
      promotion: Boolean(item.promotion) || isPromotion(all),
      year: year ?? null,
    });
  }
  return out;
}

const mobiautoPhoto = (id: unknown) =>
  `https://image1.mobiauto.com.br/images/api/images/v1.0/${String(id ?? "")}/transform/fl_progressive,f_webp,q_70,w_800`;

/** HTML bruto da busca da Mobiauto: __NEXT_DATA__ já traz os 24 anúncios. */
export function parseMobiautoNext(content: string): ScrapedAd[] {
  const props = asObj(asObj(nextData(content)?.props)?.pageProps);
  const results = asObj(props?.deals)?.results;
  if (!Array.isArray(results)) return [];

  const hrefs = new Map<string, string>();
  for (const match of content.matchAll(/href="([^"]*\/detalhes\/(\d+)[^"]*)"/g)) {
    hrefs.set(match[2], match[1].replace(/&amp;/g, "&"));
    }
  const out: ScrapedAd[] = [];
  for (const item of results) {
    const ad = asObj(item);
    if (!ad) continue;
    const trim = asObj(ad.trim) ?? {};
    const dealer = asObj(ad.dealer) ?? {};
    const location = asObj(dealer.location) ?? {};
    const make = text(asObj(trim.make)?.name);
    const model = text(asObj(trim.model)?.name);
    const version = text(trim.name);
    const year = num(trim.productionYear) ?? num(asObj(trim.model)?.year);
    const price = num(ad.price);
    const km = num(ad.km);
    if (!price || !model) continue;

    const title = `${[make, model, version].filter(Boolean).join(" ")} ${year ?? ""}`.trim();
    const id = String(ad.id ?? "");
    const url =
      hrefs.get(id) ??
      `https://www.mobiauto.com.br/comprar/carros/brasil/${slug(make)}/${slug(model)}/${year ?? ""}/${slug(version)}/detalhes/${id}`;
    const photos = Array.isArray(ad.images)
      ? ad.images
          .map((image) => asObj(image) ?? {})
          .sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0))
          .map((image) => mobiautoPhoto(image.imageId))
      : [];
    out.push({
      title: title.slice(0, 180),
      price: Math.round(price),
      url,
      source: "mobiauto.com.br",
      mileageKm: km ? Math.round(km) : null,
      condition: priceCondition(title, "usado", km ? Math.round(km) : null),
      auction: isAuction(title),
      promotion: text(ad.priceTag) === "GOOD_PRICE" || isPromotion(title),
      year: year ?? null,
      photos: photos.length ? photos.slice(0, MAX_PHOTOS) : undefined,
      version: version || undefined,
      city: text(location.city) || undefined,
      state: text(location.state) || undefined,
      fuel: text(asObj(trim.fuel)?.name) || undefined,
      gearbox: text(asObj(trim.transmission)?.name) || undefined,
      seller: text(dealer.name) || undefined,
    });
  }
  return out;
}

/** `window.dataLayer` da OLX traz adDetail/adProperties com todos os specs. */
function olxDataLayer(content: string): Obj | null {
  for (const match of content.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) {
    const script = match[1];
    if (
      !script.includes("window.dataLayer") ||
      (!script.includes("adDetail") && !script.includes("adProperties"))
    ) {
      continue;
    }
    const start = script.indexOf("[");
    const end = script.lastIndexOf("]");
    if (start < 0 || end <= start) continue;
    try {
      const parsed: unknown = JSON.parse(script.slice(start, end + 1));
      for (const entry of Array.isArray(parsed) ? parsed : [parsed]) {
        const layer = asObj(asObj(asObj(entry)?.page)?.detail);
        if (layer && (layer.adDetail || layer.adProperties)) return layer;
      }
    } catch {
      // Outro bloco de dataLayer pode estar válido.
    }
  }
  return null;
}

function olxProp(props: unknown, name: string): string {
  const list = Array.isArray(props) ? props : [];
  for (const item of list) {
    const prop = asObj(item);
    if (prop && text(prop.name) === name) return text(prop.value);
  }
  return "";
}

function olxFeatures(props: unknown): string[] {
  const list = Array.isArray(props) ? props : [];
  for (const item of list) {
    const prop = asObj(item);
    if (!prop || text(prop.name) !== "car_features") continue;
    const values = Array.isArray(prop.values)
      ? prop.values.map((value) => text(asObj(value)?.label)).filter(Boolean)
      : [];
    if (values.length) return values;
    return text(prop.value)
      .split(",")
      .map((value) => cleanText(value))
      .filter((value): value is string => Boolean(value));
  }
  return [];
}

function olxSection(content: string, title: string): string {
  const start = content.indexOf(`>${title}<`);
  if (start < 0) return "";
  const tail = content.slice(start);
  const ends = [
    tail.indexOf('class="advc-optional-subsection"', 1),
    tail.indexOf('class="advc-adview-section"', 1),
    tail.indexOf('<hr class="divider', 1),
    8000,
  ].filter((position) => position > 0);
  return tail.slice(0, Math.min(...ends));
}

/** Badges das seções do anúncio: opcionais, diferenciais e informações extras. */
function olxSectionTexts(content: string, title: string): string[] {
  const section = olxSection(content, title);
  if (!section) return [];
  const out: string[] = [];
  for (const match of section.matchAll(
    /advc-optional-subsection__item[\s\S]*?<span[^>]*>([^<]+)<\/span>/g,
  )) {
    const value = cleanText(match[1]);
    if (value) out.push(value);
  }
  for (const match of section.matchAll(
    /<div class="olx-core-badge[^"]*"[^>]*aria-label="([^"]+)"/g,
  )) {
    const value = cleanText(match[1]);
    if (value) out.push(value);
  }
  if (!out.length) {
    for (const match of section.matchAll(
      /<div class="olx-core-badge[^"]*"[^>]*>([^<]+)<\/div>/g,
    )) {
      const value = cleanText(match[1]);
      if (value) out.push(value);
    }
  }
  return [...new Set(out)];
}

/** JSON-LD + dataLayer + seções HTML do detalhe da OLX. */
export function parseOlxDetail(content: string): OfferDetail | null {
  for (const block of jsonLdBlocks(content)) {
    const offer = asObj(asObj(block)?.makesOffer);
    const car = asObj(offer?.itemOffered);
    if (!car || text(car["@type"]) !== "Car") continue;
    const layer = olxDataLayer(content);
    const ad = asObj(layer?.adDetail) ?? {};
    const props = layer?.adProperties;
    const images = Array.isArray(car.image) ? car.image : [car.image].filter(Boolean);
    const expected = Number(ad.pictures);
    const year = Number(text(ad.regdate || car.modelDate).slice(0, 4)) || undefined;
    const features = olxSectionTexts(content, "Opcionais deste veículo");
    const sellerHighlights = olxSectionTexts(content, "Diferenciais do vendedor");
    const additionalInfo = olxSectionTexts(content, "Informações adicionais");
    const detail: OfferDetail = {
      description: cleanText(car.description),
      photos: httpUrls(images),
      ...(Number.isFinite(expected) && expected > 0 ? { photoCount: expected } : {}),
      seller: text(ad.sellerName) || text(asObj(block)?.name) || undefined,
      version: text(ad.version) || text(car.model) || undefined,
      city: text(ad.municipality) || undefined,
      state: text(ad.state) || undefined,
      color: text(ad.carcolor) || undefined,
      fuel: text(ad.fuel) || text(car.fuelType) || undefined,
      gearbox: text(ad.gearbox) || text(car.vehicleTransmission) || undefined,
      power: text(ad.motorpower) || olxProp(props, "motorpower") || undefined,
      steering: text(ad.car_steering) || olxProp(props, "car_steering") || undefined,
      doors: text(ad.doors) || olxProp(props, "doors") || undefined,
      plateEnd: text(ad.end_tag) || olxProp(props, "end_tag") || undefined,
      gnv: text(ad.gnv_kit || ad.has_gnv_kit) || olxProp(props, "gnv_kit") || undefined,
      features: features.length ? features : olxFeatures(props) || undefined,
      sellerHighlights: sellerHighlights.length ? sellerHighlights : undefined,
      additionalInfo: additionalInfo.length ? additionalInfo : undefined,
      ...(year ? { year } : {}),
    };
    return detail;
  }
  return null;
}

/** __NEXT_DATA__ da página de detalhe da Mobiauto. */
export function parseMobiautoDetail(content: string): OfferDetail | null {
  const props = asObj(asObj(nextData(content)?.props)?.pageProps);
  const deal = asObj(props?.deal);
  if (!deal || !num(deal.price)) return null;
  const images = Array.isArray(props?.images) ? props.images : Array.isArray(deal.images) ? deal.images : [];
  const photos = images
    .map((image) => asObj(image)?.imageSrc ?? mobiautoPhoto(asObj(image)?.imageId))
    .filter((u) => String(u).startsWith("http"))
    .map(String);
  const features = asObj(deal.features);
  const names = features
    ? Object.values(features)
        .flatMap((list) => (Array.isArray(list) ? list : []))
        .map((feature) => text(asObj(feature)?.name))
        .filter(Boolean)
    : [];
  const detail: OfferDetail = {
    description: cleanText(deal.comments),
    photos: photos.slice(0, MAX_PHOTOS),
    photoCount: photos.length,
    version: text(deal.trimName) || undefined,
    city: text(deal.dealerCity) || undefined,
    state: text(deal.dealerState) || undefined,
    color: text(deal.colorName) || undefined,
    fuel: text(deal.fuelName) || undefined,
    gearbox: text(deal.transmissionName) || undefined,
    seller: text(deal.dealerName) || undefined,
    features: names.slice(0, 40),
  };
  const year = num(deal.modelYear);
  if (year) detail.year = year;
  return detail;
}

/** Webmotors: JSON da API de detalhe ou, best-effort, o JSON-LD da página. */
export function parseWebmotorsDetail(content: string): OfferDetail | null {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    data = null;
  }
  const rec = asObj(data);
  if (rec && (num(rec.UniqueId) || wmPhotos(rec).length)) {
    const fields = wmFields(rec);
    const description = cleanText(rec.LongComment);
    if (description) fields.description = description;
    const spec = asObj(rec.Specification) ?? {};
    const year = num(spec.YearModel) ?? num(spec.YearFabrication);
    if (year) fields.year = year;
    if (Object.values(fields).some(Boolean)) return fields;
  }
  for (const block of jsonLdBlocks(content)) {
    const root = asObj(block);
    const car = asObj(root?.itemOffered) ?? (text(root?.["@type"]) === "Car" ? root : null);
    if (!car) continue;
    const photos = httpUrls(Array.isArray(car.image) ? car.image : []);
    return {
      description: cleanText(car.description),
      photos,
      photoCount: photos.length,
      seller: text(root?.seller && asObj(root.seller)?.name) || undefined,
    };
  }
  return null;
}

/** Detalhe da Napista: __NEXT_DATA__ traz descrição, galeria e specs em offer.offer. */
export function parseNapistaDetail(content: string): OfferDetail | null {
  const wrapper = asObj(asObj(nextData(content)?.props)?.pageProps);
  const offer = asObj(asObj(wrapper?.offer)?.offer);
  if (!offer || !num(offer.price)) return null;

  const rawPhotos = Array.isArray(offer.photos) ? [...offer.photos] : [];
  const photoOrder = (item: unknown) => Number(asObj(item)?.order) || 0;
  rawPhotos.sort((a, b) => photoOrder(a) - photoOrder(b));
  const photos = rawPhotos
    .map((item) => text(asObj(item)?.url ?? asObj(item)?.externalUrl ?? item))
    .filter((url) => url.startsWith("http"))
    .slice(0, MAX_PHOTOS);

  const equipmentNames = (value: unknown): string[] =>
    (Array.isArray(value) ? value : [])
      .map((item) => text(asObj(item)?.name ?? asObj(item)?.label ?? item))
      .filter(Boolean);
  const features = [
    ...equipmentNames(offer.equipments),
    ...equipmentNames(offer.features),
  ].filter((name, index, all) => all.indexOf(name) === index);

  const detail: OfferDetail = {
    description: cleanText(offer.description),
    photos,
    photoCount: rawPhotos.length,
    version: text(offer.versionName) || undefined,
    city: text(asObj(offer.location)?.city) || undefined,
    state: text(asObj(offer.location)?.state) || undefined,
    color: text(offer.color) || undefined,
    fuel: text(offer.fuelType) || undefined,
    gearbox: text(offer.transmissionType) || undefined,
    seller: text(offer.seller) || undefined,
    plateEnd: text(offer.endOfPlate) || undefined,
    features: features.length ? features.slice(0, 40) : undefined,
  };
  const year = num(offer.modelYear) ?? num(offer.manufacturedYear);
  if (year) detail.year = year;
  return detail;
}

/** Detalhe da UsadosBR: página do anúncio com galeria e texto do vendedor no __NEXT_DATA__. */
export function parseUsadosbrDetail(content: string): OfferDetail | null {
  const details = asObj(asObj(asObj(nextData(content)?.props)?.pageProps)?.details);
  const vehicle = asObj(details?.vehicle);
  if (!vehicle || !num(vehicle.value)) return null;

  const version = asObj(vehicle.version) ?? {};
  const advertiser = asObj(vehicle.advertiser) ?? {};
  const city = asObj(advertiser.city) ?? {};
  const photos = usadosbrPhotos(vehicle.images);
  const features = (Array.isArray(vehicle.optionals) ? vehicle.optionals : [])
    .map((item) => text(asObj(item)?.name ?? item))
    .filter(Boolean);
  const detail: OfferDetail = {
    description: cleanText(vehicle.comments),
    photos,
    photoCount: Array.isArray(vehicle.images) ? vehicle.images.length : photos.length,
    version: text(version.name) || undefined,
    city: text(city.name) || undefined,
    state: text(asObj(city.state)?.abbrev) || undefined,
    color: text(asObj(vehicle.color)?.name) || undefined,
    fuel: text(asObj(vehicle.fuel)?.name) || undefined,
    gearbox: text(asObj(vehicle.shifter)?.name) || undefined,
    seller: text(advertiser.name) || undefined,
    features: features.length ? features.slice(0, 40) : undefined,
  };
  const year = num(vehicle.yearMod) ?? num(vehicle.yearMan);
  if (year) detail.year = year;
  return detail;
}

export function parseCollectedPages(pages: z.infer<typeof ingestSchema>["pages"]) {
  const ads: ScrapedAd[] = [];
  for (const page of pages) {
    if (page.type === "detail") continue;
    if (page.source === "olx.com.br") ads.push(...parseOlxCards(page.content));
    else if (page.source === "webmotors.com.br") ads.push(...parseWebmotorsApi(page.content));
    else if (page.source === "mobiauto.com.br") {
      const next = parseMobiautoNext(page.content);
      ads.push(...(next.length ? next : parseMobiautoCards(page.content)));
    } else if (page.source === "usadosbr.com") ads.push(...parseUsadosbrNext(page.content));
    else ads.push(...parseNapistaItems(page.content));
  }
  return { ads, sources: [...new Set(pages.filter((p) => p.type !== "detail").map((p) => p.source))] };
}

export function parseDetailPages(pages: z.infer<typeof ingestSchema>["pages"]) {
  const out: { url: string; source: string; detail: OfferDetail }[] = [];
  for (const page of pages) {
    if (page.type !== "detail") continue;
    const detail =
      page.source === "olx.com.br"
        ? parseOlxDetail(page.content)
        : page.source === "mobiauto.com.br"
          ? parseMobiautoDetail(page.content)
          : page.source === "webmotors.com.br"
            ? parseWebmotorsDetail(page.content)
            : page.source === "usadosbr.com"
              ? parseUsadosbrDetail(page.content)
              : parseNapistaDetail(page.content);
    if (detail && Object.values(detail).some(Boolean)) {
      out.push({ url: page.url, source: page.source, detail });
    }
  }
  return out;
}
