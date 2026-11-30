/** Ingestão do que a extensão coletou na IP do navegador do usuário. */
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { brl } from "./format";
import { recordPriceWatch } from "./priceHistory";
import { priceWatchMeta } from "./priceWatch";
import { canonicalUrl, isPernambuco } from "./pure.ts";
import { offerMedian } from "./ranking";
import { cleanAds, isListingPage } from "./scrape.ts";
import { analyses, cars, offers as offersTable, runs, type OfferDetails } from "./schema";
import {
  ingestSchema,
  parseCollectedPages,
  parseDetailPages,
  type OfferDetail,
} from "./collectParsers.ts";

export { ingestSchema };

/**
 * Um anúncio grounding pertence a uma ficha só. Devolve as URLs que já estão
 * salvas em outra análise para não duplicar o mesmo link em versões/anos vizinhos.
 */
export async function urlsOwnedElsewhere(analysisId: number, urls: string[]) {
  if (!urls.length) return new Set<string>();
  const rows = await db()
    .select({ url: offersTable.url })
    .from(offersTable)
    .where(
      and(
        ne(offersTable.analysisId, analysisId),
        eq(offersTable.kind, "grounding"),
        inArray(offersTable.url, urls),
      ),
    );
  return new Set(rows.flatMap((row) => (row.url ? [row.url] : [])));
}

/** Token próprio da extensão: não depende de APP_PASSWORD nem de CRON_SECRET. */
export function collectorAuthorized(request: Request) {
  const token = process.env.COLLECTOR_TOKEN;
  return Boolean(token && request.headers.get("authorization") === `Bearer ${token}`);
}

const MAX_PER_SOURCE: Record<string, number> = {
  "olx.com.br": 10,
  "napista.com.br": 12,
  "webmotors.com.br": 3,
  "mobiauto.com.br": 8,
  "usadosbr.com": 8,
  "servishopping.com.br": 8,
  "lugardecomprarcarro.com.br": 8,
  "autoparvi.com.br": 8,
  "carrosloja.com.br": 6,
  "seucarrope.com": 4,
  "fdveiculos.com.br": 4,
  "pbautomoveis.com.br": 4,
  "pernambucoautos.com.br": 4,
  "seminovos.localiza.com": 10,
  "carregados.com.br": 8,
};

export const DETAIL_SOURCES = [
  "olx.com.br",
  "mobiauto.com.br",
  "webmotors.com.br",
  "napista.com.br",
  "usadosbr.com",
  "lugardecomprarcarro.com.br",
  "autoparvi.com.br",
  "carrosloja.com.br",
  "seucarrope.com",
  "fdveiculos.com.br",
  "pbautomoveis.com.br",
  "pernambucoautos.com.br",
  "seminovos.localiza.com",
  "carregados.com.br",
];

/** Fontes que a extensão varre: nada de Chaves na Mão, Comprecar ou tabelas. */
export const APPROVED_SOURCES = [...DETAIL_SOURCES, "servishopping.com.br"];

/**
 * Troca só as ofertas grounding das fontes que a extensão visitou. Manuais,
 * FIPE e ofertas de outras fontes sobrevivem; a mediana é recalculada.
 */
