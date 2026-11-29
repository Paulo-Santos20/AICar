"use client";

import { useMemo } from "react";
import Link from "next/link";
import { exportUrl } from "@/lib/export";
import { CRITERIA, DEFAULT_WEIGHTS, composite } from "@/lib/ranking";
import { brl } from "@/lib/format";
import { useWeights } from "./useWeights";

export type BoardRow = {
  id: number;
  brand: string;
  model: string;
  year: number;
  repeatCount: number;
  price: number | null;
  scores: Record<string, number>;
  dealPrice: number | null;
  dealDiscount: number | null;
};

export function RankingBoard({
  rows,
  initialWeights,
}: {
  rows: BoardRow[];
  initialWeights?: Record<string, number> | null;
}) {
  const [weights, setWeights] = useWeights(initialWeights);

  const ranked = useMemo(
    () =>
      rows
        .map((row) => ({ ...row, score: composite(row.scores, weights) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 30),
    [rows, weights],
  );

  const deals = useMemo(
    () =>
      rows
        .filter((row) => row.dealDiscount != null)
        .sort((a, b) => (b.dealDiscount ?? 0) - (a.dealDiscount ?? 0))
        .slice(0, 10),
    [rows],
  );

  const total = Object.values(weights).reduce((a, b) => a + b, 0);

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-8 lg:grid-cols-[260px_1fr]">
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <div className="flex items-baseline justify-between border-b border-paper-night/30 pb-2">
          <h2 className="font-mono text-[10px] uppercase tracking-[0.18em] text-paper-night/60">
            pesos
          </h2>
          <button
            type="button"
            onClick={() => setWeights({ ...DEFAULT_WEIGHTS })}
            className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper-night/60 underline hover:text-accent"
          >
            padrão
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {CRITERIA.map((criterion) => (
            <label key={criterion.id} className="block">
              <div className="flex items-baseline justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.1em]">
                <span className={weights[criterion.id] ? "" : "text-paper-night/40"}>
                  {criterion.label}
                </span>
                <span className="tabular-nums">{weights[criterion.id]}</span>
              </div>
              <input
                className="slider mt-1 w-full"
                type="range"
                min={0}
                max={40}
                step={5}
                value={weights[criterion.id]}
                onChange={(e) =>
                  setWeights((prev) => ({ ...prev, [criterion.id]: Number(e.target.value) }))
                }
              />
            </label>
          ))}
        </div>

        <p className="mt-6 border-t border-paper-night/20 pt-3 font-mono text-[9px] leading-relaxed text-paper-night/50">
          soma {total} · pesos mudam a média, não as notas. nota 0 = critério fora.
        </p>
      </aside>

      <section>
        {ranked.length === 0 ? (
          <p className="border border-dashed border-paper-night/30 px-6 py-16 text-center font-mono text-[11px] text-paper-night/60">
            nenhuma ficha para ranquear. analise um carro primeiro.
          </p>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3 border-b border-paper-night/20 pb-2">
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/50">
                top 30 · notas, justificativas, custos e ofertas
              </p>
              <a
                href={exportUrl({ scope: "ranking", top: 30, weights })}
                className="font-mono text-[9px] uppercase tracking-[0.14em] text-accent underline"
              >
                exportar csv
              </a>
            </div>
            {deals.length > 0 && (
              <section className="mb-8 border border-accent/50 p-4">
                <h2 className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
                  melhores ofertas agora
                </h2>
                <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-paper-night/50">
                  10% ou mais abaixo da FIPE · fora de leilão · com link e data
                </p>
                <ul className="mt-3 divide-y divide-paper-night/10">
                  {deals.map((row) => (
                    <li key={row.id} className="flex items-baseline justify-between gap-3 py-2">
                      <Link
                        href={`/analise/${row.id}`}
                        className="min-w-0 truncate font-mono text-[11px] hover:text-accent"
                      >
                        {row.brand} {row.model} {row.year}
                      </Link>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums">
                        {brl(row.dealPrice)}{" "}
                        <span className="text-accent">−{row.dealDiscount}%</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <ol>
            {ranked.map((row, i) => (
              <li
                key={row.id}
                className="rise flex items-center gap-4 border-b border-paper-night/15 py-4"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <span
                  className={`w-14 shrink-0 font-display text-5xl leading-none tabular-nums ${
                    i < 3 ? "text-paper-night" : "outline-num"
                  }`}
                >
                  {String(i + 1).padStart(2, "0")}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper-night/50">
                    {row.brand} · {row.year}
                  </p>
                  <Link
                    href={`/analise/${row.id}`}
                    className="block break-words font-display text-xl uppercase leading-tight hover:text-accent"
                  >
                    {row.model}
                  </Link>
                  {row.repeatCount > 1 && (
                    <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-paper-night/60">
                      ×{row.repeatCount} mesmo carro
                    </p>
                  )}
                  <div className="mt-2 h-[4px] w-full bg-paper-night/15">
                    <div
                      className="bar text-accent"
                      style={{ width: `${row.score * 10}%`, animationDelay: `${i * 60}ms` }}
                    />
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <p className="font-display text-2xl leading-none tabular-nums">
                    {row.score.toFixed(1)}
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-paper-night/60">{brl(row.price)}</p>
                </div>
              </li>
            ))}
          </ol>
          </>
        )}
      </section>
    </div>
  );
}
