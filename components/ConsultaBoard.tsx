/* eslint-disable @next/next/no-img-element -- fotos vêm de domínios arbitrários dos anunciantes */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { brl } from "@/lib/format";
import type { ConsultaRow } from "@/lib/consulta";

export type { ConsultaDetails, ConsultaRow } from "@/lib/consulta";

const PAGE_SIZE = 20;

const label = (source: string | null, kind: string) =>
  kind === "manual" ? "manual" : source ?? "sem fonte";

type OpenGallery = (photos: string[], title: string, index: number) => void;

function Photo({
  photos,
  title,
  onOpen,
}: {
  photos: string[];
  title: string;
  onOpen: OpenGallery;
}) {
  const [index, setIndex] = useState(0);
  const current = photos[index] ?? photos[0];

  if (!current) {
    return (
      <div className="flex aspect-[4/3] w-full items-center justify-center bg-night/10 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2/60">
        sem foto
      </div>
    );
  }

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-night/10">
      <button
        type="button"
        onClick={() => onOpen(photos, title, index)}
        aria-label={`ampliar foto ${index + 1} de ${photos.length}: ${title}`}
        className="absolute inset-0 z-0 h-full w-full"
      >
        <img
          src={current}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover transition-transform duration-200 hover:scale-105"
        />
      </button>
      <span className="pointer-events-none absolute left-2 top-2 bg-night/70 px-1.5 py-0.5 font-mono text-[9px] text-paper">
        {index + 1}/{photos.length}
      </span>
      {photos.length > 1 && (
        <div className="absolute inset-x-0 bottom-0 z-10 flex gap-1 overflow-x-auto bg-night/70 p-1.5">
          {photos.slice(0, 12).map((photo, i) => (
            <button
              key={photo + i}
              type="button"
              aria-label={`foto ${i + 1}`}
              onClick={() => {
                setIndex(i);
                onOpen(photos, title, i);
              }}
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
          {photos.length > 12 && (
            <span className="self-center whitespace-nowrap px-1 font-mono text-[9px] text-paper">
              +{photos.length - 12}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function Gallery({
  gallery,
  onClose,
}: {
  gallery: { photos: string[]; title: string; index: number } | null;
  onClose: (index?: number, keepOpen?: boolean) => void;
}) {
  useEffect(() => {
    if (!gallery) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight") {
        event.preventDefault();
        onClose((gallery.index + 1) % gallery.photos.length, true);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        onClose((gallery.index - 1 + gallery.photos.length) % gallery.photos.length, true);
      }
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [gallery, onClose]);

  if (!gallery?.photos.length) return null;
  const move = (step: number) =>
    onClose((gallery.index + step + gallery.photos.length) % gallery.photos.length, true);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-night text-paper"
      role="dialog"
      aria-modal="true"
      aria-label={`galeria de fotos: ${gallery.title}`}
    >
      <div className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-3 font-mono text-[10px] uppercase tracking-[0.12em]">
        <span className="min-w-0 truncate text-white/70">{gallery.title}</span>
        <span className="shrink-0">
          {gallery.index + 1}/{gallery.photos.length}
        </span>
        <button
          type="button"
          onClick={() => onClose(gallery.index, false)}
          aria-label="fechar galeria"
          className="shrink-0 border border-white/30 px-2 py-1 hover:bg-white/10"
        >
          fechar ×
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-5 sm:px-14">
        <img
          src={gallery.photos[gallery.index]}
          alt={`${gallery.title} — foto ${gallery.index + 1}`}
          referrerPolicy="no-referrer"
          className="max-h-full max-w-full object-contain"
        />
        {gallery.photos.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => move(-1)}
              aria-label="foto anterior"
              className="absolute left-2 top-1/2 -translate-y-1/2 border border-white/30 bg-night/70 px-3 py-4 text-lg hover:bg-white/10 sm:left-5"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => move(1)}
              aria-label="próxima foto"
              className="absolute right-2 top-1/2 -translate-y-1/2 border border-white/30 bg-night/70 px-3 py-4 text-lg hover:bg-white/10 sm:right-5"
            >
              →
            </button>
          </>
        )}
      </div>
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

function OfferCard({ row, onOpen }: { row: ConsultaRow; onOpen: OpenGallery }) {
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
    d.power ? `motor ${d.power}` : null,
    d.steering ? `direção ${d.steering}` : null,
    d.doors,
    d.plateEnd ? `placa final ${d.plateEnd}` : null,
    d.gnv ? `GNV ${d.gnv}` : null,
    d.city ? [d.city, d.state].filter(Boolean).join("/") : null,
  ].filter(Boolean);

  return (
    <article className="flex min-w-0 flex-col border border-rule bg-paper">
      <Photo photos={row.photos ?? []} title={row.title} onOpen={onOpen} />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[9px] uppercase tracking-[0.14em]">
          <span className="border border-accent px-1.5 py-0.5 text-accent">{label(row.source, row.kind)}</span>
          {row.promotion && <span className="text-verify">promoção</span>}
          {row.auction && <span className="text-warn">leilão</span>}
          <span className="text-ink-2">{`${row.brand} ${row.model}`}</span>
        </div>
        <h3 className="break-words text-sm font-semibold leading-snug">{row.title}</h3>
        <div className="flex flex-wrap gap-1">{specs.map((spec) => <Spec key={String(spec)}>{spec}</Spec>)}</div>

        {row.description && (
          <details className="border-t border-rule pt-2 font-mono text-[10px] text-ink-2">
            <summary className="cursor-pointer uppercase tracking-[0.12em]">descrição completa</summary>
            <p className="mt-1 max-h-64 overflow-y-auto whitespace-pre-line break-words leading-relaxed">
              {row.description}
            </p>
          </details>
        )}
        {d.features?.length ? (
          <details className="font-mono text-[10px] text-ink-2">
            <summary className="cursor-pointer uppercase tracking-[0.12em]">
              opcionais ({d.features.length})
            </summary>
            <p className="mt-1 break-words leading-relaxed">{d.features.join(" · ")}</p>
          </details>
        ) : null}
        {d.sellerHighlights?.length ? (
          <details className="font-mono text-[10px] text-ink-2">
            <summary className="cursor-pointer uppercase tracking-[0.12em]">
              diferenciais do vendedor ({d.sellerHighlights.length})
            </summary>
            <p className="mt-1 break-words leading-relaxed">{d.sellerHighlights.join(" · ")}</p>
          </details>
        ) : null}
        {d.additionalInfo?.length ? (
          <details className="font-mono text-[10px] text-ink-2" open>
            <summary className="cursor-pointer uppercase tracking-[0.12em]">informações adicionais</summary>
            <p className="mt-1 break-words leading-relaxed">{d.additionalInfo.join(" · ")}</p>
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
  initialRows,
  total,
  saved,
  updatedLabel,
  cars,
  years,
  collectCars,
  sources,
  sellers,
}: {
  initialRows: ConsultaRow[];
  total: number;
  saved: number;
  updatedLabel: string;
  cars: { key: string; label: string }[];
  years: number[];
  collectCars: { key: string; label: string }[];
  sources: { key: string; label: string }[];
  sellers: { key: string; label: string }[];
}) {
  const [carKey, setCarKey] = useState("");
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("todas");
  const [seller, setSeller] = useState("");
  const [minYear, setMinYear] = useState("");
  const [maxYear, setMaxYear] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxKm, setMaxKm] = useState("");
  const [sort, setSort] = useState("relevantes");
  const [rows, setRows] = useState(initialRows);
  const [count, setCount] = useState(total);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [gallery, setGallery] = useState<{ photos: string[]; title: string; index: number } | null>(null);
  const [showTop, setShowTop] = useState(false);
  const sentinel = useRef<HTMLDivElement | null>(null);
  const offset = useRef(initialRows.length);
  const exhausted = useRef(initialRows.length >= total);
  const loadingRef = useRef(false);
  const started = useRef(false);

  const params = useCallback(
    (from: number) => {
      const search = new URLSearchParams();
      const filters = { car: carKey, q: query, source, seller, minYear, maxYear, maxPrice, maxKm, sort };
      for (const [key, value] of Object.entries(filters)) {
        if (value && value !== "todas") search.set(key, value);
      }
      search.set("offset", String(from));
      search.set("limit", String(PAGE_SIZE));
      return search;
    },
    [carKey, query, source, seller, minYear, maxYear, maxPrice, maxKm, sort],
  );

  const load = useCallback(
    async (reset: boolean) => {
      if (loadingRef.current || (!reset && exhausted.current)) return;
      loadingRef.current = true;
      setLoading(true);
      setError("");
      const from = reset ? 0 : offset.current;
      try {
        const response = await fetch(`/api/consulta?${params(from)}`, { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: { rows: ConsultaRow[]; total: number } = await response.json();
        setRows((previous) => (reset ? data.rows : [...previous, ...data.rows]));
        setCount(data.total);
        offset.current = from + data.rows.length;
        exhausted.current = offset.current >= data.total || data.rows.length < PAGE_SIZE;
      } catch {
        setError("não foi possível carregar os anúncios.");
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [params],
  );

  useEffect(() => {
    if (!started.current) {
      started.current = true;
      return;
    }
    setRows([]);
    offset.current = 0;
    exhausted.current = false;
    void load(true);
  }, [load]);

  useEffect(() => {
    const target = sentinel.current;
    if (!target || loading || error || rows.length >= count) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void load(false);
      },
      { rootMargin: "400px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [load, loading, error, rows.length, count]);

  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 500);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const openGallery = useCallback<OpenGallery>((photos, title, index) => {
    if (photos.length) setGallery({ photos, title, index });
  }, []);
  const closeGallery = useCallback((index?: number, keepOpen?: boolean) => {
    if (keepOpen && index != null) {
      setGallery((current) => (current ? { ...current, index } : current));
      return;
    }
    setGallery(null);
  }, []);

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-3">
        <div>
          <h1 className="font-display text-4xl leading-none">consulta de anúncios</h1>
          <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
            {saved} anúncios salvos · foto, descrição, specs e preço por loja
          </p>
        </div>
        <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-2">
          atualizado {updatedLabel}
        </p>
      </div>

      {collectCars.length > 0 && (
        <details className="mt-4 border border-rule bg-paper px-3 py-2">
          <summary className="cursor-pointer font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
            em busca pela extensão · {collectCars.length} modelos · clique para expandir
          </summary>
          <div className="mt-2 flex flex-wrap gap-2 border-t border-rule pt-2">
            {collectCars.map((car) => (
              <button
                key={car.key}
                type="button"
                onClick={() => setCarKey(carKey === car.key ? "" : car.key)}
                className={`border px-2 py-1 font-mono text-[9px] uppercase tracking-[0.1em] ${
                  carKey === car.key ? "border-accent bg-accent text-paper" : "border-rule text-ink-2"
                }`}
              >
                {car.label}
              </button>
            ))}
          </div>
        </details>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="h-fit space-y-4 border border-rule bg-paper p-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:overscroll-contain">
          <h2 className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">filtros</h2>
          <label className="block min-w-0">
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">modelo analisado</span>
            <select
              value={carKey}
              onChange={(e) => setCarKey(e.target.value)}
              className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
            >
              <option value="">todos os modelos</option>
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
          <div className="grid grid-cols-2 gap-2">
            <label className="block min-w-0">
              <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">ano de</span>
              <select
                value={minYear}
                onChange={(e) => setMinYear(e.target.value)}
                className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
              >
                <option value="">todos</option>
                {years.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="block min-w-0">
              <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">ano até</span>
              <select
                value={maxYear}
                onChange={(e) => setMaxYear(e.target.value)}
                className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
              >
                <option value="">todos</option>
                {years.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          </div>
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
          <label className="block min-w-0">
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">ordenação</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
            >
              <option value="relevantes">mais relevantes</option>
              <option value="recentes">mais recentes</option>
              <option value="menor-preco">menor preço</option>
              <option value="maior-preco">maior preço</option>
              <option value="menor-km">menor km</option>
            </select>
          </label>
          <div>
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">fonte</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {[{ key: "todas", label: "todas" }, ...sources].map(({ key, label: text }) => (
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
          </div>
          <label className="block min-w-0">
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2">
              loja · {sellers.length} com anúncios
            </span>
            <select
              value={seller}
              onChange={(e) => setSeller(e.target.value)}
              className="mt-1 w-full min-w-0 border border-rule bg-paper px-2 py-2 text-xs"
            >
              <option value="">todas as lojas</option>
              {sellers.map(({ key, label: text }) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
          </label>
        </aside>

        <section className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
            exibindo {rows.length} de {count} anúncios
          </p>
          {rows.length ? (
            <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {rows.map((row) => <OfferCard key={row.id} row={row} onOpen={openGallery} />)}
            </div>
          ) : !loading ? (
            <p className="mt-3 border border-dashed border-rule px-6 py-16 text-center font-mono text-[11px] text-ink-2">
              nenhum anúncio com esses filtros.
            </p>
          ) : null}
          <div ref={sentinel} className="min-h-1" aria-hidden="true" />
          {loading && (
            <p className="py-6 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
              carregando mais anúncios…
            </p>
          )}
          {error && (
            <p className="py-6 text-center font-mono text-[10px] text-warn">
              {error}{" "}
              <button type="button" onClick={() => void load(false)} className="underline">
                tentar novamente
              </button>
            </p>
          )}
        </section>
      </div>

      {showTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="voltar ao topo"
          className="fixed bottom-6 right-6 z-40 border border-accent bg-paper px-3 py-3 font-mono text-[10px] uppercase tracking-[0.12em] text-accent shadow-lg"
        >
          ↑ topo
        </button>
      )}
      <Gallery gallery={gallery} onClose={closeGallery} />
    </div>
  );
}
