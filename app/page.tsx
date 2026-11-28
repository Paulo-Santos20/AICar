import Link from "next/link";
import { addOffer } from "@/app/actions";
import { NewAnalysis } from "@/components/NewAnalysis";
import { Stamp, scoreTone, statusLabel, statusTone } from "@/components/Stamp";
import { brl, dateBR } from "@/lib/format";
import { completionPercent, familyName, MILEAGE_BANDS, OFFER_STATES, shortCarName } from "@/lib/pure";
import {
  analyzedCars,
  groupAnalyzedCars,
  type AnalyzedCar,
  type DisplayedAnalyzedCar,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function Home() {
  let rows: AnalyzedCar[] = [];
  let grouped: DisplayedAnalyzedCar[] = [];
  let dbError: string | null = null;
  try {
    rows = await analyzedCars();
    grouped = groupAnalyzedCars(rows);
  } catch (err) {
    dbError = (err as Error).message;
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-3">
        <h1 className="font-display text-5xl uppercase leading-none tracking-tight">Fichas</h1>
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-2">
          {rows.length} {rows.length === 1 ? "carro analisado" : "carros analisados"}
        </p>
      </div>

      <NewAnalysis
        analyzed={rows.map((r) => ({
          brand: r.car.brand,
          model: r.car.model,
          year: r.car.year,
        }))}
      />

      {rows.length > 0 && (
        <form
          action={addOffer}
          className="mt-2 flex flex-wrap items-end gap-2 border border-rule bg-[#fbf9f4] p-4"
        >
          <label className="min-w-[220px] flex-1">
            <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
              carro
            </span>
            <select name="analysisId" className="field" required>
              {rows.map((r) => (
                <option key={r.analysis.id} value={r.analysis.id}>
                  {r.car.brand} {r.car.model} · {r.car.year}
                </option>
              ))}
            </select>
          </label>
          <label className="w-32">
            <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
              preço R$
            </span>
            <input className="field" name="price" inputMode="numeric" placeholder="0" required />
          </label>
          <label className="min-w-[200px] flex-1">
            <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
              onde vi
            </span>
            <input className="field" name="title" placeholder="loja / site / cidade" required />
          </label>
          <label className="min-w-[180px] flex-1">
            <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
              kilometragem
            </span>
            <select className="field" name="mileageBand" defaultValue="">
              <option value="">km n/d</option>
              {MILEAGE_BANDS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-[130px] flex-1">
            <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
              estado
            </span>
            <select className="field" name="estado" defaultValue="">
              {OFFER_STATES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-[200px] flex-1">
            <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
              link (opcional)
            </span>
            <input className="field" name="url" placeholder="https://..." />
          </label>
          <button className="btn" type="submit">
            registrar preço
          </button>
        </form>
      )}

      {dbError && (
        <div className="border border-accent/60 bg-[#fbf9f4] p-6">
          <p className="font-display text-2xl uppercase leading-none text-accent">
            banco não configurado
          </p>
          <p className="mt-2 font-mono text-[11px] text-ink-2">{dbError}</p>
          <ol className="mt-4 space-y-1 font-mono text-[11px] text-ink">
            <li>1. crie um Postgres grátis em neon.tech e copie a connection string</li>
            <li>2. `DATABASE_URL=...` no arquivo .env</li>
            <li>3. `npm run db:push`</li>
            <li>4. reinicie `npm run dev`</li>
          </ol>
        </div>
      )}

      {!dbError && rows.length === 0 && (
        <div className="border border-dashed border-ink-2/40 px-6 py-16 text-center">
          <p className="font-display text-3xl uppercase leading-none text-ink-2">
            nenhuma ficha ainda
          </p>
          <p className="mx-auto mt-3 max-w-md font-mono text-[11px] leading-relaxed text-ink-2">
            Abra “nova análise”, escolha marca, modelo e ano na FIPE, defina o orçamento e
            mande rodar. Nada é analisado sem você pedir.
          </p>
        </div>
      )}

      {grouped.length > 0 && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {grouped.map((row, i) => (
            <div key={row.analysis.id}>
              <Link
                href={`/analise/${row.analysis.id}`}
                className="rise group flex flex-col border border-ink/70 bg-[#fbf9f4] p-5 transition-colors hover:border-ink hover:bg-white"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
                      {row.car.brand}
                    </p>
                    <h2 className="mt-1 line-clamp-2 font-display text-[22px] uppercase leading-[1.05]">
                      {row.repeatCount > 1 ? familyName(row.car.model) : shortCarName(row.car.model)}
                    </h2>
                    {row.repeatCount > 1 && (
                      <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-2">
                        ×{row.repeatCount} análises do mesmo carro
                      </p>
                    )}
                    <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-2">
                      {row.car.year} · {row.car.fuel ?? "—"}
                    </p>
                  </div>
                  <Stamp tone={scoreTone(row.composite)}>
                    {row.analysis.status === "complete" || row.analysis.status === "partial"
                      ? `${row.composite.toFixed(1)}/10`
                      : "—/10"}
                  </Stamp>
                </div>

                <div className="mt-6 flex items-end justify-between gap-3 border-t border-rule pt-3">
                  <div>
                    <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
                      preço considerado
                    </p>
                    <p className="font-display text-2xl leading-none">{brl(row.price)}</p>
                  </div>
                  <div className="text-right">
                    <Stamp tone={statusTone(row.analysis.status)} small>
                      {statusLabel(row.analysis.status)}
                    </Stamp>
                    <p className="mt-2 font-mono text-[9px] text-ink-2">
                      {dateBR(row.analysis.createdAt)}
                    </p>
                    <p className="mt-1 font-mono text-[9px] text-ink-2">
                      {completionPercent(row.analysis.completeness?.criteria) === null
                        ? "completude —"
                        : `completude ${completionPercent(row.analysis.completeness?.criteria)}%`}
                    </p>
                  </div>
                </div>
              </Link>
              {row.siblings.length > 0 && (
                <details className="border-x border-b border-ink/70 bg-[#fbf9f4] px-5 pb-4 font-mono text-[10px] text-ink-2">
                  <summary className="cursor-pointer">outras {row.siblings.length} fichas</summary>
                  <ul className="mt-2 space-y-1">
                    {row.siblings.map((s) => (
                      <li key={s.id}>
                        <Link href={`/analise/${s.id}`} className="underline hover:text-accent">
                          #{s.id} · {dateBR(s.createdAt)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
