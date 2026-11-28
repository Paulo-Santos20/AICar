import { AutoRefresh } from "@/components/AutoRefresh";
import { Stamp } from "@/components/Stamp";
import { dateBR, dateTimeBR, secondsAgo } from "@/lib/format";
import { keyHealth } from "@/lib/keys";
import { pendingQueue } from "@/lib/queue";
import { recentRuns, runningCount } from "@/lib/queries";
import type { KeySlot, Run } from "@/lib/schema";

export const dynamic = "force-dynamic";

type RunRow = { run: Run; car: { brand: string; model: string; year: number }; analysisId: number };

function cooldownLabel(until: Date | null) {
  if (!until) return "—";
  const left = Math.round((until.getTime() - Date.now()) / 1000);
  return left > 0 ? `cooldown ${left}s` : "livre";
}

function isCooling(until: Date | null) {
  return Boolean(until && until.getTime() > Date.now());
}

export default async function ExecutionPage() {
  let keys: KeySlot[] = [];
  let rows: RunRow[] = [];
  let running = 0;
  let queued: Awaited<ReturnType<typeof pendingQueue>> = [];
  let error: string | null = null;

  try {
    [keys, rows, running, queued] = await Promise.all([
      keyHealth(),
      recentRuns(60),
      runningCount(),
      pendingQueue(),
    ]);
  } catch (err) {
    error = (err as Error).message;
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-10">
      <AutoRefresh active={running > 0 || queued.length > 0} />

      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-3">
        <h1 className="font-display text-5xl uppercase leading-none tracking-tight">Execução</h1>
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-2">
          {running > 0 || queued.length > 0
            ? `${running} rodando · ${queued.length} na fila · atualiza a cada 5s`
            : "ocioso"}
        </p>
      </div>

      {error && (
        <p className="mt-6 border border-accent/60 px-3 py-2 font-mono text-[11px] text-accent">
          {error}
        </p>
      )}

      <section className="mt-8">
        <h2 className="font-display text-2xl uppercase leading-none">Fila agendada</h2>
        <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
          excesso de análises e falhas na checagem de preço voltam a tentar a cada 10 min
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full font-mono text-[11px]">
            <thead>
              <tr className="border-b border-ink text-left text-[9px] uppercase tracking-[0.16em] text-ink-2">
                <th className="py-2 pr-3 font-normal">carro</th>
                <th className="py-2 pr-3 font-normal">estado</th>
                <th className="py-2 font-normal">previsto para</th>
              </tr>
            </thead>
            <tbody>
              {queued.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-ink-2">
                    sem análises agendadas
                  </td>
                </tr>
              )}
              {queued.map((q) => (
                <tr key={q.id} className="border-b border-rule">
                  <td className="max-w-[260px] truncate py-2 pr-3">
                    {"analysisId" in q.payload
                      ? `preço · #${q.payload.analysisId} · tentativa ${q.attempts + 1}`
                      : `${q.payload.car.brand} ${q.payload.car.model} ${q.payload.car.year}`}
                  </td>
                  <td className="py-2 pr-3 uppercase tracking-[0.12em] text-warn">{q.status}</td>
                  <td className="py-2 text-ink-2">{dateTimeBR(q.scheduledAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="font-display text-2xl uppercase leading-none">Saúde das chaves</h2>
        <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
          a chave nunca aparece · só o slot e o rótulo do .env
        </p>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full font-mono text-[11px]">
            <thead>
              <tr className="border-b border-ink text-left text-[9px] uppercase tracking-[0.16em] text-ink-2">
                <th className="py-2 pr-3 font-normal">provedor</th>
                <th className="py-2 pr-3 font-normal">slot</th>
                <th className="py-2 pr-3 font-normal">rótulo</th>
                <th className="py-2 pr-3 text-right font-normal">chamadas</th>
                <th className="py-2 pr-3 text-right font-normal">falhas</th>
                <th className="py-2 pr-3 font-normal">estado</th>
                <th className="py-2 font-normal">último uso</th>
              </tr>
            </thead>
            <tbody>
              {keys.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-ink-2">
                    nenhuma chave registrada ainda — rode uma análise
                  </td>
                </tr>
              )}
              {keys.map((k) => {
                const cooling = isCooling(k.cooldownUntil);
                return (
                  <tr key={`${k.provider}-${k.slot}`} className="border-b border-rule">
                    <td className="py-2 pr-3 uppercase tracking-[0.14em]">{k.provider}</td>
                    <td className="py-2 pr-3">#{k.slot}</td>
                    <td className="py-2 pr-3">{k.label}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{k.calls}</td>
                    <td
                      className={`py-2 pr-3 text-right tabular-nums ${k.failures ? "text-accent" : ""}`}
                    >
                      {k.failures}
                    </td>
                    <td className="py-2 pr-3">
                      {cooling ? (
                        <Stamp tone="warn" small>
                          {cooldownLabel(k.cooldownUntil)}
                        </Stamp>
                      ) : (
                        <span className="text-verify">livre</span>
                      )}
                    </td>
                    <td className="py-2 text-ink-2">{secondsAgo(k.lastUsedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="font-display text-2xl uppercase leading-none">Chamadas recentes</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full font-mono text-[11px]">
            <thead>
              <tr className="border-b border-ink text-left text-[9px] uppercase tracking-[0.16em] text-ink-2">
                <th className="py-2 pr-3 font-normal">carro</th>
                <th className="py-2 pr-3 font-normal">provedor</th>
                <th className="py-2 pr-3 font-normal">chave</th>
                <th className="py-2 pr-3 font-normal">status</th>
                <th className="py-2 pr-3 text-right font-normal">latência</th>
                <th className="py-2 pr-3 text-right font-normal">tent.</th>
                <th className="py-2 pr-3 font-normal">motivo</th>
                <th className="py-2 font-normal">quando</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-ink-2">
                    sem chamadas registradas
                  </td>
                </tr>
              )}
              {rows.map(({ run, car }) => (
                <tr key={run.id} className="border-b border-rule">
                  <td className="max-w-[170px] truncate py-2 pr-3">
                    {car.brand} {car.model} {car.year}
                  </td>
                  <td className="py-2 pr-3 uppercase tracking-[0.14em]">{run.provider}</td>
                  <td className="py-2 pr-3">{run.keySlot ? `#${run.keySlot}` : "—"}</td>
                  <td className="py-2 pr-3">
                    <span
                      className={
                        run.status === "ok"
                          ? "text-verify"
                          : run.status === "failed"
                            ? "text-accent"
                            : "text-warn"
                      }
                    >
                      {run.status}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{run.latencyMs ?? "—"}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{run.attempts}</td>
                  <td className="max-w-[240px] truncate py-2 pr-3 text-ink-2">
                    {run.detail ?? run.errorCode ?? "—"}
                  </td>
                  <td className="py-2 text-ink-2">{dateBR(run.startedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
