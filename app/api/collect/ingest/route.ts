import { and, eq } from "drizzle-orm";
import {
  applyCollectedPages,
  applyDeadPages,
  applyDetailPages,
  collectorAuthorized,
  ingestSchema,
} from "@/lib/collect";
import { db } from "@/lib/db";
import { automaticCarFilter } from "@/lib/queries";
import { analyses, cars } from "@/lib/schema";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Recebe HTML/JSON bruto coletado na IP do usuário; nunca recebe chaves de API. */
export async function POST(request: Request) {
  if (!collectorAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const parsed = ingestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Payload inválido" }, { status: 400 });
  }
  const { analysisId, pages } = parsed.data;
  const [allowed] = await db()
    .select({ id: analyses.id })
    .from(analyses)
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(and(eq(analyses.id, analysisId), automaticCarFilter))
    .limit(1);
  if (!allowed) return Response.json({ error: "somente carros automáticos" }, { status: 400 });
  const types = new Set(pages.map((page) => page.type ?? "search"));
  if (types.size > 1) {
    return Response.json({ error: "Busca e detalhe não podem vir juntos" }, { status: 400 });
  }
  try {
    const result = types.has("dead")
      ? await applyDeadPages(analysisId, pages)
      : types.has("detail")
        ? await applyDetailPages(analysisId, pages)
        : await applyCollectedPages(analysisId, pages);
    return Response.json(result);
  } catch (err) {
    return Response.json({ error: (err as Error).message.slice(0, 300) }, { status: 500 });
  }
}
