import { RankingBoard, type BoardRow } from "@/components/RankingBoard";
import { familyName, shortCarName } from "@/lib/pure";
import { analyzedCars, groupAnalyzedCars } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function RankingPage() {
  let rows: BoardRow[] = [];
  try {
    rows = groupAnalyzedCars(await analyzedCars())
      .filter((row) => row.analysis.status === "complete" || row.analysis.status === "partial")
      .map((row) => ({
        id: row.analysis.id,
        brand: row.car.brand,
        model: row.repeatCount > 1 ? familyName(row.car.model) : shortCarName(row.car.model),
        year: row.car.year,
        repeatCount: row.repeatCount,
        price: row.price,
        checkedAt: (row.lastPriceAt ?? row.analysis.lastPriceCheckAt)?.toISOString() ?? null,
        scores: row.scores,
      }));
  } catch {
    rows = [];
  }

  return (
    <div className="patio min-h-[calc(100dvh-8rem)] text-paper-night">
      <div className="mx-auto w-full max-w-6xl px-5 pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-paper-night/30 pb-3">
          <h1 className="font-display text-5xl uppercase leading-none tracking-tight">Pátio</h1>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-paper-night/60">
            ranking de custo-benefício · {rows.length} fichas
          </p>
        </div>
      </div>
      <RankingBoard rows={rows} />
    </div>
  );
}
