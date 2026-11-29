import { after } from "next/server";
import { refreshRanking } from "@/lib/ranking-ai";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Responde na hora; os lotes rodam no servidor mesmo se o usuário sair da página. */
export async function POST() {
  after(async () => {
    try {
      let offset = 0;
      for (;;) {
        const result = await refreshRanking(offset);
        if (result.done || result.next == null) return;
        offset = result.next;
      }
    } catch (error) {
      console.error("ranking refresh:", error);
    }
  });
  return Response.json({ started: true });
}
