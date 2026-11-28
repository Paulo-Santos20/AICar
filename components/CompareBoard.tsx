"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { brl, dateBR } from "@/lib/format";
import { exportUrl } from "@/lib/export";
import { consumoLabel, desempenhoLabel, sourceHref, type CarDetails } from "@/lib/pure";
import { CRITERIA, DEFAULT_WEIGHTS, composite } from "@/lib/ranking";

export type CompareOffer = {
  title: string;
  price: number | null;
  url: string | null;
  source: string | null;
  capturedAt: string;
  condition: string | null;
  mileageKm: number | null;
  auction: boolean;
  promotion: boolean;
};

export type CompareCar = {
  id: number;
  brand: string;
  model: string;
  year: number;
  fuel: string | null;
  budget: number;
  fipePrice: number | null;
  marketMedian: number | null;
  price: number | null;
  scores: Record<string, number>;
  rationale: Record<string, { text: string; confidence: string | null }>;
  summary: string;
  review: string;
  offers: CompareOffer[];
  details: CarDetails | null;
  createdAt: string;
};

type Props = {
  options: { id: number; label: string }[];
  selected: { a: string; b: string };
  pair: [CompareCar, CompareCar] | null;
};

function tone(score: number | undefined) {
  if (score == null) return "text-paper-night/40";
  if (score >= 7) return "text-paper-night";
  if (score >= 5) return "text-warn";
  return "text-accent";
}

function priceNote(car: CompareCar) {
  const auctions = car.offers.filter((o) => o.auction).length;
  return `FIPE ${brl(car.fipePrice)} · mercado ${brl(car.marketMedian)} · âncora: 10 até ${brl(
    car.budget / 2,
  )}, 5 no teto.${auctions ? ` ${auctions} leilão fora da mediana.` : ""}`;
}

