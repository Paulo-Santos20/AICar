import { applyCollectedPages, collectorAuthorized, ingestSchema } from "@/lib/collect";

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
  try {
    return Response.json(await applyCollectedPages(parsed.data.analysisId, parsed.data.pages));
  } catch (err) {
    return Response.json({ error: (err as Error).message.slice(0, 300) }, { status: 500 });
  }
}
