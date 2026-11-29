import { and, eq, inArray, sql } from "drizzle-orm";
import { cronAuthorized } from "@/lib/cron";
import { db } from "@/lib/db";
import { gemini } from "@/lib/llm";
import { cleanDetails, extractJson, type CarDetails } from "@/lib/pure";
import { DETAILS_SCHEMA, detailsPrompt } from "@/lib/prompts";
import { automaticCarFilter } from "@/lib/queries";
import { analyses, cars } from "@/lib/schema";
import { webSearch } from "@/lib/search";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Mode = "full" | "costs" | "consumo" | "desempenho";

/**
 * Backfill dos custos/uso das fichas: 1 busca + 1 Gemini por carro.
 * `mode=costs` completa revisão/IPVA; `mode=consumo` e `mode=desempenho` completam
 * só esse bloco nas fichas do ranking, sem apagar o que já existe. Idempotente.
 */
async function backfill(request: Request) {
  if (!cronAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const raw = params.get("mode");
  const mode: Mode =
    raw === "costs" || raw === "consumo" || raw === "desempenho" ? raw : "full";
  const limit = Math.min(Math.max(Number(params.get("limit")) || 3, 1), 8);
  const force = params.get("force") === "1";
  const offset = Math.max(Number(params.get("offset")) || 0, 0);
  const ids = (params.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const d = db();

  const ranking = and(sql`${analyses.status} in ('complete', 'partial')`, automaticCarFilter);
  const missingByMode =
    mode === "consumo"
      ? sql`${ranking} and ${analyses.meta}->'consumoFilledAt' is null and (${analyses.meta}->'details'->'consumo'->>'cidade' is null or ${analyses.meta}->'details'->'consumo'->>'fonte' is null)`
      : mode === "desempenho"
        ? sql`${ranking} and ${analyses.meta}->'desempenhoFilledAt' is null and (${analyses.meta}->'details'->'desempenho'->>'velocidadeMax' is null or ${analyses.meta}->'details'->'desempenho'->>'zeroA100' is null or ${analyses.meta}->'details'->'desempenho'->>'fonte' is null)`
        : mode === "costs"
          ? sql`${analyses.meta}->'detailsFilledAt' is null`
          : sql`${analyses.meta}->'details' is null`;
  // force=1 reescreve o bloco mesmo com marcador: usado para corrigir dados antigos.
  const missing = force ? ranking : missingByMode;
  const where = ids.length ? and(ranking, inArray(analyses.id, ids)) : missing;

  const rows = await d
    .select({ a: analyses, c: cars })
    .from(analyses)
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(where)
    .orderBy(analyses.id)
    .limit(limit)
    .offset(offset);

  const done: number[] = [];
  const failed: { id: number; error: string }[] = [];
  const marker =
    mode === "consumo"
      ? "consumoFilledAt"
      : mode === "desempenho"
        ? "desempenhoFilledAt"
        : mode === "costs"
          ? "detailsFilledAt"
          : null;

  for (const { a, c } of rows) {
    try {
      const automatic = "câmbio automático";
      const query =
        mode === "consumo"
          ? `${c.brand} ${c.model} ${c.year} ${c.fuel ?? ""} ${automatic} consumo cidade estrada gasolina Inmetro PBEV km/l ficha técnica`
          : mode === "desempenho"
            ? `${c.brand} ${c.model} ${c.year} ${automatic} ficha técnica potência cv torque Nm 0 a 100 segundos velocidade máxima km/h peso`
            : mode === "costs"
              ? `${c.brand} ${c.model} ${c.year} revisão 10.000 km valor tabela manutenção IPVA Pernambuco alíquota`
              : `${c.brand} ${c.model} ${c.year} consumo cidade estrada ipva revisão manutenção problemas defeitos`;
      const hits = await webSearch(query, 6);
      const g = await gemini(
        detailsPrompt(
          { brand: c.brand, model: c.model, year: c.year, fuel: c.fuel },
          hits,
          mode === "consumo" || mode === "desempenho" ? mode : "full",
          a.fipePrice,
        ),
        DETAILS_SCHEMA,
        2000,
      );
      const found =
        cleanDetails(extractJson(g.text), { model: c.model, year: c.year }) ?? {};
      const previous = ((a.meta as { details?: CarDetails } | null)?.details ?? {}) as CarDetails;

      let details: CarDetails;
      if (mode === "consumo") {
        details =
          cleanDetails({
            ...previous,
            consumo: force
              ? {
                  cidade: found.consumo?.cidade ?? null,
                  estrada: found.consumo?.estrada ?? null,
                  fonte: found.consumo?.fonte ?? null,
                }
              : {
                  cidade: found.consumo?.cidade ?? previous.consumo?.cidade ?? null,
                  estrada: found.consumo?.estrada ?? previous.consumo?.estrada ?? null,
                  fonte: found.consumo?.fonte ?? previous.consumo?.fonte ?? null,
                },
          }, { model: c.model, year: c.year }) ?? previous;
      } else if (mode === "desempenho") {
        details =
          cleanDetails({
            ...previous,
            desempenho: force
              ? {
                  motor: found.desempenho?.motor ?? null,
                  potencia: found.desempenho?.potencia ?? null,
                  torque: found.desempenho?.torque ?? null,
                  zeroA100: found.desempenho?.zeroA100 ?? null,
                  velocidadeMax: found.desempenho?.velocidadeMax ?? null,
                  peso: found.desempenho?.peso ?? null,
                  fonte: found.desempenho?.fonte ?? null,
                }
              : {
                  motor: found.desempenho?.motor ?? previous.desempenho?.motor ?? null,
                  potencia: found.desempenho?.potencia ?? previous.desempenho?.potencia ?? null,
                  torque: found.desempenho?.torque ?? previous.desempenho?.torque ?? null,
                  zeroA100: found.desempenho?.zeroA100 ?? previous.desempenho?.zeroA100 ?? null,
                  velocidadeMax:
                    found.desempenho?.velocidadeMax ?? previous.desempenho?.velocidadeMax ?? null,
                  peso: found.desempenho?.peso ?? previous.desempenho?.peso ?? null,
                  fonte: found.desempenho?.fonte ?? previous.desempenho?.fonte ?? null,
                },
          }, { model: c.model, year: c.year }) ?? previous;
      } else if (mode === "costs") {
        // Sem fonte, IPVA é PE 2,4% da FIPE — número determinístico, não chute da IA.
        const ipva =
          found.ipva?.valor != null
            ? found.ipva
            : previous.ipva?.valor != null
              ? previous.ipva
              : {
                  percentual: 2.4,
                  valor: a.fipePrice ? Math.round(a.fipePrice * 0.024) : null,
                  estado: "PE",
                };
        details =
          cleanDetails({
            consumo: previous.consumo,
            desempenho: previous.desempenho,
            ipva,
            manutencao: {
              revisao: previous.manutencao?.revisao ?? found.manutencao?.revisao ?? null,
              pecas: previous.manutencao?.pecas ?? found.manutencao?.pecas ?? null,
              nota: previous.manutencao?.nota ?? found.manutencao?.nota ?? null,
            },
            observacoes: found.observacoes ?? previous.observacoes,
          }, { model: c.model, year: c.year }) ?? previous;
      } else {
        details = found;
      }

      await d
        .update(analyses)
        .set({
          meta: sql`coalesce(${analyses.meta}, '{}'::jsonb) || ${JSON.stringify({
            details,
            ...(marker ? { [marker]: new Date().toISOString() } : {}),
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
    .innerJoin(cars, eq(analyses.carId, cars.id))
    .where(where);

  return Response.json({ mode, processed: done.length, ids: done, failed, remaining: n });
}

export const GET = backfill;
export const POST = backfill;