export function CompareBoard({ options, selected, pair }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [weights, setWeights] = useState<Record<string, number>>({ ...DEFAULT_WEIGHTS });
  const [a, b] = pair ?? [];

  const scoreA = a ? composite(a.scores, weights) : 0;
  const scoreB = b ? composite(b.scores, weights) : 0;
  const total = Object.values(weights).reduce((x, y) => x + y, 0);

  function choose(side: "a" | "b", value: string) {
    const params = new URLSearchParams(searchParams.toString());
    const other = side === "a" ? "b" : "a";
    if (value) params.set(side, value);
    else params.delete(side);
    if (value && params.get(other) === value) params.delete(other);
    router.replace(`/comparativo?${params.toString()}`, { scroll: false });
  }

  function swap() {
    const params = new URLSearchParams(searchParams.toString());
    params.set("a", selected.b);
    params.set("b", selected.a);
    router.replace(`/comparativo?${params.toString()}`, { scroll: false });
  }

  function select(side: "a" | "b", value: string) {
    const other = side === "a" ? selected.b : selected.a;
    return (
      <select
        aria-label={side === "a" ? "carro A" : "carro B"}
        className="w-full border border-paper-night/30 bg-night-2 px-3 py-2 font-mono text-[11px] text-paper-night"
        value={value}
        onChange={(e) => choose(side, e.target.value)}
      >
        <option value="">escolha um carro…</option>
        {options.map((option) => (
          <option key={option.id} value={option.id} disabled={String(option.id) === other}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }

  return (
    <div className="grid gap-10 py-8 lg:grid-cols-[260px_1fr]">
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <div className="flex items-baseline justify-between border-b border-paper-night/30 pb-2">
          <h2 className="font-mono text-[10px] uppercase tracking-[0.18em] text-paper-night/60">
            seleção
          </h2>
          <button
            type="button"
            onClick={swap}
            disabled={!a || !b}
            className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper-night/60 underline hover:text-accent disabled:opacity-30"
          >
            inverter
          </button>
        </div>
        <div className="mt-4 space-y-3">
          <label className="block">
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/50">
              carro A
            </span>
            <div className="mt-1">{select("a", selected.a)}</div>
          </label>
          <label className="block">
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/50">
              carro B
            </span>
            <div className="mt-1">{select("b", selected.b)}</div>
          </label>
        </div>

        {selected.a && selected.b && (
          <a
            href={exportUrl({
              scope: "comparativo",
              a: selected.a,
              b: selected.b,
              weights,
            })}
            className="mt-4 inline-block font-mono text-[9px] uppercase tracking-[0.14em] text-accent underline"
          >
            exportar comparação (csv)
          </a>
        )}

        <div className="mt-8 border-b border-paper-night/30 pb-2">
          <div className="flex items-baseline justify-between">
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
          soma {total} · pesos mudam a média, não as notas de cada critério.
        </p>
      </aside>

      <section className="min-w-0">
        {!a || !b ? (
          <div className="border border-dashed border-paper-night/30 px-6 py-16 text-center">
            <p className="font-display text-3xl uppercase leading-none">
              {options.length < 2 ? "duas fichas para comparar" : "escolha dois carros"}
            </p>
            <p className="mx-auto mt-3 max-w-md font-mono text-[11px] leading-relaxed text-paper-night/60">
              {options.length < 2
                ? "Analise pelo menos dois carros — nada é comparado automaticamente."
                : "Selecione carro A e carro B ao lado. As notas e descrições vêm das análises já salvas."}
            </p>
            <Link
              href="/"
              className="mt-5 inline-block font-mono text-[10px] uppercase tracking-[0.16em] text-accent underline"
            >
              ir para as fichas
            </Link>
          </div>
        ) : (
          <>
            <div className="grid gap-4 border-b border-paper-night/30 pb-6 sm:grid-cols-2">
              <CarHead car={a} score={scoreA} label="A" />
              <CarHead car={b} score={scoreB} label="B" />
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <Metric label="diferença de preço" value={signedMoney(a.price, b.price)} />
              <Metric label="diferença de nota" value={signedScore(scoreA, scoreB)} />
              <Metric
                label="mediana de mercado"
                value={`${brl(a.marketMedian)} / ${brl(b.marketMedian)}`}
              />
            </div>

            {a.budget !== b.budget && (
              <p className="mt-4 border border-warn/50 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.1em] text-warn">
                orçamentos diferentes — a nota de preço usa o teto de cada análise
              </p>
            )}

            <section className="mt-10">
              <h2 className="font-display text-2xl uppercase leading-none">
                Critério por critério
              </h2>
              <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/50">
                nota, rubrica e justificativa dos dois laudos
              </p>
              <div className="mt-4">
                {CRITERIA.map((criterion, i) => {
                  const x = a.scores[criterion.id];
                  const y = b.scores[criterion.id];
                  const leader =
                    typeof x === "number" && typeof y === "number" && Math.abs(x - y) > 0.05
                      ? x > y
                        ? "a"
                        : "b"
                      : null;
                  return (
                    <div
                      key={criterion.id}
                      className="grid gap-4 border-b border-paper-night/15 py-5 lg:grid-cols-[170px_1fr_1fr] lg:gap-6"
                    >
                      <div>
                        <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper-night/50">
                          {String(i + 1).padStart(2, "0")} · {criterion.group}
                        </p>
                        <p className="mt-1 font-display text-lg uppercase leading-none">
                          {criterion.label}
                        </p>
                        <p className="mt-2 font-mono text-[9px] leading-relaxed text-paper-night/45">
                          {criterion.anchors}
                        </p>
                      </div>
                      <CriterionSide
                        car={a}
                        criterion={criterion.id}
                        leader={leader === "a"}
                        delay={i * 35}
                      />
                      <CriterionSide
                        car={b}
                        criterion={criterion.id}
                        leader={leader === "b"}
                        delay={i * 35 + 35}
                      />
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="mt-10">
              <div className="border-b border-paper-night/30 pb-2">
                <h2 className="font-display text-2xl uppercase leading-none">Custos e uso</h2>
                <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/50">
                  ipva, revisão e consumo declarados nas fontes · n/d quando a busca não trouxe
                </p>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Usage car={a} />
                <Usage car={b} />
              </div>
            </section>

            <section className="mt-10">
              <h2 className="border-b border-paper-night/30 pb-2 font-display text-2xl uppercase leading-none">
                Vereditos
              </h2>
              <div className="mt-4 grid gap-6 sm:grid-cols-2">
                <Report car={a} title="resumo" text={a.summary} />
                <Report car={b} title="resumo" text={b.summary} />
                <Report car={a} title="revisão" text={a.review} />
                <Report car={b} title="revisão" text={b.review} />
              </div>
            </section>

            <section className="mt-10">
              <div className="flex flex-wrap items-end justify-between gap-2 border-b border-paper-night/30 pb-2">
                <h2 className="font-display text-2xl uppercase leading-none">Ofertas</h2>
                <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/50">
                  até 5 por carro · data de captura no link
                </p>
              </div>
              <div className="mt-4 grid gap-6 sm:grid-cols-2">
                <Offers car={a} />
                <Offers car={b} />
              </div>
            </section>
          </>
        )}
      </section>
    </div>
  );
}

function CarHead({ car, score, label }: { car: CompareCar; score: number; label: string }) {
  return (
    <div className="rise border border-paper-night/25 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper-night/50">
          carro {label} · análise #{car.id}
        </p>
        <Link
          href={`/analise/${car.id}`}
          className="font-mono text-[9px] uppercase tracking-[0.14em] text-accent underline"
        >
          ficha
        </Link>
      </div>
      <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-paper-night/60">
        {car.brand}
      </p>
      <h3 className="mt-1 break-words font-display text-2xl uppercase leading-tight">
        {car.model}
      </h3>
      <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-paper-night/60">
        {car.year} · {car.fuel ?? "combustível n/d"} · {dateBR(car.createdAt)}
      </p>
      <div className="mt-4 flex items-end justify-between border-t border-paper-night/20 pt-3">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/50">
            preço no score
          </p>
          <p className="font-display text-2xl leading-none">{brl(car.price)}</p>
        </div>
        <div className="text-right">
          <p className={`font-display text-4xl leading-none tabular-nums ${tone(score)}`}>
            {score.toFixed(1)}
          </p>
          <p className="font-mono text-[9px] text-paper-night/50">/10 custo-benefício</p>
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-paper-night/20 px-3 py-3">
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/50">
        {label}
      </p>
      <p className="mt-1 font-display text-xl leading-none">{value}</p>
    </div>
  );
}

function CriterionSide({
  car,
  criterion,
  leader,
  delay,
}: {
  car: CompareCar;
  criterion: string;
  leader: boolean;
  delay: number;
}) {
  const score = car.scores[criterion];
  const detail = car.rationale[criterion];
  const text =
    criterion === "preco"
      ? priceNote(car)
      : (detail?.text || "sem justificativa registrada nesta análise.");

  return (
    <div className="border-l border-paper-night/15 pl-4">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper-night/50">
            {car.brand} · {car.year}
          </p>
          <p className={`mt-1 font-display text-3xl leading-none tabular-nums ${tone(score)}`}>
            {typeof score === "number" ? score.toFixed(1) : "—"}
            <span className="ml-1 font-mono text-[10px] text-paper-night/50">/10</span>
          </p>
        </div>
        {leader && (
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-accent">
            à frente
          </span>
        )}
      </div>
      <div className="mt-2 h-[4px] w-full bg-paper-night/15">
        <div
          className="bar text-accent"
          style={{ width: `${(score ?? 0) * 10}%`, animationDelay: `${delay}ms` }}
        />
      </div>
      {criterion === "consumo" && consumoLabel(car.details) && (
        <p className="mt-3 font-display text-xl leading-none">{consumoLabel(car.details)}</p>
      )}
      {criterion === "desempenho" && desempenhoLabel(car.details) && (
        <p className="mt-3 font-display text-base leading-snug">
          {desempenhoLabel(car.details)}
        </p>
      )}
      <p className="mt-3 text-[12px] leading-snug text-paper-night/75">{text}</p>
      {detail?.confidence && (
        <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-paper-night/45">
          confiança {detail.confidence}
        </p>
      )}
    </div>
  );
}

function Report({ car, title, text }: { car: CompareCar; title: string; text: string }) {
  return (
    <div className="border-l-2 border-paper-night/25 pl-4">
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/50">
        {car.brand} · {title}
      </p>
      <p className="mt-2 text-[12px] leading-relaxed text-paper-night/80">
        {text || "sem texto registrado nesta análise."}
      </p>
    </div>
  );
}

function Offers({ car }: { car: CompareCar }) {
  return (
    <div>
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-paper-night/60">
        {car.brand} {car.model}
      </p>
      {car.offers.length === 0 ? (
        <p className="mt-3 border border-dashed border-paper-night/25 px-3 py-5 font-mono text-[10px] text-paper-night/50">
          nenhuma oferta verificada
        </p>
      ) : (
        <ul className="mt-2">
          {car.offers.map((offer, i) => (
            <li
              key={`${offer.url ?? offer.title}-${i}`}
              className="border-b border-paper-night/15 py-2 font-mono text-[10px]"
            >
              <div className="flex items-baseline gap-3">
                <span className="w-16 shrink-0 uppercase tracking-[0.08em] text-paper-night/50">
                  {offer.source?.replace("tavily:", "") ?? "—"}
                </span>
                <span className="min-w-0 flex-1 truncate text-paper-night/80" title={offer.title}>
                  {offer.title}
                </span>
                <span className="shrink-0 tabular-nums">{brl(offer.price)}</span>
                {offer.url ? (
                  <a
                    href={offer.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="shrink-0 text-accent underline"
                  >
                    {dateBR(offer.capturedAt)}
                  </a>
                ) : (
                  <span className="shrink-0 text-warn">sem url</span>
                )}
              </div>
              <p className="mt-1 pl-[76px] font-mono text-[9px] uppercase tracking-[0.08em] text-paper-night/45">
                {offer.condition ?? "condição n/d"}
                {offer.mileageKm != null
                  ? ` · ${offer.mileageKm.toLocaleString("pt-BR")} km`
                  : " · km n/d"}
                {offer.promotion && " · promoção"}
                {offer.auction && <span className="text-warn"> · leilão (fora da mediana)</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Usage({ car }: { car: CompareCar }) {
  const d = car.details;
  const consumo = consumoLabel(d);
  const desempenho = desempenhoLabel(d);
  const ipva = d?.ipva;
  const manutencao = d?.manutencao;
  const obs = d?.observacoes;

  return (
    <div className="border border-paper-night/25 p-4">
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/50">
        {car.brand} · {car.year}
      </p>
      <dl className="mt-3 space-y-3">
        <UsageRow
          label="ipva"
          value={
            ipva?.valor != null
              ? `${brl(ipva.valor)}${ipva.percentual != null ? ` · ${ipva.percentual}%` : ""}${
                  ipva.estado ? ` · ${ipva.estado}` : ""
                }`
              : "n/d"
          }
        />
        <UsageRow
          label="revisão 10 mil km"
          value={
            manutencao?.revisao != null
              ? `${brl(manutencao.revisao)}${manutencao.pecas ? ` · peças ${manutencao.pecas}` : ""}`
              : (manutencao?.pecas ?? "n/d")
          }
        />
        <UsageRow label="desempenho" value={desempenho ?? "n/d"} />
        <UsageRow label="consumo" value={consumo ?? "n/d"} />
        <UsageRow label="fonte consumo" value={<SourceCell value={d?.consumo?.fonte} />} />
        <UsageRow label="fonte desempenho" value={<SourceCell value={d?.desempenho?.fonte} />} />
      </dl>

      {obs && (obs.bons.length > 0 || obs.ruins.length > 0) && (
        <div className="mt-4 grid gap-3 border-t border-paper-night/20 pt-3 sm:grid-cols-2">
          <div>
            <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-verify">elogiam</p>
            <ul className="mt-1 space-y-1 text-[11px] leading-snug text-paper-night/75">
              {obs.bons.map((item) => (
                <li key={item}>+ {item}</li>
              ))}
              {!obs.bons.length && <li className="text-paper-night/40">n/d</li>}
            </ul>
          </div>
          <div>
            <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-accent">reclamam</p>
            <ul className="mt-1 space-y-1 text-[11px] leading-snug text-paper-night/75">
              {obs.ruins.map((item) => (
                <li key={item}>− {item}</li>
              ))}
              {!obs.ruins.length && <li className="text-paper-night/40">n/d</li>}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function SourceCell({ value }: { value: string | null | undefined }) {
  if (!value) return <>n/d</>;
  const href = sourceHref(value);
  const label = value.slice(0, 56);
  return href ? (
    <a href={href} target="_blank" rel="noreferrer noopener" className="text-accent underline">
      {label}
    </a>
  ) : (
    <>{label}</>
  );
}

function UsageRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-paper-night/10 pb-2">
      <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper-night/50">
        {label}
      </dt>
      <dd className="text-right font-mono text-[11px] text-paper-night/85">{value}</dd>
    </div>
  );
}

function signedMoney(x: number | null, y: number | null) {
  if (x == null || y == null) return "—";
  const d = x - y;
  return `${d > 0 ? "+" : d < 0 ? "−" : ""}${brl(Math.abs(d))}`;
}

function signedScore(x: number, y: number) {
  const d = x - y;
  const sign = d > 0 ? "+" : d < 0 ? "−" : "";
  return `${sign}${Math.abs(d).toFixed(1)}`;
}
