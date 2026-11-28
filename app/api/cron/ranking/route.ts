import { cronAuthorized } from "@/lib/cron";
import { refreshRanking } from "@/lib/ranking-ai";

export const maxDuration = 60;

/** GitHub Actions: ranking recalculado a cada 2 horas. */
export async function POST(request: Request) {
  if (!cronAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  try {
    return Response.json(await refreshRanking());
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502 });
  }
}
