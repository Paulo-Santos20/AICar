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
          "servishopping.com.br",
          "lugardecomprarcarro.com.br",
          "autoparvi.com.br",
          "carrosloja.com.br",
          "seucarrope.com",
          "fdveiculos.com.br",
          "pbautomoveis.com.br",
          "pernambucoautos.com.br",
          "seminovos.localiza.com",
          "carregados.com.br",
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
    .max(32),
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
/** IDs da busca da Webmotors, para revalidar quais anúncios ainda estão no ar. */
export function parseWebmotorsSearchIds(content: string): number[] {
  try {
    const data = JSON.parse(content) as { SearchResults?: unknown[] };
    return (data.SearchResults ?? [])
      .map((row) => Number(asObj(row)?.UniqueId))
      .filter((id) => Number.isInteger(id) && id > 0);
  } catch {
    return [];
  }
}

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

/* ---------------------- lojas de estoque em Pernambuco ---------------------- */

const HTML_ENTITIES: Record<string, string> = {
  amp: "&", nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">",
  aacute: "á", acirc: "â", atilde: "ã", auml: "ä", ccedil: "ç",
  eacute: "é", ecirc: "ê", euml: "ë", iacute: "í", icirc: "î",
  ntilde: "ñ", oacute: "ó", ocirc: "ô", otilde: "õ", ouml: "ö",
  uacute: "ú", ucirc: "û", uuml: "ü", reg: "®", deg: "°",
};

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (whole, name: string) => HTML_ENTITIES[name.toLowerCase()] ?? whole);
}