export async function applyCollectedPages(
  analysisId: number,
  pages: z.infer<typeof ingestSchema>["pages"],
) {
  const [row] = await db()
    .select()
    .from(analyses)
    .where(eq(analyses.id, analysisId))
    .limit(1);
  if (!row) throw new Error("análise não encontrada");

  const [car] = await db().select().from(cars).where(eq(cars.id, row.carId)).limit(1);
  if (!car) throw new Error("carro não encontrado");

  const { ads, sources } = parseCollectedPages(pages);
  const clean = cleanAds(ads, { brand: car.brand, model: car.model, year: car.year }, row.fipePrice)
    .filter((ad) => !isListingPage(ad.url));

  const seen = new Set<string>();
  const perSource = new Map<string, number>();
  const fresh: (typeof offersTable.$inferInsert)[] = [];
  for (const ad of clean) {
    const url = canonicalUrl(ad.url);
    if (!url || seen.has(url)) continue;
    const cap = MAX_PER_SOURCE[ad.source] ?? 1;
    if ((perSource.get(ad.source) ?? 0) >= cap) continue;
    seen.add(url);
    perSource.set(ad.source, (perSource.get(ad.source) ?? 0) + 1);
    const details: OfferDetails = {
      version: ad.version,
      city: ad.city,
      state: ad.state,
      color: ad.color,
      fuel: ad.fuel,
      gearbox: ad.gearbox,
      seller: ad.seller,
      features: ad.features,
    };
    fresh.push({
      analysisId,
      title: ad.title,
      price: ad.price,
      url,
      source: ad.source,
      condition: ad.condition,
      mileageKm: ad.mileageKm,
      auction: ad.auction,
      promotion: ad.promotion,
      kind: "grounding",
      verified: true,
      photos: ad.photos?.length ? ad.photos : null,
      description: ad.description ?? null,
      year: ad.year ?? null,
      details: Object.values(details).some(Boolean) ? details : null,
      capturedAt: new Date(),
    });
  }

  const owned = await urlsOwnedElsewhere(
    analysisId,
    fresh.flatMap((offer) => (offer.url ? [offer.url] : [])),
  );
  const newOffers = fresh.filter((offer) => !offer.url || !owned.has(offer.url));

  const existing = await db()
    .select()
    .from(offersTable)
    .where(and(eq(offersTable.analysisId, analysisId), ne(offersTable.kind, "fipe")));
  // Só grounding das fontes visitadas é trocado; manual entra na mediana e fica.
  const removed = existing.filter(
    (o) => o.kind === "grounding" && o.source && (sources as string[]).includes(o.source),
  );
  const retained = existing.filter((o) => !removed.includes(o));
  const now = new Date();
  const all = [...newOffers, ...retained];
  const marketMedian = offerMedian(all, row.fipePrice) ?? row.fipePrice;
  const priceWatch = recordPriceWatch(row.meta?.priceWatch, existing, all, marketMedian, now);
  const prior = row.completeness;
  const missing = (prior?.missing ?? []).filter((m) => m !== "nenhuma oferta com URL");

  await db().transaction(async (tx) => {
    if (removed.length) {
      await tx.delete(offersTable).where(inArray(offersTable.id, removed.map((o) => o.id)));
    }
    if (newOffers.length) {
      // Índice único por URL: corrida entre duas análises não derruba a transação.
      await tx.insert(offersTable).values(newOffers).onConflictDoNothing();
    }
    await tx
      .update(analyses)
      .set({
        marketMedian,
        meta: priceWatchMeta(priceWatch),
        lastPriceCheckAt: now,
        status: row.status === "partial" && missing.length === 0 ? "complete" : row.status,
        completeness: {
          criteria: prior?.criteria ?? "—",
          offers: `${all.length}/${all.length}`,
          missing,
        },
        errorReason: missing.length ? missing.join("; ") : null,
      })
      .where(eq(analyses.id, analysisId));
    await tx.insert(runs).values({
      analysisId,
      provider: "extensao",
      status: "ok",
      detail: `${sources.join("/")} · ${newOffers.length} anúncio(s) · ${all.length} na mediana · ${brl(marketMedian)}`,
    });
  });

  // A extensão busca detalhes só dos anúncios recém-salvos (sem abrir abas).
  const detailCaps: Record<string, number> = {
    "olx.com.br": 6,
    "mobiauto.com.br": 3,
    "webmotors.com.br": 2,
    "napista.com.br": 6,
    "usadosbr.com": 4,
    "lugardecomprarcarro.com.br": 2,
    "autoparvi.com.br": 2,
    "carrosloja.com.br": 2,
    "seucarrope.com": 2,
    "fdveiculos.com.br": 2,
    "pbautomoveis.com.br": 2,
    "pernambucoautos.com.br": 2,
    "seminovos.localiza.com": 3,
    "carregados.com.br": 3,
  };
  const detailUrls: string[] = [];
  for (const offer of newOffers) {
    const source = offer.source ?? "";
    if (!offer.url || !DETAIL_SOURCES.includes(source)) continue;
    if ((detailCaps[source] ?? 0) <= 0) continue;
    detailCaps[source]--;
    detailUrls.push(offer.url);
    if (detailUrls.length >= 24) break;
  }

  return {
    analysisId,
    sources,
    offers: newOffers.length,
    total: all.length,
    marketMedian,
    detailUrls,
  };
}

function detailFields(detail: OfferDetail) {
  const fields: OfferDetail = {};
  for (const key of [
    "description",
    "photos",
    "photoCount",
    "year",
    "version",
    "city",
    "state",
    "color",
    "fuel",
    "gearbox",
    "seller",
    "power",
    "steering",
    "doors",
    "plateEnd",
    "gnv",
    "features",
    "sellerHighlights",
    "additionalInfo",
  ] as const) {
    const value = detail[key];
    if (value != null && (!Array.isArray(value) || value.length)) {
      Object.assign(fields, { [key]: value });
    }
  }
  return fields;
}

