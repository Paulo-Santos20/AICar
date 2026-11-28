import Link from "next/link";
import { NewAnalysis } from "@/components/NewAnalysis";
import { Stamp, scoreTone, statusLabel, statusTone } from "@/components/Stamp";
import { brl, dateBR } from "@/lib/format";
import { analyzedCars, type AnalyzedCar } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function Home() {
  let rows: AnalyzedCar[] = [];
  let dbError: string | null = null;
  try {
    rows = await analyzedCars();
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

      {rows.length > 0 && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((row, i) => (
            <Link
              key={row.analysis.id}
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
                    {row.car.model}
                  </h2>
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
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
