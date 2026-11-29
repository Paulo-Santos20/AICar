import Link from "next/link";
import { notFound } from "next/navigation";
import { addOffer } from "@/app/actions";
import { AiChat } from "@/components/AiChat";
import { Stamp, scoreTone, statusLabel, statusTone } from "@/components/Stamp";
import { chatKey } from "@/lib/chat";
import { loadChatHistory } from "@/lib/chat-store";
import { brl, dateBR, dateTimeBR } from "@/lib/format";
import { exportUrl } from "@/lib/export";
import {
  cleanDetails,
  consumoLabel,
  dealDiscount,
  desempenhoLabel,
  mileageBandLabel,
  OFFER_STATES,
  sourceHref,
} from "@/lib/pure";
import { getAnalysis } from "@/lib/queries";
import { CRITERIA } from "@/lib/ranking";

export const dynamic = "force-dynamic";

export default async function AnalysisPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const analysisId = Number(id);
  if (!Number.isInteger(analysisId) || analysisId <= 0) notFound();
  const data = await getAnalysis(analysisId);
  if (!data) notFound();

  const { car, analysis, scores, scoreMap, composite, offers, runs, price } = data;
  const rationale = new Map(scores.map((s) => [s.criterion, s]));
  const meta = (analysis.meta ?? {}) as {
    summary?: string;
    sources?: string[];
    review?: string;
    details?: unknown;
    detailsFilledAt?: string;
    consumoFilledAt?: string;
    desempenhoFilledAt?: string;
  };
  const details = cleanDetails(meta.details, { model: car.model, year: car.year });
  const consumo = consumoLabel(details);
  const desempenho = desempenhoLabel(details);
  const chat = await loadChatHistory(chatKey("analise", [analysis.id]), "analise");
  const completeness = analysis.completeness;

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8">
      <Link
        href="/"
        className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2 hover:text-accent"
      >
        ← fichas
      </Link>

      <header className="mt-4 flex flex-wrap items-start justify-between gap-4 border-b border-ink pb-4">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-2">
            {car.brand} · análise #{analysis.id} · {dateBR(analysis.createdAt)}
          </p>
          <h1 className="mt-1 font-display text-4xl uppercase leading-[0.95] sm:text-5xl">
            {car.model}
          </h1>
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.12em] text-ink-2">
            {car.year} · {car.fuel ?? "combustível n/d"} · orçamento {brl(analysis.budget)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <Stamp tone={scoreTone(composite)}>
            {analysis.status === "complete" || analysis.status === "partial"
              ? `${composite.toFixed(1)}/10 custo-benefício`
              : "sem nota — análise incompleta"}
          </Stamp>
          <Stamp tone={statusTone(analysis.status)} small>
            {statusLabel(analysis.status)}
          </Stamp>
          {completeness && (
            <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">
              critérios {completeness.criteria} · ofertas {completeness.offers}
            </p>
          )}
          <a
            href={exportUrl({ scope: "analise", id: analysis.id })}
            className="font-mono text-[9px] uppercase tracking-[0.14em] text-accent underline"
          >
            exportar ficha (csv)
          </a>
        </div>
      </header>

      <div className="grid grid-cols-2 divide-x divide-rule border-b border-rule sm:grid-cols-4">
        <Cell label="orçamento" value={brl(analysis.budget)} />
        <Cell label="fipe" value={brl(analysis.fipePrice)} />
        <Cell label="mercado (mediana)" value={brl(analysis.marketMedian)} />
        <Cell label="preço no score" value={brl(price)} />
      </div>

      {details && (
        <section className="mt-6 border-b border-rule pb-6">
          <h2 className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-2">
            custos e uso
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">ipva</p>
              <p className="mt-1 font-display text-xl leading-none">
                {details.ipva?.valor != null ? brl(details.ipva.valor) : "n/d"}
              </p>
              <p className="mt-1 break-all font-mono text-[10px] text-ink-2">
                {[
                  details.ipva?.percentual != null ? `${details.ipva.percentual}%` : null,
                  details.ipva?.estado,
                ]
                  .filter(Boolean)
                  .join(" · ") || "alíquota n/d"}
              </p>
            </div>
            <div>
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
                revisão 10 mil km
              </p>
              <p className="mt-1 font-display text-xl leading-none">
                {details.manutencao?.revisao != null ? brl(details.manutencao.revisao) : "n/d"}
              </p>
              <p className="mt-1 break-all font-mono text-[10px] text-ink-2">
                {details.manutencao?.pecas ? `peças ${details.manutencao.pecas}` : "peças n/d"}
                {details.manutencao?.nota != null
                  ? ` · nota ${details.manutencao.nota.toFixed(1)}/10`
                  : ""}
              </p>
            </div>
            <div>
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">consumo</p>
              <p className="mt-1 font-display text-xl leading-none">{consumo ?? "n/d"}</p>
              <p className="mt-1 break-all font-mono text-[10px] text-ink-2">
                {details.consumo?.fonte ? (
                  sourceHref(details.consumo.fonte) ? (
                    <a
                      href={sourceHref(details.consumo.fonte)!}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-accent underline"
                    >
                      {details.consumo.fonte}
                    </a>
                  ) : (
                    details.consumo.fonte
                  )
                ) : (
                  "fonte n/d"
                )}
              </p>
            </div>
            <div>
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
                desempenho
              </p>
              <p className="mt-1 font-display text-base leading-snug">{desempenho ?? "n/d"}</p>
              <p className="mt-1 break-all font-mono text-[10px] text-ink-2">
                {details.desempenho?.fonte ? (
                  sourceHref(details.desempenho.fonte) ? (
                    <a
                      href={sourceHref(details.desempenho.fonte)!}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-accent underline"
                    >
                      {details.desempenho.fonte}
                    </a>
                  ) : (
                    details.desempenho.fonte
                  )
                ) : (
                  "fonte n/d"
                )}
              </p>
            </div>
          </div>

          {(meta.detailsFilledAt || meta.consumoFilledAt || meta.desempenhoFilledAt) && (
            <p className="mt-3 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">
              captura: consumo {dateTimeBR(meta.consumoFilledAt ?? meta.detailsFilledAt)} ·
              desempenho {dateTimeBR(meta.desempenhoFilledAt ?? meta.detailsFilledAt)} · fonte
              linkada acima quando há URL
            </p>
          )}

          {details.observacoes &&
            (details.observacoes.bons.length > 0 || details.observacoes.ruins.length > 0) && (
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-verify">
                    o que elogiam
                  </p>
                  <ul className="mt-1 space-y-1 text-[12px] leading-snug text-ink-2">
                    {details.observacoes.bons.map((item) => (
                      <li key={item}>+ {item}</li>
                    ))}
                    {!details.observacoes.bons.length && <li>n/d</li>}
                  </ul>
                </div>
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-accent">
                    o que reclamam
                  </p>
                  <ul className="mt-1 space-y-1 text-[12px] leading-snug text-ink-2">
                    {details.observacoes.ruins.map((item) => (
                      <li key={item}>− {item}</li>
                    ))}
                    {!details.observacoes.ruins.length && <li>n/d</li>}
                  </ul>
                </div>
              </div>
            )}
        </section>
      )}

      {meta.summary && (
        <blockquote className="mt-6 border-l-2 border-accent pl-4 text-[14px] leading-relaxed">
          {meta.summary}
        </blockquote>
      )}

      {analysis.errorReason && (
        <p className="mt-4 border border-warn/50 bg-warn/5 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.1em] text-warn">
          {analysis.errorReason}
        </p>
      )}

      <section className="mt-10">
        <h2 className="font-display text-2xl uppercase leading-none">Laudo por critério</h2>
        <div className="mt-4">
          {CRITERIA.map((criterion, i) => {
            const score = scoreMap[criterion.id];
            const detail = rationale.get(criterion.id);
            const has = typeof score === "number";
            return (
              <div
                key={criterion.id}
                className="grid gap-3 border-b border-rule py-4 sm:grid-cols-[220px_1fr_90px] sm:items-start"
              >
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-ink-2">
                    {String(i + 1).padStart(2, "0")} · {criterion.group}
                  </p>
                  <p className="mt-1 font-display text-lg uppercase leading-none">
                    {criterion.label}
                  </p>
                </div>

                <div>
                  <div className={`h-[5px] w-full bg-rule ${has ? scoreTone(score) : ""}`}>
                    {has && (
                      <div
                        className="bar"
                        style={{ width: `${score * 10}%`, animationDelay: `${i * 40}ms` }}
                      />
                    )}
                  </div>
                  <p className="mt-2 max-w-xl text-[12px] leading-snug text-ink-2">
                    {criterion.id === "preco" ? (
                      `FIPE ${brl(analysis.fipePrice)} · mercado ${brl(analysis.marketMedian)} · âncora: 10 até ${brl(analysis.budget / 2)}, 5 no teto.`
                    ) : (
                      <>
                        {criterion.id === "consumo" && consumo && (
                          <span className="mr-2 font-display text-base">{consumo}</span>
                        )}
                        {criterion.id === "desempenho" && desempenho && (
                          <span className="mr-2 font-display text-base">{desempenho}</span>
                        )}
                        {criterion.id === "consumo" && details?.consumo?.cidade != null
                          ? "âncora 5 em 10–12 km/l, 10 em 16+ · calculado"
                          : detail?.rationale || "sem justificativa registrada"}
                      </>
                    )}
                  </p>
                  {detail?.confidence && (
                    <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">
                      confiança {detail.confidence}
                    </p>
                  )}
                </div>

                <div className="sm:text-right">
                  <span className="font-display text-3xl leading-none">
                    {has ? score.toFixed(1) : "—"}
                  </span>
                  <span className="font-mono text-[10px] text-ink-2">/10</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mt-12">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink pb-2">
          <h2 className="font-display text-2xl uppercase leading-none">
            Ofertas e fontes
          </h2>
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">
            sem URL ou leilão = fora da mediana · promoção entra na mediana
          </p>
        </div>

        {offers.length === 0 ? (
          <p className="mt-6 border border-dashed border-ink-2/40 px-4 py-8 text-center font-mono text-[11px] text-ink-2">
            nenhuma oferta retornada. rode a análise de novo ou cole um anúncio abaixo.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="mt-2 w-full font-mono text-[11px]">
              <thead>
                <tr className="border-b border-rule text-left text-[9px] uppercase tracking-[0.16em] text-ink-2">
                  <th className="py-2 pr-3 font-normal">fonte</th>
                  <th className="py-2 pr-3 font-normal">oferta</th>
                  <th className="py-2 pr-3 text-right font-normal">preço</th>
                  <th className="py-2 pr-3 font-normal">captura</th>
                  <th className="py-2 font-normal">link</th>
                </tr>
              </thead>
              <tbody>
                {offers.map((offer) => {
                  const discount = offer.auction || !offer.url ? null : dealDiscount(offer.price, analysis.fipePrice);
                  return (
                  <tr
                    key={offer.id}
                    className={`border-b border-rule ${offer.verified ? "" : "border-dashed opacity-70"}`}
                  >
                    <td className="py-2 pr-3 uppercase tracking-[0.1em]">
                      {offer.source ?? "—"}
                      {offer.kind === "fipe" && (
                        <span className="ml-2 text-verify">ref</span>
                      )}
                    </td>
                    <td className="max-w-[420px] py-2 pr-3">
                      <span className="line-clamp-2">{offer.title}</span>
                      <span className="mt-1 block font-mono text-[9px] uppercase tracking-[0.08em] text-ink-2">
                        {offer.mileageKm != null
                          ? `${offer.mileageKm.toLocaleString("pt-BR")} km`
                          : mileageBandLabel(offer.mileageBand) ?? "km n/d"}
                        {" · "}
                        {offer.condition ?? "estado n/d"}
                        {offer.promotion && " · promoção"}
                        {offer.auction && (
                          <span className="text-warn">
                            {offer.condition?.startsWith("leilão")
                              ? " · fora da mediana"
                              : " · leilão (fora da mediana)"}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-right">
                      {brl(offer.price)}
                      {discount != null && (
                        <span className="ml-2 text-accent">−{discount}%</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-ink-2">
                      {dateTimeBR(offer.capturedAt)}
                    </td>
                    <td className="py-2">
                      {offer.url ? (
                        <a
                          href={offer.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="text-accent underline decoration-1 underline-offset-2"
                        >
                          abrir
                        </a>
                      ) : (
                        <span className="text-warn">sem url</span>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <form action={addOffer} className="mt-6 grid gap-2 border border-rule bg-[#fbf9f4] p-4 sm:grid-cols-[1fr_120px_110px_160px_1fr_auto]">
          <input type="hidden" name="analysisId" value={analysis.id} />
          <input className="field" name="title" placeholder="anúncio / referência" required />
          <input className="field" name="price" placeholder="preço R$" inputMode="numeric" />
          <input className="field" name="mileageKm" placeholder="km" inputMode="numeric" />
          <select className="field" name="estado" defaultValue="">
            {OFFER_STATES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <input className="field" name="url" placeholder="https://..." />
          <button className="btn btn-ghost" type="submit">
            adicionar
          </button>
        </form>
      </section>

      <section className="mt-12">
        <h2 className="border-b border-ink pb-2 font-display text-2xl uppercase leading-none">
          Execução
        </h2>
        <ul className="mt-2 font-mono text-[11px]">
          {runs.map((run) => (
            <li key={run.id} className="flex flex-wrap items-baseline gap-3 border-b border-rule py-2">
              <span
                className={
                  run.status === "ok"
                    ? "text-verify"
                    : run.status === "failed"
                      ? "text-accent"
                      : "text-warn"
                }
              >
                {run.status === "ok" ? "✓" : run.status === "failed" ? "✕" : "!"}
              </span>
              <span className="uppercase tracking-[0.14em]">{run.provider}</span>
              {run.keySlot && <span className="text-ink-2">chave #{run.keySlot}</span>}
              <span className="text-ink-2">{run.latencyMs ?? "—"} ms</span>
              {run.detail && <span className="min-w-0 break-all text-ink-2">{run.detail}</span>}
            </li>
          ))}
        </ul>
        {meta.sources && meta.sources.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-ink-2">
            <span>fontes da busca:</span>
            {meta.sources.slice(0, 6).map((url) => (
              <a
                key={url}
                href={url}
                target="_blank"
                rel="noreferrer noopener"
                className="text-accent underline decoration-1 underline-offset-2"
              >
                {url.replace(/^https?:\/\//, "").slice(0, 48)}
              </a>
            ))}
          </div>
        )}
      </section>

      <AiChat scope="analise" ids={[analysis.id]} initial={chat} />
    </div>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-3 py-3">
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-2">{label}</p>
      <p className="mt-1 font-display text-xl leading-none">{value}</p>
    </div>
  );
}
