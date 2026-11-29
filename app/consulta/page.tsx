import { desc, eq, ne } from "drizzle-orm";
import { ConsultaBoard, type ConsultaRow } from "@/components/ConsultaBoard";
import { db } from "@/lib/db";
import { dateTimeBR } from "@/lib/format";
import { analyses, cars, offers } from "@/lib/schema";

export const dynamic = "force-dynamic";

/** Snapshot do banco: a página nunca raspa sites nem abre abas. */
export default async function ConsultaPage() {
  const [offerRows, carRows] = await Promise.all([
    db()
      .select({
        id: offers.id,
        title: offers.title,
        price: offers.price,
        url: offers.url,
        source: offers.source,
        kind: offers.kind,
        mileageKm: offers.mileageKm,
        auction: offers.auction,
        promotion: offers.promotion,
        capturedAt: offers.capturedAt,
        photos: offers.photos,
        description: offers.description,
        year: offers.year,
        details: offers.details,
        brand: cars.brand,
        model: cars.model,
        carYear: cars.year,
        fipePrice: analyses.fipePrice,
      })
      .from(offers)
      .innerJoin(analyses, eq(offers.analysisId, analyses.id))
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(ne(offers.kind, "fipe"))
      .orderBy(desc(offers.capturedAt))
      .limit(3000),
    db()
      .select({ brand: cars.brand, model: cars.model, year: cars.year })
      .from(cars)
      .orderBy(cars.brand, cars.model, cars.year),
  ]);

  const rows: ConsultaRow[] = offerRows.map((row) => ({
    ...row,
    capturedLabel: dateTimeBR(row.capturedAt),
  }));
  const seen = new Set<string>();
  const carOptions = carRows.flatMap((car) => {
    const key = `${car.brand}|${car.model}|${car.year}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ key, label: `${car.brand} ${car.model} ${car.year}` }];
  });

  return (
    <ConsultaBoard
      rows={rows}
      cars={carOptions}
      updatedLabel={rows[0]?.capturedLabel ?? "—"}
    />
  );
}
