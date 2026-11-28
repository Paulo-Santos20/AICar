import { cronAuthorized } from "@/lib/cron";
import { refreshRanking } from "@/lib/ranking-ai";

export const maxDuration = 60;

/** GitHub Actions: percorre os lotes em chamadas separadas, uma por vez. */
export async function POST(request: Request) {
  if (!cronAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  try {
    const raw = Number(new URL(request.url).searchParams.get("offset") ?? 0);
    const offset = Number.isInteger(raw) && raw >= 0 ? raw : 0;
    return Response.json(await refreshRanking(offset));
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502 });
  }
}
