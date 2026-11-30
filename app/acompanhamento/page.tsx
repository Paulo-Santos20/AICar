import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Stamp } from "@/components/Stamp";
import { brl, dateBR, dateTimeBR, secondsAgo } from "@/lib/format";
import { keyHealth } from "@/lib/keys";
import {
  listPriceWatch,
  parsePriceWatchParams,
  type PriceWatchParams,
} from "@/lib/priceWatch";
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

type PageParams = Record<string, string | string[] | undefined>;

export default async function ExecutionPage({
  searchParams,
}: {
  searchParams: Promise<PageParams>;
}) {
  const params = parsePriceWatchParams(await searchParams);
  const href = (patch: Partial<PriceWatchParams>, keepPage = false) => {
    const next = { ...params, ...patch };
    if (!keepPage) next.page = 1;
    const query = new URLSearchParams();
    if (next.view !== "todos") query.set("view", next.view);
    if (next.carro) query.set("carro", next.carro);
    if (next.modelo) query.set("modelo", next.modelo);
    if (next.valor) query.set("valor", String(next.valor));
    if (next.page > 1) query.set("page", String(next.page));
    if (next.analysisId) query.set("id", String(next.analysisId));
    const suffix = query.toString();
    return `/acompanhamento${suffix ? `?${suffix}` : ""}`;
  };
  let keys: KeySlot[] = [];
  let rows: RunRow[] = [];
  let running = 0;
  let queued: Awaited<ReturnType<typeof pendingQueue>> = [];
  let watch: Awaited<ReturnType<typeof listPriceWatch>> = {
    cars: [],
    detail: null,
    total: 0,
    page: 1,
    pages: 1,
    perPage: 10,
    counts: { todos: 0, sumidos: 0, abaixo: 0 },
    brands: [],
    models: [],
  };
  let error: string | null = null;

  try {
    [keys, rows, running, queued, watch] = await Promise.all([
      keyHealth(),
      recentRuns(60),
      runningCount(),
      pendingQueue(),
      listPriceWatch(params),
    ]);
  } catch (err) {
    error = (err as Error).message;
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-10">
      <AutoRefresh active={running > 0 || queued.length > 0} />

      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-3">
        <h1 className="font-display text-5xl uppercase leading-none tracking-tight">Acompanhamento</h1>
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
        <div className="grid gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
          <aside className="h-fit border border-rule p-4">
            <h2 className="font-display text-xl uppercase leading-none">Filtros</h2>
            <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
              10 carros por página · GET, sem JavaScript
            </p>
            <form action="/acompanhamento" method="get" className="mt-4 space-y-3">
              <div>
                <label className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
                  estado
                  <select name="view" defaultValue={params.view} className="field mt-1">
                    <option value="todos">todos ({watch.counts.todos})</option>
                    <option value="sumidos">sumidos ({watch.counts.sumidos})</option>
                    <option value="abaixo">abaixo da mediana ({watch.counts.abaixo})</option>
                  </select>
                </label>
              </div>
              <div>
                <label className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
                  carro
                  <select name="carro" defaultValue={params.carro} className="field mt-1">
                    <option value="">todos</option>
                    {watch.brands.map((brand) => (
                      <option key={brand} value={brand}>
                        {brand}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <label className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
                  modelo
                  <select name="modelo" defaultValue={params.modelo} className="field mt-1">
                    <option value="">todos</option>
                    {watch.models.map((model) => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <label className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
                  valor até (R$)
                  <input
                    name="valor"
                    type="number"
                    min="0"
                    step="1000"
                    defaultValue={params.valor ?? ""}
                    placeholder="sem limite"
                    className="field mt-1"
                  />
                </label>
              </div>
              <button type="submit" className="btn w-full">
                filtrar
              </button>
            </form>
            <Link
              href={href({
                view: "todos",
                carro: "",
                modelo: "",
                valor: null,
                analysisId: null,
              })}
              className="mt-3 block font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2 underline"
            >
              limpar filtros
            </Link>
          </aside>

          <div>
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink pb-3">
              <div>
                <h2 className="font-display text-2xl uppercase leading-none">
                  Acompanhamento de preço
                </h2>
                <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
                  {watch.total} carros · menor preço capturado ou FIPE · página {watch.page} de{" "}
                  {watch.pages}
                </p>
              </div>
              {watch.detail && (
                <Link
                  href={href({ analysisId: null })}
                  className="font-mono text-[10px] uppercase tracking-[0.14em] text-accent"
                >
                  ← voltar à lista
                </Link>
              )}
            </div>

            {watch.detail ? (
              <div className="mt-3">
                <div className="border border-rule p-4">
                  <h3 className="font-display text-2xl uppercase leading-none">{watch.detail.car}</h3>
                  <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
                    menor {brl(watch.detail.bestPrice)} ({watch.detail.priceSource}) · mediana{" "}
                    {brl(watch.detail.medianNow)} · FIPE {brl(watch.detail.fipe)} ·{" "}
                    {watch.detail.offerCount} preço(s)
                  </p>
                </div>
                {watch.detail.offerCount === 0 ? (
                  <p className="mt-3 border border-rule p-4 font-mono text-[11px] text-ink-2">
                    nenhum preço capturado ainda — usando apenas a tabela FIPE.
                  </p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full font-mono text-[11px]">
                      <thead>
                        <tr className="border-b border-ink text-left text-[9px] uppercase tracking-[0.16em] text-ink-2">
                          <th className="py-2 pr-3 font-normal">anúncio</th>
                          <th className="py-2 pr-3 font-normal">fonte</th>
                          <th className="py-2 pr-3 text-right font-normal">preço</th>
                          <th className="py-2 pr-3 text-right font-normal">mediana</th>
                          <th className="py-2 pr-3 text-right font-normal">Δ%</th>
                          <th className="py-2 pr-3 font-normal">estado</th>
                          <th className="py-2 pr-3 font-normal">captura</th>
                          <th className="py-2 font-normal">histórico</th>
                        </tr>
                      </thead>
                      <tbody>
                        {watch.detail.offers.map((row, i) => (
                          <tr
                            key={`${row.analysisId}-${i}-${row.url ?? row.title}`}
                            className="border-b border-rule"
                          >
                            <td className="max-w-[280px] truncate py-2 pr-3">
                              {row.url ? (
                                <a href={row.url} target="_blank" rel="noreferrer" className="underline">
                                  {row.title}
                                </a>
                              ) : (
                                row.title
                              )}
                            </td>
                            <td className="py-2 pr-3 text-ink-2">{row.source ?? "—"}</td>
                            <td className="py-2 pr-3 text-right tabular-nums">{brl(row.price)}</td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {brl(row.medianNow)}
                            </td>
                            <td
                              className={`py-2 pr-3 text-right tabular-nums ${row.below ? "text-verify" : "text-warn"}`}
                            >
                              {row.deltaPct == null
                                ? "—"
                                : `${row.deltaPct > 0 ? "+" : ""}${String(row.deltaPct).replace(".", ",")}%`}
                            </td>
                            <td className="py-2 pr-3">
                              <div className="flex flex-wrap gap-1">
                                {row.status === "sumiu" && (
                                  <Stamp tone="warn" small>
                                    sumiu · {dateBR(row.disappearedAt)}
                                  </Stamp>
                                )}
                                {row.below ? (
                                  <Stamp tone="verify" small>
                                    abaixo
                                  </Stamp>
                                ) : (
                                  <Stamp tone="accent" small>
                                    acima
                                  </Stamp>
                                )}
                              </div>
                            </td>
                            <td className="py-2 pr-3 text-ink-2">{dateTimeBR(row.lastSeenAt)}</td>
                            <td className="py-2">
                              <details>
                                <summary className="cursor-pointer text-ink-2">
                                  {row.events.length} evento(s)
                                </summary>
                                <ul className="mt-1 space-y-0.5 pl-4">
                                  {row.events.map((event, j) => (
                                    <li key={`${event.at}-${j}`} className="text-ink-2">
                                      {event.event} · {dateTimeBR(event.at)} · {brl(event.price)} ·
                                      mediana {brl(event.median)}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full font-mono text-[11px]">
                    <thead>
                      <tr className="border-b border-ink text-left text-[9px] uppercase tracking-[0.16em] text-ink-2">
                        <th className="py-2 pr-3 font-normal">#</th>
                        <th className="py-2 pr-3 font-normal">carro</th>
                        <th className="py-2 pr-3 text-right font-normal">menor preço</th>
                        <th className="py-2 pr-3 font-normal">origem</th>
                        <th className="py-2 pr-3 text-right font-normal">mediana</th>
                        <th className="py-2 pr-3 text-right font-normal">Δ%</th>
                        <th className="py-2 font-normal">ofertas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {watch.cars.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-ink-2">
                            nenhum carro com esses filtros
                          </td>
                        </tr>
                      )}
                      {watch.cars.map((car, i) => (
                        <tr key={car.analysisId} className="border-b border-rule">
                          <td className="py-2 pr-3 text-ink-2 tabular-nums">
                            {(watch.page - 1) * watch.perPage + i + 1}
                          </td>
                          <td className="max-w-[280px] truncate py-2 pr-3">
                            <Link
                              href={href({ analysisId: car.analysisId }, true)}
                              className="underline decoration-rule underline-offset-2 hover:decoration-accent"
                            >
                              {car.car}
                            </Link>
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">{brl(car.bestPrice)}</td>
                          <td className="py-2 pr-3">
                            <Stamp tone={car.priceSource === "fipe" ? "ink" : "verify"} small>
                              {car.priceSource}
                            </Stamp>
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">
                            {brl(car.medianNow)}
                          </td>
                          <td
                            className={`py-2 pr-3 text-right tabular-nums ${car.deltaPct != null && car.deltaPct < 0 ? "text-verify" : "text-warn"}`}
                          >
                            {car.deltaPct == null
                              ? "—"
                              : `${car.deltaPct > 0 ? "+" : ""}${String(car.deltaPct).replace(".", ",")}%`}
                          </td>
                          <td className="py-2 text-ink-2">
                            {car.offerCount}
                            {car.sumidos > 0 ? ` · ${car.sumidos} sumido(s)` : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
                  <span>
                    {watch.total} carro(s) · página {watch.page} de {watch.pages}
                  </span>
                  <div className="flex gap-3">
                    {watch.page > 1 ? (
                      <Link href={href({ page: watch.page - 1 }, true)}>← anterior</Link>
                    ) : (
                      <span className="opacity-40">← anterior</span>
                    )}
                    {watch.page < watch.pages ? (
                      <Link href={href({ page: watch.page + 1 }, true)}>próxima →</Link>
                    ) : (
                      <span className="opacity-40">próxima →</span>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="mt-10">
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
                <th className="py-2 font-normal">data e hora</th>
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
                  <td className="py-2 text-ink-2">{dateTimeBR(run.startedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
