/** Histórico de preço guardado em analyses.meta.priceWatch — sem coluna nova. */
import { canonicalUrl } from "./pure.ts";

export type PriceEvent = {
  at: string; // ISO UTC
  event: "captura" | "preco" | "sumiu" | "voltou";
  price: number | null;
  median: number | null;
  source: string | null;
};

export type TrackedOffer = {
  key: string; // canonicalUrl(url) ou manual:<id>
  title: string;
  url: string | null;
  source: string | null;
  status: "ativo" | "sumiu";
  price: number | null; // último preço conhecido, sobrevive ao sumiço
  median: number | null; // última mediana conhecida
  firstAt: string;
  lastSeenAt: string;
  disappearedAt: string | null;
  events: PriceEvent[];
};

export type PriceWatch = {
  updatedAt: string;
  offers: TrackedOffer[];
};

export type OfferLike = {
  id?: number;
  title: string;
  url?: string | null;
  source?: string | null;
  price?: number | null;
  capturedAt?: Date | string | null;
  auction?: boolean | null;
  kind?: string | null;
};

// ponytail: teto fixo mantém o jsonb pequeno; migrate para tabela se virar auditoria.
const MAX_EVENTS = 24;
const MAX_OFFERS = 200;

function numberOrNull(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function textOrNull(value: unknown) {
  return typeof value === "string" && value ? value : null;
}

function iso(value: unknown, fallback: Date) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) return parsed.toISOString();
  }
  return fallback.toISOString();
}

function eventOf(value: unknown, fallback: string): PriceEvent {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const event = raw.event;
  return {
    at: typeof raw.at === "string" ? raw.at : fallback,
    event:
      event === "preco" || event === "sumiu" || event === "voltou" ? event : "captura",
    price: numberOrNull(raw.price),
    median: numberOrNull(raw.median),
    source: textOrNull(raw.source),
  };
}

function readOffers(prior: unknown, fallback: string): TrackedOffer[] {
  if (!prior || typeof prior !== "object") return [];
  const offers = (prior as { offers?: unknown }).offers;
  if (!Array.isArray(offers)) return [];
  return offers.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const raw = value as Record<string, unknown>;
    if (typeof raw.key !== "string" || !raw.key) return [];
    const events = Array.isArray(raw.events)
      ? raw.events.map((event) => eventOf(event, fallback)).slice(-MAX_EVENTS)
      : [];
    return [
      {
        key: raw.key,
        title: typeof raw.title === "string" ? raw.title : "anúncio",
        url: textOrNull(raw.url),
        source: textOrNull(raw.source),
        status: raw.status === "sumiu" ? ("sumiu" as const) : ("ativo" as const),
        price: numberOrNull(raw.price),
        median: numberOrNull(raw.median),
        firstAt: typeof raw.firstAt === "string" ? raw.firstAt : fallback,
        lastSeenAt: typeof raw.lastSeenAt === "string" ? raw.lastSeenAt : fallback,
        disappearedAt: textOrNull(raw.disappearedAt),
        events,
      },
    ];
  });
}

function keyOf(offer: OfferLike) {
  return canonicalUrl(offer.url ?? null) ?? `manual:${offer.id ?? "novo"}`;
}

function usable(offer: OfferLike) {
  return (
    offer.kind !== "fipe" &&
    !offer.auction &&
    typeof offer.price === "number" &&
    Number.isFinite(offer.price) &&
    offer.price > 0
  );
}

function byKey(offers: OfferLike[]) {
  const map = new Map<string, OfferLike>();
  for (const offer of offers) {
    if (!usable(offer)) continue;
    const key = keyOf(offer);
    if (!map.has(key)) map.set(key, offer);
  }
  return map;
}

/** Reconcilia o estoque antes/depois; nada é buscado na rede. */
export function recordPriceWatch(
  prior: unknown,
  before: OfferLike[],
  after: OfferLike[],
  median: number | null,
  now = new Date(),
): PriceWatch {
  const at = now.toISOString();
  const tracked = new Map(readOffers(prior, at).map((offer) => [offer.key, offer]));
  const beforeMap = byKey(before);
  const afterMap = byKey(after);

  for (const key of new Set([...beforeMap.keys(), ...afterMap.keys()])) {
    const old = beforeMap.get(key);
    const current = afterMap.get(key);
    const seed = current ?? old;
    if (!seed) continue;

    const entry: TrackedOffer = tracked.get(key) ?? {
      key,
      title: seed.title,
      url: seed.url ?? null,
      source: seed.source ?? null,
      status: "ativo",
      price: seed.price ?? null,
      median,
      firstAt: iso(seed.capturedAt, now),
      lastSeenAt: iso(seed.capturedAt, now),
      disappearedAt: null,
      events: [],
    };

    if (!entry.events.length) {
      entry.events.push({
        at: iso(seed.capturedAt, now),
        event: "captura",
        price: seed.price ?? null,
        median: entry.median,
        source: seed.source ?? null,
      });
    }

    if (current) {
      if (entry.status === "sumiu") {
        entry.events.push({
          at,
          event: "voltou",
          price: current.price ?? null,
          median,
          source: current.source ?? null,
        });
        entry.disappearedAt = null;
      } else if (entry.price !== (current.price ?? null)) {
        entry.events.push({
          at,
          event: "preco",
          price: current.price ?? null,
          median,
          source: current.source ?? null,
        });
      }
      entry.status = "ativo";
      entry.title = current.title;
      entry.url = current.url ?? null;
      entry.source = current.source ?? null;
      entry.price = current.price ?? null;
      entry.median = median;
      entry.lastSeenAt = at;
    } else if (old && entry.status !== "sumiu") {
      entry.events.push({
        at,
        event: "sumiu",
        price: entry.price,
        median,
        source: old.source ?? null,
      });
      entry.status = "sumiu";
      entry.disappearedAt = at;
    }

    entry.events = entry.events.slice(-MAX_EVENTS);
    tracked.set(key, entry);
  }

  let offers = [...tracked.values()];
  if (offers.length > MAX_OFFERS) {
    // Sumiu primeiro: é o último preço conhecido que não volta mais.
    offers = offers
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === "sumiu" ? -1 : 1;
        return Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt);
      })
      .slice(0, MAX_OFFERS);
  }
  offers.sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
  return { updatedAt: at, offers };
}
