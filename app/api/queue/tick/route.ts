import { processPriceRetries } from "@/lib/prices";
import { processQueue } from "@/lib/queue";

export const maxDuration = 60;

/**
 * Rede de segurança do cron: o agendador do GitHub pode atrasar ou pular
 * execuções, então quem abre o app drena um item vencido da fila.
 * SKIP LOCKED garante que não duplica job com o cron.
 */
export async function POST() {
  const [queue, retries] = await Promise.all([processQueue(1), processPriceRetries(1)]);
  return Response.json({ ...queue, retries });
}
