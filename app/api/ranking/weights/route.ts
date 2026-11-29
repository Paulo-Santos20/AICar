import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { cleanWeights } from "@/lib/ranking";
import { rankingState } from "@/lib/schema";

export const dynamic = "force-dynamic";

/** Pesos do ranking ficam na linha única (id=1) e valem para qualquer navegador. */
export async function GET() {
  const [row] = await db()
    .select({ weights: rankingState.weights })
    .from(rankingState)
    .where(eq(rankingState.id, 1))
    .limit(1);
  return Response.json({ weights: cleanWeights(row?.weights ?? undefined) });
}

export async function PUT(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { weights?: Record<string, number> };
  const weights = cleanWeights(body.weights);
  await db()
    .insert(rankingState)
    .values({ id: 1, weights })
    .onConflictDoUpdate({ target: rankingState.id, set: { weights } });
  return Response.json({ weights });
}
