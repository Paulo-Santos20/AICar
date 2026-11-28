"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { median } from "@/lib/ranking";
import { analyses, offers } from "@/lib/schema";

export async function addOffer(formData: FormData) {
  const analysisId = Number(formData.get("analysisId"));
  const title = String(formData.get("title") ?? "").trim();
  const rawPrice = String(formData.get("price") ?? "");
  const rawUrl = String(formData.get("url") ?? "").trim();
  if (!analysisId || !title) return;

  const d = db();
  const [exists] = await d
    .select({ id: analyses.id })
    .from(analyses)
    .where(eq(analyses.id, analysisId))
    .limit(1);
  if (!exists) return;

  const price = Number(rawPrice.replace(/[^\d,.]/g, "").replace(/\./g, "").replace(",", "."));
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : null;

  await d.insert(offers).values({
    analysisId,
    title: title.slice(0, 180),
    price: Number.isFinite(price) && price > 0 ? price : null,
    url,
    source: "manual",
    kind: "manual",
    verified: Boolean(url),
  });

  const verified = await d
    .select()
    .from(offers)
    .where(and(eq(offers.analysisId, analysisId), eq(offers.verified, true)));
  const prices = verified
    .filter((o) => o.kind !== "fipe" && typeof o.price === "number")
    .map((o) => o.price as number);
  await d.update(analyses).set({ marketMedian: median(prices) }).where(eq(analyses.id, analysisId));

  revalidatePath(`/analise/${analysisId}`);
  revalidatePath("/");
  revalidatePath("/ranking");
}
