/* eslint-disable @next/next/no-img-element -- fotos vêm de domínios arbitrários dos anunciantes */
"use client";

import { useMemo, useState } from "react";
import { brl } from "@/lib/format";

export type ConsultaDetails = {
  version?: string;
  city?: string;
  state?: string;
  color?: string;
  fuel?: string;
  gearbox?: string;
  seller?: string;
  features?: string[];
};

export type ConsultaRow = {
  id: number;
  title: string;
  price: number | null;
  url: string | null;
  source: string | null;
  kind: string;
  mileageKm: number | null;
  auction: boolean;
  promotion: boolean;
  capturedLabel: string;
  photos: string[] | null;
  description: string | null;
  year: number | null;
  details: ConsultaDetails | null;
  brand: string;
  model: string;
  carYear: number;
  fipePrice: number | null;
};

const SOURCES = [
  ["todas", "todas"],
  ["olx.com.br", "OLX"],
  ["webmotors.com.br", "Webmotors"],
  ["mobiauto.com.br", "Mobiauto"],
  ["napista.com.br", "Napista"],
  ["manual", "manual"],
] as const;

const label = (source: string | null, kind: string) =>
  kind === "manual" ? "manual" : SOURCES.find(([key]) => key === source)?.[1] ?? "outra";

const norm = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");

