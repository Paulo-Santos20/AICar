import { eq, sql } from "drizzle-orm";
import { collectorAuthorized } from "@/lib/collect";
import { db } from "@/lib/db";
import { carFamily } from "@/lib/pure";
import { analyses, cars } from "@/lib/schema";

export const dynamic = "force-dynamic";

/** Carros já analisados, para a extensão escolher o lote da hora. */
export async function GET(request: Request) {
  if (!collectorAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  const rows = await db()
    .select({ a: analyses, c: cars })
    .from(analyses)
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(sql`${analyses.status} in ('complete', 'partial')`)
    .orderBy(sql`${analyses.lastPriceCheckAt} nulls first`, analyses.id);

  return Response.json({
    cars: rows.map(({ a, c }) => ({
      id: a.id,
      brand: c.brand,
      model: c.model,
      version: c.version,
      year: c.year,
      family: carFamily(null, c.model),
      fipePrice: a.fipePrice,
    })),
  });
}
