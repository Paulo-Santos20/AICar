import { eq } from "drizzle-orm";
import { AiChat } from "@/components/AiChat";
import { CompareBoard, type CompareCar } from "@/components/CompareBoard";
import type { VerdictText } from "@/components/Verdict";
import { chatKey } from "@/lib/chat";
import { loadChatHistory } from "@/lib/chat-store";
import { db } from "@/lib/db";
import { cleanDetails } from "@/lib/pure";
import { analyzedCars, getAnalysis, groupAnalyzedCars } from "@/lib/queries";
import { cleanWeights } from "@/lib/ranking";
import { rankingState } from "@/lib/schema";
import { readVerdict } from "@/lib/verdict-store";

export const dynamic = "force-dynamic";

type Params = { a?: string | string[]; b?: string | string[] };

function one(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  const n = Number(raw);
  return raw && Number.isInteger(n) && n > 0 ? n : null;
}

function toCompare(row: NonNullable<Awaited<ReturnType<typeof getAnalysis>>>): CompareCar {
  const meta = (row.analysis.meta ?? {}) as {
    details?: unknown;
  };
  const details = cleanDetails(meta.details, { model: row.car.model, year: row.car.year });
  return {
    id: row.analysis.id,
    brand: row.car.brand,
    model: row.car.model,
    year: row.car.year,
    fuel: row.car.fuel,
    budget: row.analysis.budget,
    fipePrice: row.analysis.fipePrice,
    marketMedian: row.analysis.marketMedian,
    price: row.price,
    scores: row.scoreMap,
    rationale: Object.fromEntries(
      row.scores.map((s) => [
        s.criterion,
        {
          text: s.rationale ?? "",
          confidence:
            s.criterion === "consumo" ||
            (s.criterion === "manutencao" && details?.manutencao?.nota != null)
              ? "calculado"
              : (s.confidence ?? null),
        },
      ]),
    ),
    details,
    offers: row.offers.slice(0, 5).map((o) => ({
      title: o.title,
      price: o.price,
      url: o.url,
      source: o.source,
      capturedAt: o.capturedAt.toISOString(),
      condition: o.condition,
      mileageKm: o.mileageKm,
      auction: o.auction,
      promotion: o.promotion,
    })),
    createdAt: row.analysis.createdAt.toISOString(),
  };
}

export default async function ComparePage({ searchParams }: { searchParams: Promise<Params> }) {
  const { a, b } = await searchParams;
  const idA = one(a);
  const idB = one(b);

  let options: { id: number; label: string }[] = [];
  let pair: [CompareCar, CompareCar] | null = null;
  let verdict: VerdictText | null = null;
  let dbError: string | null = null;
  let weights = cleanWeights();

  try {
    const [state] = await db()
      .select({ weights: rankingState.weights })
      .from(rankingState)
      .where(eq(rankingState.id, 1))
      .limit(1);
    weights = cleanWeights(state?.weights ?? undefined);
    const rows = groupAnalyzedCars(await analyzedCars()).filter(
      (r) => r.analysis.status === "complete" || r.analysis.status === "partial",
    );
    options = rows.map((r) => ({
      id: r.analysis.id,
      label: `${r.car.brand} ${r.car.model} ${r.car.year}${
        r.repeatCount > 1 ? ` ×${r.repeatCount}` : ""
      }`,
    }));
  } catch (err) {
    dbError = (err as Error).message;
  }

  const allowed = new Set(options.map((o) => o.id));
  const validA = idA && allowed.has(idA) ? idA : null;
  const validB = idB && allowed.has(idB) ? idB : null;

  if (validA && validB && validA !== validB) {
    try {
      const [left, right] = await Promise.all([getAnalysis(validA), getAnalysis(validB)]);
      if (left && right) {
        pair = [toCompare(left), toCompare(right)];
        verdict = await readVerdict([left, right]);
      }
    } catch {
      pair = null;
      verdict = null;
    }
  }

  const key = pair ? chatKey("comparativo", pair.map((c) => c.id)) : null;
  const chat = key ? await loadChatHistory(key, "comparativo") : [];

  return (
    <div className="patio min-h-[calc(100dvh-8rem)] text-paper-night">
      <div className="mx-auto w-full max-w-6xl px-5 pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-paper-night/30 pb-3">
          <h1 className="font-display text-5xl uppercase leading-none tracking-tight">
            Comparativo
          </h1>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-paper-night/60">
            duas fichas · números e justificativas lado a lado
          </p>
        </div>

        {dbError && (
          <p className="mt-6 border border-accent/60 px-3 py-2 font-mono text-[11px] text-accent">
            banco indisponível: {dbError}
          </p>
        )}

        <CompareBoard
          options={options}
          selected={{ a: validA ? String(validA) : "", b: validB ? String(validB) : "" }}
          pair={pair}
          verdict={verdict}
          initialWeights={weights}
        />

        {pair && key && (
          <AiChat
            key={key}
            scope="comparativo"
            ids={pair.map((c) => c.id)}
            initial={chat}
            dark
          />
        )}
      </div>
    </div>
  );
}
