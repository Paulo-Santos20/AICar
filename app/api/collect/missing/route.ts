import { and, desc, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { collectorAuthorized } from "@/lib/collect";
import { db } from "@/lib/db";
import { offers } from "@/lib/schema";

export const dynamic = "force-dynamic";

const SOURCES = ["olx.com.br", "webmotors.com.br", "mobiauto.com.br"];

/** Anúncios antigos sem foto, para a extensão buscar o detalhe em segundo plano. */
export async function GET(request: Request) {
  if (!collectorAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }

  const rows = await db()
    .select({ analysisId: offers.analysisId, url: offers.url, source: offers.source })
    .from(offers)
    .where(
      and(
        ne(offers.kind, "fipe"),
        inArray(offers.source, SOURCES),
        sql`${offers.url} is not null`,
        or(
          isNull(offers.photos),
          sql`jsonb_array_length(${offers.photos}) = 0`,
          isNull(offers.description),
          sql`length(btrim(${offers.description})) = 0`,
          isNull(offers.details),
          sql`${offers.details}->>'schema' is null`,
        ),
      ),
    )
    .orderBy(desc(offers.capturedAt))
    .limit(48);

  const groups = new Map<number, { analysisId: number; urls: { url: string; source: string }[] }>();
  for (const row of rows) {
    if (!row.url) continue;
    const group = groups.get(row.analysisId) ?? { analysisId: row.analysisId, urls: [] };
    if (group.urls.length >= 6) continue;
    group.urls.push({ url: row.url, source: row.source ?? "" });
    groups.set(row.analysisId, group);
    if (groups.size >= 2) break;
  }

  return Response.json({ groups: [...groups.values()] });
}
