import { z } from "zod";
import { runAnalysis, type ProgressEvent } from "@/lib/analysis";
import { enqueue } from "@/lib/queue";
import { isAutomaticCar, RATE_MAX, RATE_WINDOW_MS, rateWindow } from "@/lib/pure";
import { CRITERION_IDS } from "@/lib/ranking";

export const maxDuration = 60;
const MAX_CARS = RATE_MAX;

const Car = z.object({
  brand: z.string().min(1).max(80),
  model: z.string().min(1).max(140),
  year: z.coerce.number().int().min(1950).max(2100),
  version: z.string().max(140).nullish(),
  fuel: z.string().max(40).nullish(),
  fipeCode: z.string().max(20).nullish(),
  fipe: z.object({ brand: z.string(), model: z.string(), year: z.string() }).nullish(),
});

const Body = z.object({
  cars: z.array(Car).min(1).max(MAX_CARS),
  budget: z.coerce.number().min(5000).max(5_000_000),
  weights: z
    .record(
      z.string().refine((id) => CRITERION_IDS.includes(id as (typeof CRITERION_IDS)[number])),
      z.number().min(0).max(100),
    )
    .optional(),
});

type StreamEvent =
  | (ProgressEvent & { carIndex: number })
  | { type: "queued"; carIndex: number; queueId: number; scheduledAt: string }
  | { type: "done"; analysisIds: number[]; queuedIds: number[] }
  | { type: "error"; message: string; carIndex?: number };

// ponytail: contador por instância, não compartilhado entre cold starts.
// Trocar por contagem no Neon/Redis se o app virar multiusuário de verdade.
const hits = new Map<string, number[]>();
function allow(ip: string) {
  const now = Date.now();
  const { recent, allowed } = rateWindow(hits.get(ip) ?? [], 1, now);
  recent.push(now); // agendado também conta como análise pedida
  hits.set(ip, recent);
  return allowed;
}

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { error: "Dados inválidos", issues: parsed.error.issues.map((i) => i.message) },
      { status: 400 },
    );
  }

  if (parsed.data.cars.some((car) => !isAutomaticCar(car.model, car.fipeCode))) {
    return Response.json({ error: "somente carros automáticos" }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: StreamEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      const ids: number[] = [];
      const queuedIds: number[] = [];

      const jobs = parsed.data.cars.map((job) => ({
        car: job,
        fipe: job.fipe,
        budget: parsed.data.budget,
        weights: parsed.data.weights,
      }));

      try {
        // Sem slot agora? Enfileira e avisa o cliente em vez de devolver 429.
        // Em paralelo, cada análise aluga sua própria chave por provedor.
        const results = await Promise.allSettled(
          jobs.map(async (input, i) => {
            if (!allow(ip)) {
              const queueId = await enqueue(ip, input);
              queuedIds[i] = queueId;
              send({
                type: "queued",
                carIndex: i,
                queueId,
                scheduledAt: new Date(Date.now() + RATE_WINDOW_MS).toISOString(),
              });
              return;
            }
            await runAnalysis(input, (event) => {
              if (event.type === "done") {
                ids[i] = event.analysisId;
                return;
              }
              send({ ...event, carIndex: i });
            });
          }),
        );
        results.forEach((r, i) => {
          if (r.status === "rejected") {
            send({
              type: "error",
              carIndex: i,
              message: (r.reason as Error)?.message ?? "análise falhou",
            });
          }
        });
        send({ type: "done", analysisIds: ids.filter((id) => id > 0), queuedIds: queuedIds.filter(Boolean) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
}