/** Apaga em todas as análises as ofertas grounding de uma URL fora do ar/de outra região. */
export async function removeDeadOffers(
  urls: string[],
  analysisId: number,
  reason = "fora do ar",
) {
  const targets = new Set(urls.map((url) => canonicalUrl(url)).filter(Boolean));
  if (!targets.size) return { removed: 0, analyses: [] as number[] };

  const existing = await db()
    .select()
    .from(offersTable)
    .where(ne(offersTable.kind, "fipe"));
  const beforeByAnalysis = new Map<number, (typeof existing)[number][]>();
  for (const offer of existing) {
    const list = beforeByAnalysis.get(offer.analysisId) ?? [];
    list.push(offer);
    beforeByAnalysis.set(offer.analysisId, list);
  }
  const removed = existing.filter(
    (offer) =>
      offer.kind === "grounding" &&
      offer.url &&
      targets.has(canonicalUrl(offer.url) ?? ""),
  );
  if (!removed.length) return { removed: 0, analyses: [] as number[] };

  const affected = [...new Set(removed.map((offer) => offer.analysisId))];
  await db()
    .delete(offersTable)
    .where(inArray(offersTable.id, removed.map((offer) => offer.id)));

  const analysisRows = await db()
    .select({ id: analyses.id, fipePrice: analyses.fipePrice, meta: analyses.meta })
    .from(analyses)
    .where(inArray(analyses.id, affected));
  const now = new Date();
  for (const row of analysisRows) {
    const all = await db()
      .select()
      .from(offersTable)
      .where(and(eq(offersTable.analysisId, row.id), ne(offersTable.kind, "fipe")));
    const marketMedian = offerMedian(all, row.fipePrice) ?? row.fipePrice;
    const priceWatch = recordPriceWatch(
      row.meta?.priceWatch,
      beforeByAnalysis.get(row.id) ?? [],
      all,
      marketMedian,
      now,
    );
    await db()
      .update(analyses)
      .set({
        marketMedian,
        meta: priceWatchMeta(priceWatch),
      })
      .where(eq(analyses.id, row.id));
  }

  await db().insert(runs).values({
    analysisId,
    provider: "extensao-limpeza",
    status: "ok",
    detail: `${removed.length} anúncio(s) removido(s) (${reason}) · ${affected.length} análise(s) recalculada(s)`,
  });
  return { removed: removed.length, analyses: affected };
}

/** Lotes `dead` da extensão: 404/410 ou região diferente de Pernambuco. */
export async function applyDeadPages(
  analysisId: number,
  pages: z.infer<typeof ingestSchema>["pages"],
) {
  const [analysis] = await db()
    .select({ id: analyses.id })
    .from(analyses)
    .where(eq(analyses.id, analysisId))
    .limit(1);
  if (!analysis) throw new Error("análise não encontrada");
  const result = await removeDeadOffers(
    pages.map((page) => page.url),
    analysisId,
    pages[0]?.reason || "fora do ar",
  );
  return { analysisId, ...result };
}

/** 2ª passagem: enriquece anúncios existentes; preço, mediana e manuais intactos. */
export async function applyDetailPages(
  analysisId: number,
  pages: z.infer<typeof ingestSchema>["pages"],
) {
  const [analysis] = await db()
    .select({ id: analyses.id })
    .from(analyses)
    .where(eq(analyses.id, analysisId))
    .limit(1);
  if (!analysis) throw new Error("análise não encontrada");

  const details = parseDetailPages(pages);
  const existing = await db()
    .select()
    .from(offersTable)
    .where(and(eq(offersTable.analysisId, analysisId), ne(offersTable.kind, "fipe")));
  const byUrl = new Map<string, (typeof existing)[number]>();
  for (const offer of existing) {
    const key = canonicalUrl(offer.url);
    if (key) byUrl.set(key, offer);
  }

  let enriched = 0;
  const outOfRegion: string[] = [];
  await db().transaction(async (tx) => {
    for (const { url, detail } of details) {
      const key = canonicalUrl(url);
      const offer = key ? byUrl.get(key) : null;
      if (!offer) continue;
      if (detail.state && !isPernambuco(detail.state) && key) {
        outOfRegion.push(key);
        continue;
      }
      const fields = detailFields(detail);
      // "Com manual" (do proprietário) já virou câmbio manual num detalhe da OLX.
      // Título com "Aut." prevalece: erro do anúncio não tira o carro da consulta.
      if (
        /^(?:manual|mec)/i.test(String(fields.gearbox ?? "")) &&
        /(?:^|[^a-z])(?:aut|auto|autom[aá]tic[oa]s?|cvt)(?:[^a-z]|$)/i.test(offer.title)
      ) {
        delete fields.gearbox;
      }
      if (!Object.keys(fields).length) continue;
      const merged: OfferDetails = {
        ...(offer.details ?? {}),
        schema: 2,
        detailAt: new Date().toISOString(),
      };
      for (const key of [
        "version",
        "photoCount",
        "city",
        "state",
        "color",
        "fuel",
        "gearbox",
        "seller",
        "power",
        "steering",
        "doors",
        "plateEnd",
        "gnv",
        "features",
        "sellerHighlights",
        "additionalInfo",
      ] as const) {
        if (fields[key] != null) Object.assign(merged, { [key]: fields[key] });
      }
      await tx
        .update(offersTable)
        .set({
          description: fields.description ?? offer.description,
          photos:
            fields.photos?.length && fields.photos.length >= (offer.photos?.length ?? 0)
              ? fields.photos
              : offer.photos,
          year: fields.year ?? offer.year,
          details: merged,
        })
        .where(eq(offersTable.id, offer.id));
      enriched++;
    }
    await tx.insert(runs).values({
      analysisId,
      provider: "extensao-detalhes",
      status: "ok",
      detail: `${details.length} página(s) lida(s) · ${enriched} anúncio(s) enriquecido(s)`,
    });
  });

  const cleanup = outOfRegion.length
    ? await removeDeadOffers(outOfRegion, analysisId, "outra região")
    : { removed: 0 };
  return { analysisId, enriched, pages: details.length, removed: cleanup.removed };
}
