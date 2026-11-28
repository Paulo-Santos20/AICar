import { z } from "zod";
import { runAnalysis, type ProgressEvent } from "@/lib/analysis";
import { CRITERION_IDS } from "@/lib/ranking";

export const maxDuration = 60;

const Body = z.object({
  car: z.object({
    brand: z.string().min(1).max(80),
    model: z.string().min(1).max(140),
    year: z.coerce.number().int().min(1950).max(2100),
    version: z.string().max(140).nullish(),
    fuel: z.string().max(40).nullish(),
    fipeCode: z.string().max(20).nullish(),
  }),
  fipe: z
    .object({ brand: z.string(), model: z.string(), year: z.string() })
    .nullish(),
  budget: z.coerce.number().min(5000).max(5_000_000),
  weights: z
    .record(
      z.string().refine((id) => CRITERION_IDS.includes(id as (typeof CRITERION_IDS)[number])),
      z.number().min(0).max(100),
    )
    .optional(),
});

// ponytail: contador por instância, não compartilhado entre cold starts.
// Trocar por contagem no Neon/Redis se o app virar multiusuário de verdade.
const hits = new Map<string, number[]>();
function allow(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  if (recent.length >= 3) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!allow(ip)) {
    return Response.json({ error: "Muitas análises em 10 minutos" }, { status: 429 });
  }

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { error: "Dados inválidos", issues: parsed.error.issues.map((i) => i.message) },
      { status: 400 },
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ProgressEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        await runAnalysis(parsed.data, send);
      } catch (err) {
        send({ type: "error", message: (err as Error).message });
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
