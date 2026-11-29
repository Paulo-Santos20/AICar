import { eq } from "drizzle-orm";
import { RefreshRanking } from "@/components/RefreshRanking";
import { RankingBoard, type BoardRow } from "@/components/RankingBoard";
import { db } from "@/lib/db";
import { dateTimeBR } from "@/lib/format";
import { analyzedCars, bestDeals, groupAnalyzedCars } from "@/lib/queries";
import { cleanWeights } from "@/lib/ranking";
import { rankingState } from "@/lib/schema";

export const dynamic = "force-dynamic";

export default async function RankingPage() {
  let rows: BoardRow[] = [];
  let updatedAt: Date | null = null;
  let weights = cleanWeights();
  try {
    const [state] = await db().select().from(rankingState).where(eq(rankingState.id, 1)).limit(1);
    updatedAt = state?.updatedAt ?? null;
    weights = cleanWeights(state?.weights ?? undefined);
    rows = groupAnalyzedCars(await analyzedCars(), true)
      .filter((row) => row.analysis.status === "complete" || row.analysis.status === "partial")
      .map((row) => ({
        id: row.analysis.id,
        brand: row.car.brand,
        model: row.car.model,
        year: row.car.year,
        repeatCount: row.repeatCount,
        price: row.price,
        scores: row.scores,
        dealPrice: null,
        dealDiscount: null,
      }));
    const deals = await bestDeals(rows.map((row) => row.id));
    rows = rows.map((row) => ({
      ...row,
      dealPrice: deals.get(row.id)?.price ?? null,
      dealDiscount: deals.get(row.id)?.discount ?? null,
    }));
  } catch {
    rows = [];
  }

  return (
    <div className="patio min-h-[calc(100dvh-8rem)] text-paper-night">
      <div className="mx-auto w-full max-w-6xl px-5 pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-paper-night/30 pb-3">
          <div>
            <h1 className="font-display text-5xl uppercase leading-none tracking-tight">Pátio</h1>
            <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.18em] text-paper-night/60">
              ranking de custo-benefício · {rows.length} fichas · atualizado{" "}
              {updatedAt ? dateTimeBR(updatedAt) : "ainda nunca"}
            </p>
          </div>
          <RefreshRanking />
        </div>
      </div>
      <RankingBoard rows={rows} initialWeights={weights} />
    </div>
  );
}
