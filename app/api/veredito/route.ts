import type { ChatRow } from "@/lib/chat";
import { RATE_WINDOW_MS } from "@/lib/pure";
import { getAnalysis } from "@/lib/queries";
import { generateVerdict, readVerdict, saveVerdict } from "@/lib/verdict-store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// ponytail: contador por instância; o cache por par já evita gasto repetido.
const hits = new Map<string, number[]>();
function allow(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= 6) return false;
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!allow(ip)) {
    return Response.json(
      { error: "Muitos vereditos. Tente de novo em 10 minutos." },
      { status: 429 },
    );
  }

  const body = await request.json().catch(() => null);
  const a = Number((body as { a?: unknown } | null)?.a);
  const b = Number((body as { b?: unknown } | null)?.b);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a <= 0 || b <= 0 || a === b) {
    return Response.json({ error: "Duas fichas distintas são obrigatórias." }, { status: 400 });
  }

  const [left, right] = await Promise.all([getAnalysis(a), getAnalysis(b)]);
  if (!left || !right) {
    return Response.json({ error: "Ficha não encontrada." }, { status: 404 });
  }
  const rows = [left, right] as ChatRow[];

  const cached = await readVerdict(rows);
  if (cached) return Response.json({ ...cached, cached: true });

  const verdict = await generateVerdict(rows);
  await saveVerdict(rows, verdict);
  return Response.json({ ...verdict, cached: false });
}
