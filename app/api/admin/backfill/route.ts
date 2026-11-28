import { and, eq, sql } from "drizzle-orm";
import { cronAuthorized } from "@/lib/cron";
import { db } from "@/lib/db";
import { gemini } from "@/lib/llm";
import { cleanDetails, extractJson, type CarDetails } from "@/lib/pure";
import { DETAILS_SCHEMA, detailsPrompt } from "@/lib/prompts";
import { analyses, cars } from "@/lib/schema";
import { webSearch } from "@/lib/search";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Backfill dos custos/uso das fichas antigas: 1 busca + 1 Gemini por carro.
 * Sem `mode=costs`, preenche o bloco inteiro; com ele, só completa revisão/IPVA
 * faltantes sem apagar o que a primeira passada já encontrou. Idempotente.
 */
async function backfill(request: Request) {
  if (!cronAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const costsPass = params.get("mode") === "costs";
  const limit = Math.min(Math.max(Number(params.get("limit")) || 3, 1), 8);
  const d = db();
  const missing = and(
    sql`${analyses.status} in ('complete', 'partial')`,
    sql`${analyses.meta}->${costsPass ? "detailsFilledAt" : "details"} is null`,
  );

  const rows = await d
    .select({ a: analyses, c: cars })
    .from(analyses)
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(missing)
    .orderBy(analyses.id)
    .limit(limit);

  const done: number[] = [];
  const failed: { id: number; error: string }[] = [];

  for (const { a, c } of rows) {
    try {
      const hits = await webSearch(
        costsPass
          ? `${c.brand} ${c.model} ${c.year} revisão 10.000 km valor tabela manutenção IPVA alíquota`
          : `${c.brand} ${c.model} ${c.year} consumo cidade estrada ipva revisão manutenção problemas defeitos`,
        6,
      );
      const g = await gemini(
        detailsPrompt({ brand: c.brand, model: c.model, year: c.year, fuel: c.fuel }, hits),
        DETAILS_SCHEMA,
        2000,
      );
      const found = cleanDetails(extractJson(g.text));
      // Sem evidência, grava {} para não repetir a busca para sempre.
      const previous = ((a.meta as { details?: CarDetails } | null)?.details ?? {}) as CarDetails;
      const details = costsPass
        ? (cleanDetails({
            consumo: previous.consumo,
            ipva: {
              percentual: previous.ipva?.percentual ?? found?.ipva?.percentual ?? null,
              valor: previous.ipva?.valor ?? found?.ipva?.valor ?? null,
              estado: previous.ipva?.estado ?? found?.ipva?.estado ?? null,
            },
            manutencao: {
              revisao: previous.manutencao?.revisao ?? found?.manutencao?.revisao ?? null,
              pecas: previous.manutencao?.pecas ?? found?.manutencao?.pecas ?? null,
              nota: previous.manutencao?.nota ?? found?.manutencao?.nota ?? null,
            },
            observacoes: previous.observacoes,
          }) ?? previous)
        : (found ?? {});
      await d
        .update(analyses)
        .set({
          meta: sql`coalesce(${analyses.meta}, '{}'::jsonb) || ${JSON.stringify({
            details,
            ...(costsPass ? { detailsFilledAt: new Date().toISOString() } : {}),
          })}::jsonb`,
        })
        .where(eq(analyses.id, a.id));
      done.push(a.id);
    } catch (err) {
      failed.push({ id: a.id, error: (err as Error).message.slice(0, 120) });
    }
  }

  const [{ n }] = await d
    .select({ n: sql<number>`count(*)::int` })
    .from(analyses)
    .where(missing);

  return Response.json({ processed: done.length, ids: done, failed, remaining: n });
}

export const GET = backfill;
export const POST = backfill;
