/** Parsers puros das páginas trazidas pela extensão (sem DB, testável no Node). */
import { z } from "zod";
import { isAuction, isPromotion, priceCondition } from "./pure.ts";
import { parseNapistaItems, parseOlxCards, type ScrapedAd } from "./scrape.ts";

export const ingestSchema = z.object({
  analysisId: z.number().int().positive(),
  pages: z
    .array(
      z.object({
        source: z.enum(["olx.com.br", "webmotors.com.br", "mobiauto.com.br", "napista.com.br"]),
        url: z.string().url().max(2000),
        content: z.string().max(8_000_000),
      }),
    )
    .min(1)
    .max(12),
});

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
    const ad = item as Record<string, unknown>;
    const spec = (ad.Specification ?? {}) as Record<string, unknown>;
    const uniqueId = num(ad.UniqueId);
    const price = num((ad.Prices as Record<string, unknown> | undefined)?.Price);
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
      year,
    });
  }
  return out;
}

/** Cards lidos do DOM da Mobiauto (SSR não entrega os anúncios). */
export function parseMobiautoCards(content: string): ScrapedAd[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return [];
  }
  const ads = (Array.isArray(data) ? data : (data as { ads?: unknown[] })?.ads) ?? [];
  const out: ScrapedAd[] = [];
  for (const item of ads as Record<string, unknown>[]) {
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

export function parseCollectedPages(pages: z.infer<typeof ingestSchema>["pages"]) {
  const ads: ScrapedAd[] = [];
  for (const page of pages) {
    if (page.source === "olx.com.br") ads.push(...parseOlxCards(page.content));
    else if (page.source === "webmotors.com.br") ads.push(...parseWebmotorsApi(page.content));
    else if (page.source === "mobiauto.com.br") ads.push(...parseMobiautoCards(page.content));
    else ads.push(...parseNapistaItems(page.content));
  }
  return { ads, sources: [...new Set(pages.map((p) => p.source))] };
}
