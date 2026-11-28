import { refreshRanking } from "@/lib/ranking-ai";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Botão "atualizar agora": protegido por APP_PASSWORD no proxy, quando ativo. */
export async function POST() {
  try {
    return Response.json(await refreshRanking());
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502 });
  }
}
