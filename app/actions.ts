"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  isAuction,
  isPromotion,
  mileageBandFromKm,
  offerState,
  plausiblePrice,
} from "@/lib/pure";
import { offerMedian } from "@/lib/ranking";
import { analyses, offers } from "@/lib/schema";

export async function addOffer(formData: FormData) {
  const analysisId = Number(formData.get("analysisId"));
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
  const [exists] = await d
    .select({ id: analyses.id, fipe: analyses.fipePrice })
    .from(analyses)
    .where(eq(analyses.id, analysisId))
    .limit(1);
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
