/** Ingestão do que a extensão coletou na IP do navegador do usuário. */
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { brl } from "./format";
import { canonicalUrl } from "./pure.ts";
import { offerMedian } from "./ranking";
import { cleanAds, isListingPage } from "./scrape.ts";
import { analyses, cars, offers as offersTable, runs } from "./schema";
import { ingestSchema, parseCollectedPages } from "./collectParsers.ts";

export { ingestSchema };

/** Token próprio da extensão: não depende de APP_PASSWORD nem de CRON_SECRET. */
export function collectorAuthorized(request: Request) {
  const token = process.env.COLLECTOR_TOKEN;
  return Boolean(token && request.headers.get("authorization") === `Bearer ${token}`);
}

const MAX_PER_SOURCE: Record<string, number> = {
  "olx.com.br": 4,
  "napista.com.br": 6,
  "webmotors.com.br": 1,
  "mobiauto.com.br": 4,
};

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
      capturedAt: new Date(),
    });
  }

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
  const all = [...fresh, ...retained];
  const marketMedian = offerMedian(all, row.fipePrice) ?? row.fipePrice;
  const prior = row.completeness;
  const missing = (prior?.missing ?? []).filter((m) => m !== "nenhuma oferta com URL");

  await db().transaction(async (tx) => {
    if (removed.length) {
      await tx.delete(offersTable).where(inArray(offersTable.id, removed.map((o) => o.id)));
    }
    if (fresh.length) await tx.insert(offersTable).values(fresh);
    await tx
      .update(analyses)
      .set({
        marketMedian,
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
      detail: `${sources.join("/")} · ${fresh.length} anúncio(s) · ${all.length} na mediana · ${brl(marketMedian)}`,
    });
  });

  return { analysisId, sources, offers: fresh.length, total: all.length, marketMedian };
}
