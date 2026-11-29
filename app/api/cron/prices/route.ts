import { cronAuthorized } from "@/lib/cron";
import { processPriceRetries, runPriceChecks } from "@/lib/prices";

export const maxDuration = 60;

/** Chamado pelo GitHub Actions a cada hora: atualiza o preço de um lote de carros. */
export async function POST(request: Request) {
  if (!cronAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  const batch = Math.min(Math.max(Number(process.env.PRICE_BATCH) || 3, 1), 8);
  const [prices, retries] = await Promise.all([
    runPriceChecks(batch),
    // Rede de segurança: a fila de retry também drena no cron de 10 min.
    processPriceRetries(1),
  ]);
  return Response.json({ ...prices, retries });
}
