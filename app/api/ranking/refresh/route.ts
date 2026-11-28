import { refreshRanking } from "@/lib/ranking-ai";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Botão "atualizar agora": um lote por chamada, para caber no timeout. */
export async function POST(request: Request) {
  try {
    const raw = Number(new URL(request.url).searchParams.get("offset") ?? 0);
    const offset = Number.isInteger(raw) && raw >= 0 ? raw : 0;
    return Response.json(await refreshRanking(offset));
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502 });
  }
}