function htmlText(value: string): string {
  return decodeEntities(String(value ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).trim();
}

/** Aceita "44.900,00", "159.990" e "76800.00" da API. */
function money(value: unknown): number | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  let parsed: number;
  if (/,\d{2}$/.test(raw)) parsed = Number(raw.replace(/\./g, "").replace(",", "."));
  else if (/^\d+\.\d{2}$/.test(raw)) parsed = Number(raw);
  else parsed = Number(raw.replace(/\D/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function whole(value: unknown): number | null {
  const parsed = Number(String(value ?? "").replace(/\D/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function absolute(url: string, base: string): string {
  if (!url) return "";
  try {
    return new URL(decodeEntities(url), base).toString();
  } catch {
    return "";
  }
}

function yearPair(value: string): number | null {
  const found = value.match(/\b((?:19|20)\d{2})\s*(?:\/\s*((?:19|20)\d{2}))?/);
  return found ? Number(found[2] ?? found[1]) : null;
}

/** ServiceShopping: o detalhe é client-side; a galeria e a descrição vêm da API de estoque. */
export function parseServishoppingDetail(content: string, url: string): OfferDetail | null {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return null;
  }
  const id = url.match(/\/(\d+)\/?$/)?.[1];
  if (!id) return null;
  const rows = Array.isArray(data) ? data : asObj(data)?.data;
  const row = Array.isArray(rows) ? rows.find((item) => String(asObj(item)?.id) === id) : null;
  const v = asObj(row);
  if (!v) return null;
  const photos = httpUrls(Array.isArray(v.fotos) ? v.fotos : []);
  const detail: OfferDetail = {
    description: cleanText(v.descricao_anuncio),
    photos: photos.length ? photos : undefined,
    photoCount: photos.length || undefined,
    version: text(v.versao_descricao) || undefined,
    year: num(v.anomodelo) ?? num(v.anofabricacao) ?? undefined,
    color: text(v.cor_nome) || undefined,
    fuel: text(v.combustivel_nome) || undefined,
    gearbox: text(v.cambio_nome) || undefined,
    seller: text(v.revenda_nome) || undefined,
  };
  return Object.values(detail).some(Boolean) ? detail : null;
}

/** ServiceShopping: a própria API de estoque já traz preço, ficha e galeria. */
export function parseServishoppingNext(content: string): ScrapedAd[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return [];
  }
  const rows = Array.isArray(data) ? data : asObj(data)?.data;
  if (!Array.isArray(rows)) return [];

  const out: ScrapedAd[] = [];
  for (const row of rows) {
    const v = asObj(row);
    if (!v) continue;
    const id = String(v.id ?? "");
    const price = money(v.valorpromocao ?? v.valorvenda);
    const model = text(v.modelo_nome) || text(v.modelopai_nome);
    if (!id || !price || !model) continue;
    const brand = text(v.marca_nome) || text(v.marca_apelido);
    const modelParent = text(v.modelopai_nome);
    const year = num(v.anomodelo) ?? num(v.anofabricacao);
    const km = num(v.km);
    const includeParent =
      modelParent && !model.toUpperCase().startsWith(modelParent.toUpperCase()) ? modelParent : "";
    const title = `${[brand, includeParent, model].filter(Boolean).join(" ")} ${year ?? ""}`.trim();
    const photos = (Array.isArray(v.fotos) ? v.fotos : [])
      .map((photo) => text(asObj(photo)?.url ?? asObj(photo)?.photo_url ?? photo))
      .filter((url) => url.startsWith("http"))
      .slice(0, MAX_PHOTOS);
    out.push({
      title: title.slice(0, 180),
      price: Math.round(price),
      url: `https://www.servishopping.com.br/carros/${text(v.marca_slug) || slug(brand)}/${text(v.modelo_slug) || slug(model)}/${year ?? ""}/${id}/`,
      source: "servishopping.com.br",
      mileageKm: km ? Math.round(km) : null,
      condition: v.zero_km ? "novo" : priceCondition(title, "usado", km ? Math.round(km) : null),
      auction: isAuction(title),
      promotion: Boolean(money(v.valorpromocao)) || isPromotion(title),
      year: year ?? null,
      photos,
      version: text(v.versao_descricao) || undefined,
      state: "PE",
      color: text(v.cor_nome) || undefined,
      fuel: text(v.combustivel_nome) || undefined,
      gearbox: text(v.cambio_nome) || undefined,
      seller: text(v.revenda_nome) || undefined,
    });
  }
  return out;
}

/** Shopping do Automóvel: cards SSR com marca, versão, ano, km e preço. */
export function parseLugarCards(content: string): ScrapedAd[] {
  const out: ScrapedAd[] = [];
  const cards = content.matchAll(
    /<a\b(?=[^>]*class="carsearchcard__content)(?=[^>]*href="([^"]*\/veiculos\/[^"]+)")[^>]*>([\s\S]{0,12000}?)<\/a>/gi,
  );
  for (const card of cards) {
    const head = card[0];
    const href = card[1];
    const name = htmlText(head.match(/carsearchcard__name[^>]*>([^<]+)/)?.[1] ?? "")
      .replace(/[•|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const description = htmlText(head.match(/carsearchcard__description[^>]*>([^<]+)/)?.[1] ?? "");
    const price = money(head.match(/carsearchcard__currentprice[^>]*>([^<]+)/)?.[1]);
    if (!href || !name || !price) continue;
    const parts = description.split("•").map((part) => part.trim()).filter(Boolean);
    const year = yearPair(description);
    const version = parts.find((part) => !/\d{4}\s*\/\s*\d{4}/.test(part) && !/km/i.test(part)) ?? "";
    const title = `${name} ${version} ${year ?? ""}`.trim();
    const oldPrice = money((head.match(/oldprice[^>]*>R\$\s*([^<]+)/) ?? [])[1]);
    out.push({
      title: title.slice(0, 180),
      price: Math.round(price),
      url: absolute(href, "https://www.lugardecomprarcarro.com.br"),
      source: "lugardecomprarcarro.com.br",
      mileageKm: whole((description.match(/([\d.]+)\s*km/i) ?? [])[1]),
      condition: priceCondition(title, "usado", whole((description.match(/([\d.]+)\s*km/i) ?? [])[1])),
      auction: isAuction(title),
      promotion: Boolean(oldPrice && oldPrice > price) || isPromotion(title),
      year,
      version: version || undefined,
      state: "PE",
    });
  }
  return out;
}

/** Auto Parvi: JSON-LD traz nome/URL; o preço e a ficha estão no HTML do card. */
export function parseAutoparviNext(content: string): ScrapedAd[] {
  const names = new Map<string, string>();
  for (const block of jsonLdBlocks(content)) {
    const catalog = asObj(block);
    if (text(catalog?.["@type"]) !== "OfferCatalog") continue;
    for (const item of Array.isArray(catalog?.itemListElement) ? catalog.itemListElement : []) {
      const entry = asObj(item);
      if (entry && text(entry.url)) names.set(text(entry.url), text(entry.name));
    }
  }

  const out: ScrapedAd[] = [];
  const parts = content.split(/href="(\/comprar\/[^"]+)"/);
  for (let i = 1; i < parts.length; i += 2) {
    const href = parts[i];
    const before = parts[i - 1].slice(-9000);
    const url = absolute(href, "https://www.autoparvi.com.br");
    const segments = href.split("/").filter(Boolean);
    const year = num(segments[segments.length - 2]);
    const price = money((before.match(/R\$\s*([\d.]+)/g) ?? []).pop());
    const name = names.get(url) ?? segments.slice(2, -3).map((s) => s.replace(/-/g, " ")).join(" ");
    if (!price || !name) continue;
    const labels = [...before.matchAll(/<span class="truncate">([^<]+)<\/span>/g)].map((m) => htmlText(m[1]));
    const km = whole((before.match(/([\d.]+)\s*km/i) ?? [])[1]);
    const title = `${name} ${year ?? ""}`.trim();
    out.push({
      title: title.slice(0, 180),
      price: Math.round(price),
      url,
      source: "autoparvi.com.br",
      mileageKm: km,
      condition: priceCondition(title, "usado", km),
      auction: isAuction(title),
      promotion: isPromotion(title),
      year: year ?? null,
      version: name.split(" ").slice(2).join(" ") || undefined,
      state: "PE",
      fuel: labels.find((label) => /flex|gasolina|diesel|el[ée]trico|h[íi]brido/i.test(label)),
      gearbox: labels.find((label) => /autom[áa]tico|manual/i.test(label)),
    });
  }
  return out;
}

/** Carro's: cards com marca/modelo/versãoseparados e preço no rodapé. */
export function parseCarroslojaNext(content: string): ScrapedAd[] {
  const out: ScrapedAd[] = [];
  const cards = content.matchAll(
    /<a\b(?=[^>]*class="home_destaque_chamada)(?=[^>]*href="([^"]*\/veiculo\/[^"]+)")[^>]*>([\s\S]{0,5000}?)<\/a>/gi,
  );
  for (const card of cards) {
    const head = card[0];
    const href = card[1];
    const brand = htmlText(head.match(/conteudo_marca[^>]*>([^<]+)/)?.[1] ?? "");
    const model = htmlText(head.match(/conteudo_modelo[^>]*>([^<]+)/)?.[1] ?? "");
    const version = htmlText(head.match(/conteudo_versao[^>]*>([^<]+)/)?.[1] ?? "");
    const price = money((head.match(/home_destaque_chamada_preco[^>]*>[\s\S]{0,140}?([\d.]+)/) ?? [])[1]);
    if (!href || !model || !price) continue;
    const years = head.match(/conteudo_ano[^>]*>((?:19|20)\d{2})\s*\/\s*((?:19|20)\d{2})/);
    const year = years ? Number(years[2]) : null;
    const km = whole((head.match(/conteudo_km[^>]*>([\d.]+)/) ?? [])[1]);
    const title = `${[brand, model, version].filter(Boolean).join(" ")} ${year ?? ""}`.trim();
    const photo = (head.match(/background-image\s*:\s*url\(['"]?([^)'"]+)/i) ?? [])[1];
    out.push({
      title: title.slice(0, 180),
      price: Math.round(price),
      url: absolute(href, "https://www.carrosloja.com.br"),
      source: "carrosloja.com.br",
      mileageKm: km,
      condition: priceCondition(title, "usado", km),
      auction: isAuction(title),
      promotion: isPromotion(title),
      year,
      version: version || undefined,
      state: "PE",
      photos: photo ? [absolute(photo, "https://www.carrosloja.com.br")] : undefined,
    });
  }
  return out;
}

/**
 * Quatro lojas usam a mesma plataforma Lua4auto (`/estoque/slug-id`).
 * Dois templates de card: `.card-carro` e `.car col-1-4`.
 */
export function parseLua4autoNext(content: string, source: string): ScrapedAd[] {
  const base = `https://${source}`;
  const out: ScrapedAd[] = [];
  for (const chunk of content.split(/class="(?:card-carro|car col-[^"]*)"/).slice(1)) {
    const head = chunk.slice(0, 6000);
    const href = head.match(/href="([^"]*(?:\/estoque\/|\/veiculo\/)[^"]*-\d+)"[^>]*>/)?.[1];
    const name =
      htmlText(head.match(/nome-do-carro[^>]*>([\s\S]{0,700}?)<\/span>/)?.[1] ?? "") ||
      htmlText(head.match(/car__name[^>]*>([^<]+)/)?.[1] ?? "");
    const priceRaw =
      head.match(/class="valor[^"]*"[^>]*>([\d.,]+)/)?.[1] ??
      head.match(/car__price_promocao[^>]*>R\$\s*([\d.,]+)/)?.[1] ??
      head.match(/car__price[^>]*>R\$\s*([\d.,]+)/)?.[1] ??
      (head.match(/R\$\s*([\d.,]+)/) ?? [])[1];
    const price = money(priceRaw);
    if (!href || !name || !price) continue;
    const version = htmlText(head.match(/class="versao[^"]*"[^>]*>([^<]+)/)?.[1] ?? "");
    const specText = htmlText(head.match(/car__description[^>]*>([^<]+)/)?.[1] ?? "");
    const year = yearPair(specText || htmlText(head));
    const km = whole((head.match(/([\d.]+)\s*km/i) ?? [])[1]);
    const title = `${name} ${version} ${year ?? ""}`.trim();
    const photo = (head.match(/generate_thumb\.php\?img=([^&"']+)/) ?? [])[1];
    out.push({
      title: title.slice(0, 180),
      price: Math.round(price),
      url: absolute(href, base),
      source,
      mileageKm: km,
      condition: priceCondition(title, "usado", km),
      auction: isAuction(title),
      promotion: isPromotion(title) || /car__price_promocao/.test(head),
      year,
      version: version || undefined,
      state: "PE",
      fuel:
        htmlText(head.match(/car-icon combustivel[^>]*>([\s\S]{0,300}?)<\/li>/)?.[1] ?? "") ||
        specText.split(",")[0] ||
        undefined,
      gearbox: /(autom[áa]tico|manual)/i.exec(head)?.[1],
      photos: photo ? [absolute(photo, base)] : undefined,
    });
  }
  return out;
}

/** Mantém quebras de bloco para separar rótulos ("Ano 2022/2023") dos valores. */
function detailText(content: string): string {
  return decodeEntities(
    content
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:div|p|li|h[1-6]|section|tr|td)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{2,}/g, "\n"),
  ).trim();
}

function detailSection(text: string, start: RegExp, end: RegExp, limit = 1800): string {
  const begin = text.match(start);
  if (!begin || begin.index == null) return "";
  const tail = text.slice(begin.index + begin[0].length);
  const stop = tail.search(end);
  return tail.slice(0, stop >= 0 ? Math.min(stop, limit) : limit).trim();
}

/** Detalhe da Shopping do Automóvel: galeria em /storage e ficha no HTML. */
export function parseLugarDetail(content: string): OfferDetail | null {
  const photos = [
    ...new Set(
      [...content.matchAll(/https:\/\/www\.lugardecomprarcarro\.com\.br\/storage\/[^"'<>\s]+\.(?:webp|jpe?g|png)/gi)]
        .map((match) => match[0])
        .filter((url) => !url.includes("/conversions/")),
    ),
  ].slice(0, MAX_PHOTOS);
  if (!photos.length) return null;
  const text = detailText(content);
  const features = detailSection(text, /Equipamento destacado/i, /Ver todos/i)
    .split(/[\n,•]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 2 && item.length < 50 && !/^\d+ itens?$/i.test(item))
    .slice(0, 40);
  const detail: OfferDetail = {
    photos,
    photoCount: photos.length,
    state: "PE",
    city: detailSection(text, /Unidade\s*[•\s]*/i, /\n/, 40).split(/\s/)[0] || undefined,
    version: detailSection(text, /Versão\s*/i, /\n/, 120).split(/\n/)[0] || undefined,
    gearbox: /(Automático|Manual)/i.exec(text)?.[1],
    features: features.length ? features : undefined,
  };
  const year = yearPair(detailSection(text, /Ano\s*/i, /\n/, 60));
  if (year) detail.year = year;
  return detail;
}

/** Detalhe da Auto Parvi: fotos no RSC payload e descrição do anunciante. */
export function parseAutoparviDetail(content: string): OfferDetail | null {
  const photos = [
    ...new Set(
      [...content.matchAll(/https:\/\/production\.autoforce\.com\/uploads\/picture\/image\/[^"'<>\s]+/gi)].map(
        (match) => match[0],
      ),
    ),
  ].slice(0, MAX_PHOTOS);
  if (!photos.length) return null;
  const text = detailText(content);
  const description = cleanText(detailSection(text, /Descrição do anunciante/i, /Quem está vendendo/i, 3000));
  const items = detailSection(text, /Itens e opcionais do [^\n]+/i, /Compare os preços/i, 2000);
  const features = items
    .split(/[\n,•]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 2 && item.length < 50 && !/^\d+ itens?$/i.test(item))
    .slice(0, 40);
  const detail: OfferDetail = {
    photos,
    photoCount: photos.length,
    description: description || undefined,
    state: "PE",
    color: detailSection(text, /Cor\s*/i, /\n/, 40).split(/\n/)[0] || undefined,
    fuel: /(Flex|Gasolina|Diesel|Elétrico|Híbrido)/i.exec(text)?.[1],
    gearbox: /(Automático|Manual)/i.exec(text)?.[1],
    doors: (text.match(/Portas\s*(\d+)/i) ?? [])[1],
    features: features.length ? features : undefined,
  };
  const year = yearPair(detailSection(text, /Ano\s*/i, /\n/, 60));
  if (year) detail.year = year;
  return detail;
}

/** Detalhe da Carro's: galeria em background-image. */
export function parseCarroslojaDetail(content: string): OfferDetail | null {
  const base = "https://www.carrosloja.com.br";
  const photos = [
    ...new Set(
      [...content.matchAll(/background-image\s*:\s*url\(['"]?([^)'"]+\.(?:jpe?g|png|webp))/gi)].map((match) =>
        absolute(match[1], base),
      ),
    ),
  ].filter(Boolean).slice(0, MAX_PHOTOS);
  if (!photos.length) return null;
  const text = detailText(content);
  const detail: OfferDetail = { photos, photoCount: photos.length, state: "PE" };
  const description = cleanText(detailSection(text, /Descrição|Observações/i, /Características|Opcionais/i, 3000));
  if (description && description.length > 20) detail.description = description;
  const year = yearPair(text.match(/(?:19|20)\d{2}\s*\/\s*(?:19|20)\d{2}/)?.[0] ?? "");
  if (year) detail.year = year;
  return detail;
}

/** Detalhe das quatro lojas Lua4auto: fotos em uploads/seminovos + ficha em texto. */
export function parseLua4autoDetail(content: string, source: string): OfferDetail | null {
  const base = `https://${source}`;
  const photos = [
    ...new Set(
      [...content.matchAll(/\/lua4auto\/public\/uploads\/seminovos\/veiculo_\d+_[a-z0-9]+\.(?:jpe?g|png|webp)/gi)].map(
        (match) => absolute(match[0], base),
      ),
    ),
  ].filter(Boolean).slice(0, MAX_PHOTOS);
  if (!photos.length) return null;

  const text = detailText(content);
  const detail: OfferDetail = { photos, photoCount: photos.length, state: "PE" };
  const description = cleanText(
    detailSection(text, /Detalhes:\s*/i, /Rua\s|Av\.?\s|Recife\/PE|Compartilhe|Horário/i, 1600),
  );
  if (description && description.length > 12 && !/nenhuma observa/i.test(description)) {
    detail.description = description;
  }
  const featuresText = detailSection(text, /(?:Caracteristicas|Características|Itens):\s*/i, /Detalhes:|Informações Com/i, 2500);
  const features = featuresText
    .split(/[,•]|\s{2,}/)
    .map((item) => item.trim())
    .filter((item) => item.length > 2 && item.length < 60)
    .slice(0, 40);
  if (features.length) detail.features = features;

  const year = yearPair(text.match(/\b(?:19|20)\d{2}\s*\/\s*(?:19|20)\d{2}/)?.[0] ?? "");
  if (year) detail.year = year;
  detail.gearbox = text.match(/\bCâmbio:?\s*([A-Za-zÀ-ÿ]+)/i)?.[1];
  detail.doors = (text.match(/\bPortas:?\s*(\d+)/i) ?? [])[1];
  detail.plateEnd = (text.match(/Final (?:Placa|placa):?\s*(\d)/i) ?? [])[1];
  detail.fuel = text.match(/\bCombustível:?\s*([A-Za-zÀ-ÿ]+)/i)?.[1];
  return detail;
}

/** Lista de anúncios em JSON-LD: um Product/Oferta por card, com link /detalhes-carro/. */
export function parseLocalizaCards(content: string): ScrapedAd[] {
  const out: ScrapedAd[] = [];
  for (const block of jsonLdBlocks(content)) {
    const nodes = [block, ...(Array.isArray(asObj(block)?.["@graph"]) ? (asObj(block)?.["@graph"] as unknown[]) : [])];
    const list = nodes.map(asObj).find((node) => Array.isArray(node?.itemListElement));
    if (!list) continue;
    for (const entry of list.itemListElement as unknown[]) {
      const item = asObj(asObj(entry)?.item) ?? {};
      const offers = asObj(item.offers) ?? {};
      const url = text(asObj(entry)?.url) || text(item.url) || text(offers.url);
      if (!/^https:\/\/seminovos\.localiza\.com\/detalhes-carro\/[^/]+\/?$/.test(url)) continue;
      const price = num(offers.price);
      const name = text(item.name);
      if (!price || !name) continue;
      const description = text(item.description);
      const bits = description.split(/,\s*/).map((part) => part.trim());
      const year = yearPair(name);
      const km = whole(bits.find((b) => /km$/i.test(b))?.match(/[\d.]+/)?.[0]);
      const title = name.includes(String(year)) ? name : `${name} ${year ?? ""}`.trim();
      out.push({
        title: title.slice(0, 180),
        price: Math.round(price),
        url,
        source: "seminovos.localiza.com",
        mileageKm: km,
        condition: priceCondition(title, "usado", km),
        auction: isAuction(title),
        promotion: isPromotion(title),
        year,
        photos: httpUrls([item.image]),
        city: text(asObj(offers.areaServed)?.name) || undefined,
        state: "PE",
        color: bits.find((b) => /^cor\b/i.test(b))?.replace(/^cor\s+/i, "").replace(/\s+com\s+[\d.]+\s*km$/i, ""),
        fuel: bits.find((b) => /^(?:gasolina|etanol|flex|el[eé]trico|h[ií]brido)/i.test(b)),
        gearbox: bits.find((b) => /^(?:autom[áa]tico|manual)$/i.test(b)),
      });
    }
  }
  return out;
}

/** Detalhe da Localiza: __NEXT_DATA__.props.pageProps.product traz tudo. */
export function parseLocalizaDetail(content: string): OfferDetail | null {
  const product = asObj(asObj(asObj(asObj(nextData(content)?.props)?.pageProps)?.product));
  if (!product) return null;
  const photos = httpUrls(Array.isArray(product.photos) ? (product.photos as unknown[]) : []);
  const features = Array.isArray(product.optionals)
    ? (product.optionals as unknown[]).map((o) => text(asObj(o)?.description ?? o)).filter(Boolean).slice(0, 40)
    : [];
  const store = asObj(product.store) ?? {};
  const city = asObj(store.city) ?? {};
  return {
    photos,
    photoCount: photos.length,
    year: num(product.modelYear) ?? num(product.factoryYear) ?? undefined,
    version: text(asObj(product.model)?.description) || undefined,
    city: text(city.description) || undefined,
    state: text(asObj(city.state)?.acronym) || "PE",
    color: text(asObj(product.color)?.description) || undefined,
    fuel: text(asObj(product.vehicleFuelType)?.description) || undefined,
    gearbox: text(asObj(product.vehicleTransmitionType)?.description) || undefined,
    seller: text(store.name) || undefined,
    doors: text(asObj(product.model)?.doorsDescription)?.match(/\d+/)?.[0],
    plateEnd: text(product.plate).match(/\d+$/)?.[0],
    features: features.length ? features : undefined,
  };
}

/** Carregados: ItemList de veículos elétricos, preço/foto/ano em JSON-LD. */
export function parseCarregadosCards(content: string): ScrapedAd[] {
  const out: ScrapedAd[] = [];
  for (const block of jsonLdBlocks(content)) {
    const list = [block].map(asObj).find((node) => Array.isArray(node?.itemListElement));
    if (!list) continue;
    for (const entry of list.itemListElement as unknown[]) {
      const item = asObj(asObj(entry)?.item) ?? {};
      const offers = asObj(item.offers) ?? {};
      const url = text(asObj(entry)?.url) || text(offers.url);
      if (!/^https:\/\/carregados\.com\.br\/carros\/[^/]+-\d+\/?$/.test(url)) continue;
      const price = num(offers.price);
      const model = text(item.model) || text(item.name);
      if (!price || !model) continue;
      const brand = text(item.brand) || text(asObj(item.brand)?.name);
      const year = num(item.vehicleModelDate);
      const km = whole(url.match(/-(\d+)km-\d+\/?$/)?.[1]);
      const title = `${brand} ${model} ${year ?? ""}`.trim();
      out.push({
        title: title.slice(0, 180),
        price: Math.round(price),
        url,
        source: "carregados.com.br",
        mileageKm: km,
        condition: priceCondition(title, km && km > 0 ? "usado" : "novo", km),
        auction: isAuction(title),
        promotion: isPromotion(title),
        year,
        photos: httpUrls([item.image]),
        state: "PE",
        fuel: /el[eé]trico|h[ií]brido/i.test(`${title} ${text(item.name)}`) ? "Elétrico" : undefined,
      });
    }
  }
  return out;
}

/** Detalhe da Carregados: Product/Car em JSON-LD com galeria e descrição. */
export function parseCarregadosDetail(content: string): OfferDetail | null {
  const product = jsonLdBlocks(content)
    .map(asObj)
    .find((node) => node && /Car|Product/.test(String(node["@type"])) && node.offers);
  if (!product) return null;
  const photos = httpUrls(Array.isArray(product.image) ? product.image : [product.image]);
  if (!photos.length) return null;
  const name = text(product.name);
  const description = text(product.description);
  return {
    photos,
    photoCount: photos.length,
    description: description || undefined,
    year: num(product.vehicleModelDate) ?? undefined,
    version: text(product.model) || undefined,
    color: text(product.color) || undefined,
    city: name.match(/em\s+([^,]+),/i)?.[1]?.trim(),
    state: name.match(/\(([A-Z]{2})\)/)?.[1] ?? "PE",
    fuel: /el[eé]trico|h[ií]brido/i.test(`${name} ${description}`) ? "Elétrico" : undefined,
  };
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
    else if (page.source === "servishopping.com.br") ads.push(...parseServishoppingNext(page.content));
    else if (page.source === "lugardecomprarcarro.com.br") ads.push(...parseLugarCards(page.content));
    else if (page.source === "autoparvi.com.br") ads.push(...parseAutoparviNext(page.content));
    else if (page.source === "carrosloja.com.br") ads.push(...parseCarroslojaNext(page.content));
    else if (page.source === "seucarrope.com") ads.push(...parseLua4autoNext(page.content, page.source));
    else if (page.source === "fdveiculos.com.br") ads.push(...parseLua4autoNext(page.content, page.source));
    else if (page.source === "pbautomoveis.com.br") ads.push(...parseLua4autoNext(page.content, page.source));
    else if (page.source === "pernambucoautos.com.br") ads.push(...parseLua4autoNext(page.content, page.source));
    else if (page.source === "seminovos.localiza.com") ads.push(...parseLocalizaCards(page.content));
    else if (page.source === "carregados.com.br") ads.push(...parseCarregadosCards(page.content));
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
              : page.source === "servishopping.com.br"
                ? parseServishoppingDetail(page.content, page.url)
                : page.source === "lugardecomprarcarro.com.br"
                ? parseLugarDetail(page.content)
                : page.source === "autoparvi.com.br"
                  ? parseAutoparviDetail(page.content)
                  : page.source === "carrosloja.com.br"
                    ? parseCarroslojaDetail(page.content)
                    : page.source === "seucarrope.com" ||
                        page.source === "fdveiculos.com.br" ||
                        page.source === "pbautomoveis.com.br" ||
                        page.source === "pernambucoautos.com.br"
                      ? parseLua4autoDetail(page.content, page.source)
                      : page.source === "seminovos.localiza.com"
                         ? parseLocalizaDetail(page.content)
                         : page.source === "carregados.com.br"
                           ? parseCarregadosDetail(page.content)
                           : parseNapistaDetail(page.content);
    if (detail && Object.values(detail).some(Boolean)) {
      out.push({ url: page.url, source: page.source, detail });
    }
  }
  return out;
}
