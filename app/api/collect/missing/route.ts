import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { collectorAuthorized, DETAIL_SOURCES } from "@/lib/collect";
import { db } from "@/lib/db";
import { focusCarFilter } from "@/lib/queries";
import { analyses, cars, offers } from "@/lib/schema";

export const dynamic = "force-dynamic";

/** Fila de anúncios com foto/descrição incompletas, para a extensão buscar em segundo plano. */
export async function GET(request: Request) {
  if (!collectorAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }

  const where = and(
    focusCarFilter,
    ne(offers.kind, "fipe"),
    inArray(offers.source, DETAIL_SOURCES),
    sql`${offers.url} is not null`,
    or(
      // Foto e descrição vazias só justificam retry se o detalhe ainda não foi
      // buscado: anúncio 410 e Napista sem descrição não têm nada a acrescentar.
      and(
        or(
          isNull(offers.photos),
          sql`jsonb_array_length(${offers.photos}) = 0`,
          isNull(offers.description),
          sql`length(btrim(${offers.description})) = 0`,
        ),
        sql`${offers.details}->>'detailAt' is null`,
      ),
      isNull(offers.details),
      sql`${offers.details}->>'schema' is null`,
      sql`coalesce((${offers.details}->>'photoCount')::int, 0) > coalesce(jsonb_array_length(${offers.photos}), 0)`,
      sql`${offers.details}->>'schema' = '2' and ${offers.details}->>'detailAt' is null`,
    ),
  );

  const [rows, counted] = await Promise.all([
    db()
      .select({ analysisId: offers.analysisId, url: offers.url, source: offers.source })
      .from(offers)
      .innerJoin(analyses, eq(offers.analysisId, analyses.id))
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(where)
      .orderBy(desc(offers.capturedAt))
      .limit(96),
    db()
      .select({ total: sql<number>`count(*)::int` })
      .from(offers)
      .innerJoin(analyses, eq(offers.analysisId, analyses.id))
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(where),
  ]);

  const groups = new Map<number, { analysisId: number; urls: { url: string; source: string }[] }>();
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.url || seen.has(row.url)) continue;
    const group = groups.get(row.analysisId) ?? { analysisId: row.analysisId, urls: [] };
    if (group.urls.length >= 12) continue;
    seen.add(row.url);
    group.urls.push({ url: row.url, source: row.source ?? "" });
    groups.set(row.analysisId, group);
    if (groups.size >= 8) break;
  }

  return Response.json({ groups: [...groups.values()], pending: Number(counted[0]?.total ?? 0) });
}
