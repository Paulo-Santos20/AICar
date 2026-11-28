import { cronAuthorized } from "@/lib/cron";
import { processPriceRetries } from "@/lib/prices";
import { processQueue } from "@/lib/queue";

export const maxDuration = 60;

/** Chamado pelo GitHub Actions a cada 10 min. Sem secret, endpoint fechado. */
export async function POST(request: Request) {
  if (!cronAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  const [queue, retries] = await Promise.all([processQueue(3), processPriceRetries(3)]);
  return Response.json({ ...queue, retries });
}
