import { processQueue } from "@/lib/queue";

export const maxDuration = 60;

/** Chamado pelo GitHub Actions a cada 10 min. Sem secret, endpoint fechado. */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  return Response.json(await processQueue(3));
}
