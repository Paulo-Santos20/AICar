import { cronAuthorized } from "@/lib/cron";
import { runPriceChecks } from "@/lib/prices";

export const maxDuration = 60;

/** Chamado pelo GitHub Actions a cada hora: atualiza o preço de um carro. */
export async function POST(request: Request) {
  if (!cronAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  return Response.json(await runPriceChecks(1));
}