function Photo({ photos, title }: { photos: string[]; title: string }) {
  const [index, setIndex] = useState(0);
  const current = photos[index] ?? photos[0];
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-night/10">
      {current ? (
        <img
          src={current}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full items-center justify-center font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2/60">
          sem foto
        </div>
      )}
      {photos.length > 1 && (
        <div className="absolute inset-x-0 bottom-0 flex gap-1 overflow-x-auto bg-night/70 p-1.5">
          {photos.slice(0, 8).map((photo, i) => (
            <button
              key={photo + i}
              type="button"
              aria-label={`foto ${i + 1}`}
              onClick={() => setIndex(i)}
              className={`h-8 w-11 shrink-0 overflow-hidden border ${i === index ? "border-accent" : "border-transparent"}`}
            >
              <img
                src={photo}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Spec({ children }: { children: React.ReactNode }) {
  return (
    <span className="border border-rule px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.06em] text-ink-2">
      {children}
    </span>
  );
}

function OfferCard({ row }: { row: ConsultaRow }) {
  const d = row.details ?? {};
  const discount =
    row.price != null && row.fipePrice ? Math.round((1 - row.price / row.fipePrice) * 100) : null;
  const specs = [
    row.year ?? row.carYear,
    row.mileageKm != null ? `${row.mileageKm.toLocaleString("pt-BR")} km` : null,
    d.version,
    d.color,
    d.fuel,
    d.gearbox,
    d.city ? [d.city, d.state].filter(Boolean).join("/") : null,
  ].filter(Boolean);

  return (
    <article className="flex min-w-0 flex-col border border-rule bg-paper">
      <Photo photos={row.photos ?? []} title={row.title} />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[9px] uppercase tracking-[0.14em]">
          <span className="border border-accent px-1.5 py-0.5 text-accent">{label(row.source, row.kind)}</span>
          {row.promotion && <span className="text-verify">promoção</span>}
          {row.auction && <span className="text-warn">leilão</span>}
          <span className="text-ink-2">{norm(`${row.brand} ${row.model}`)}</span>
        </div>
        <h3 className="break-words text-sm font-semibold leading-snug">{row.title}</h3>
        <div className="flex flex-wrap gap-1">{specs.map((spec) => <Spec key={String(spec)}>{spec}</Spec>)}</div>

        {row.description && (
          <details className="border-t border-rule pt-2 font-mono text-[10px] text-ink-2">
            <summary className="cursor-pointer uppercase tracking-[0.12em]">descrição</summary>
            <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-line break-words leading-relaxed">
              {row.description}
            </p>
          </details>
        )}
        {d.features?.length ? (
          <details className="font-mono text-[10px] text-ink-2">
            <summary className="cursor-pointer uppercase tracking-[0.12em]">
              itens de série ({d.features.length})
            </summary>
            <p className="mt-1 break-words leading-relaxed">{d.features.join(" · ")}</p>
          </details>
        ) : null}

        <div className="mt-auto flex items-end justify-between gap-3 border-t border-rule pt-3">
          <div className="min-w-0">
            <p className="break-words font-display text-2xl leading-none">{brl(row.price)}</p>
            <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-2">
              {discount != null && discount > 0 ? `${discount}% abaixo da FIPE` : "preço anunciado"}
            </p>
          </div>
          {row.url ? (
            <a
              href={row.url}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 border-b border-accent font-mono text-[9px] uppercase tracking-[0.12em] text-accent"
            >
              ver anúncio ↗
            </a>
          ) : (
            <span className="font-mono text-[9px] uppercase text-ink-2">sem link</span>
          )}
        </div>
        <p className="font-mono text-[9px] leading-relaxed text-ink-2">
          capturado {row.capturedLabel}
          {d.seller ? ` · ${d.seller}` : ""}
        </p>
      </div>
    </article>
  );
}

export function ConsultaBoard({
  rows,
  cars,
  updatedLabel,
}: {
  rows: ConsultaRow[];
  cars: { key: string; label: string }[];
  updatedLabel: string;
}) {
  const [carKey, setCarKey] = useState("");
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<string>("todas");
  const [year, setYear] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxKm, setMaxKm] = useState("");
  const [sort, setSort] = useState("recentes");

  const years = useMemo(
    () => [...new Set(rows.map((r) => r.year ?? r.carYear))].filter(Boolean).sort((a, b) => b - a),
    [rows],
  );

  const filtered = useMemo(() => {
    const q = norm(query.trim());
    const out = rows.filter((r) => {
      if (carKey && `${r.brand}|${r.model}|${r.carYear}` !== carKey) return false;
      if (source === "manual" ? r.kind !== "manual" : source !== "todas" && r.source !== source) return false;
      if (year && String(r.year ?? r.carYear) !== year) return false;
      if (maxPrice && r.price != null && r.price > Number(maxPrice)) return false;
      if (maxKm && r.mileageKm != null && r.mileageKm > Number(maxKm)) return false;
      if (q) {
        const haystack = norm(
          [
            r.title,
            r.brand,
            r.model,
            r.details?.version,
            r.details?.city,
            r.details?.seller,
            r.description,
          ]
            .filter(Boolean)
            .join(" "),
        );
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    const price = (r: ConsultaRow) => r.price ?? Number.POSITIVE_INFINITY;
    const km = (r: ConsultaRow) => r.mileageKm ?? Number.POSITIVE_INFINITY;
    if (sort === "menor-preco") out.sort((a, b) => price(a) - price(b));
    else if (sort === "maior-preco") out.sort((a, b) => price(b) - price(a));
    else if (sort === "menor-km") out.sort((a, b) => km(a) - km(b));
    else out.sort((a, b) => b.id - a.id);
    return out;
  }, [rows, carKey, query, source, year, maxPrice, maxKm, sort]);

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-3">
        <div>
          <h1 className="font-display text-4xl leading-none">consulta de anúncios</h1>
          <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
            {rows.length} anúncios salvos · foto, descrição, specs e preço por loja
          </p>
        </div>
        <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-2">
          atualizado {updatedLabel}
        </p>
      </div>

      <div className="mt-5 grid gap-3 border border-rule p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block min-w-0">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">carro analisado</span>
          <select
            value={carKey}
            onChange={(e) => setCarKey(e.target.value)}
            className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
          >
            <option value="">todos os carros</option>
            {cars.map((car) => (
              <option key={car.key} value={car.key}>
                {car.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-0">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">busca livre</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="modelo, versão, cidade, vendedor…"
            className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
          />
        </label>
        <label className="block min-w-0">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">ano</span>
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
          >
            <option value="">todos</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <label className="block min-w-0">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">ordenação</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
          >
            <option value="recentes">mais recentes</option>
            <option value="menor-preco">menor preço</option>
            <option value="maior-preco">maior preço</option>
            <option value="menor-km">menor km</option>
          </select>
        </label>
        <label className="block min-w-0">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">preço até (R$)</span>
          <input
            type="number"
            min={0}
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
          />
        </label>
        <label className="block min-w-0">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">km até</span>
          <input
            type="number"
            min={0}
            value={maxKm}
            onChange={(e) => setMaxKm(e.target.value)}
            className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
          />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {SOURCES.map(([key, text]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSource(key)}
            className={`border px-2 py-1 font-mono text-[9px] uppercase tracking-[0.12em] ${
              source === key ? "border-accent bg-accent text-paper" : "border-rule text-ink-2"
            }`}
          >
            {text}
          </button>
        ))}
      </div>

      <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
        exibindo {filtered.length} de {rows.length} anúncios
      </p>

      {filtered.length ? (
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((row) => <OfferCard key={row.id} row={row} />)}
        </div>
      ) : (
        <p className="mt-3 border border-dashed border-rule px-6 py-16 text-center font-mono text-[11px] text-ink-2">
          nenhum anúncio com esses filtros.
        </p>
      )}
    </div>
  );
}
