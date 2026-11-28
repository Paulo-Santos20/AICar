"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  isAuction,
  matchCarLabel,
  isPromotion,
  mileageBandFromKm,
  offerState,
  plausiblePrice,
} from "@/lib/pure";
import { offerMedian } from "@/lib/ranking";
import { analyses, cars, offers } from "@/lib/schema";

export async function addOffer(formData: FormData) {
  let analysisId = Number(formData.get("analysisId"));
  const title = String(formData.get("title") ?? "").trim();
  const rawPrice = String(formData.get("price") ?? "");
  const rawUrl = String(formData.get("url") ?? "").trim();
  const rawKm = String(formData.get("mileageKm") ?? "").replace(/\D/g, "");
  const parsedKm = rawKm ? Number(rawKm) : null;
  const mileageKm =
    parsedKm != null && Number.isFinite(parsedKm) && parsedKm <= 999_999 ? parsedKm : null;
  const state = offerState(String(formData.get("estado") ?? ""));
  if (!analysisId || !title) return;

  const d = db();
  let exists: { id: number; fipe: number | null } | undefined;
  if (analysisId) {
    [exists] = await d
      .select({ id: analyses.id, fipe: analyses.fipePrice })
      .from(analyses)
      .where(eq(analyses.id, analysisId))
      .limit(1);
  } else {
    // Campo livre: aceita o rótulo da lista ou parte dele (marca/modelo/ano).
    const all = await d
      .select({
        id: analyses.id,
        fipe: analyses.fipePrice,
        brand: cars.brand,
        model: cars.model,
        year: cars.year,
      })
      .from(analyses)
      .innerJoin(cars, eq(analyses.carId, cars.id));
    const hit = matchCarLabel(all, String(formData.get("analysisId") ?? ""));
    if (hit) {
      analysisId = hit.id;
      exists = { id: hit.id, fipe: hit.fipe };
    }
  }
  if (!exists) return;

  const price = Number(rawPrice.replace(/[^\d,.]/g, "").replace(/\./g, "").replace(",", "."));
  if (!plausiblePrice(Number.isFinite(price) ? price : null, exists.fipe)) return;
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : null;

  await d.insert(offers).values({
    analysisId,
    title: title.slice(0, 180),
    price,
    url,
    source: "manual",
    kind: "manual",
    mileageKm,
    mileageBand: mileageBandFromKm(mileageKm),
    condition: state.condition,
    verified: Boolean(url),
    auction: isAuction(title) || state.auction,
    promotion: isPromotion(title),
  });

  const rows = await d
    .select({ price: offers.price, auction: offers.auction, kind: offers.kind })
    .from(offers)
    .where(eq(offers.analysisId, analysisId));
  await d
    .update(analyses)
    .set({ marketMedian: offerMedian(rows.filter((o) => o.kind !== "fipe"), exists.fipe) })
    .where(eq(analyses.id, analysisId));

  revalidatePath(`/analise/${analysisId}`);
  revalidatePath("/");
  revalidatePath("/ranking");
}
