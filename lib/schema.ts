import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type Weights = Record<string, number>;
export type AnalysisJobPayload = {
  car: {
    brand: string;
    model: string;
    year: number;
    version?: string | null;
    fuel?: string | null;
    fipeCode?: string | null;
  };
  fipe?: { brand: string; model: string; year: string } | null;
  minYear?: number;
  budget: number;
  weights?: Weights;
};
export type PriceJobPayload = { analysisId: number };
export type QueuedPayload = AnalysisJobPayload | PriceJobPayload;
export type Completeness = {
  criteria: string;
  offers: string;
  missing: string[];
};

export type OfferDetails = {
  // schema=2 marca detalhe já enriquecido pelo fluxo completo (evita refetch infinito).
  schema?: number;
  photoCount?: number;
  detailAt?: string;
  version?: string;
  city?: string;
  state?: string;
  color?: string;
  fuel?: string;
  gearbox?: string;
  seller?: string;
  power?: string;
  steering?: string;
  doors?: string;
  plateEnd?: string;
  gnv?: string;
  features?: string[];
  sellerHighlights?: string[];
  additionalInfo?: string[];
};

export const cars = pgTable(
  "cars",
  {
    id: serial("id").primaryKey(),
    fipeCode: text("fipe_code"),
    brand: text("brand").notNull(),
    model: text("model").notNull(),
    version: text("version"),
    year: integer("year").notNull(),
    fuel: text("fuel"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  // Mesma chave do dedup em runAnalysis. coalesce evita NULL duplicar no Postgres.
  (t) => [
    uniqueIndex("cars_brand_model_year_version_idx").on(
      t.brand,
      t.model,
      t.year,
      sql`coalesce(${t.version}, '')`,
    ),
  ],
);

export const analyses = pgTable("analyses", {
  id: serial("id").primaryKey(),
  carId: integer("car_id")
    .notNull()
    .references(() => cars.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("running"),
  budget: doublePrecision("budget").notNull(),
  weights: jsonb("weights").$type<Weights>().notNull(),
  fipePrice: doublePrecision("fipe_price"),
  marketMedian: doublePrecision("market_median"),
  lastPriceCheckAt: timestamp("last_price_check_at", { withTimezone: true }),
  meta: jsonb("meta").$type<Record<string, unknown>>(),
  completeness: jsonb("completeness").$type<Completeness>(),
  errorReason: text("error_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

/** Linha única (id=1): quando o ranking foi recalculado e os pesos escolhidos. */
export const rankingState = pgTable("ranking_state", {
  id: integer("id").primaryKey(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  detail: text("detail"),
  weights: jsonb("weights").$type<Weights>(),
});

export const scores = pgTable(
  "scores",
  {
    id: serial("id").primaryKey(),
    analysisId: integer("analysis_id")
      .notNull()
      .references(() => analyses.id, { onDelete: "cascade" }),
    criterion: text("criterion").notNull(),
    score: doublePrecision("score").notNull(),
    rationale: text("rationale"),
    confidence: text("confidence"),
  },
  (t) => [uniqueIndex("scores_analysis_criterion_idx").on(t.analysisId, t.criterion)],
);

export const offers = pgTable("offers", {
  id: serial("id").primaryKey(),
  analysisId: integer("analysis_id")
    .notNull()
    .references(() => analyses.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  price: doublePrecision("price"),
  url: text("url"),
  source: text("source"),
  kind: text("kind").notNull(), // fipe | grounding | manual
  verified: boolean("verified").notNull().default(false),
  condition: text("condition"), // usado | seminovo | novo
  mileageKm: integer("mileage_km"),
  mileageBand: text("mileage_band"), // zero | baixa | media | alta
  auction: boolean("auction").notNull().default(false),
  promotion: boolean("promotion").notNull().default(false),
  photos: jsonb("photos").$type<string[]>(),
  description: text("description"),
  year: integer("year"),
  details: jsonb("details").$type<OfferDetails>(),
  capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  // Um anúncio grounding pertence a uma ficha só; manual e FIPE ficam fora.
  uniqueIndex("offers_grounding_url_idx")
    .on(t.url)
    .where(sql`${t.kind} = 'grounding' and ${t.url} is not null`),
]);

export const apiKeys = pgTable(
  "api_keys",
  {
    provider: text("provider").notNull(),
    slot: integer("slot").notNull(),
    label: text("label").notNull(),
    cooldownUntil: timestamp("cooldown_until", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    calls: integer("calls").notNull().default(0),
    failures: integer("failures").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.provider, t.slot] })],
);

export const runs = pgTable("runs", {
  id: serial("id").primaryKey(),
  analysisId: integer("analysis_id")
    .notNull()
    .references(() => analyses.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  keySlot: integer("key_slot"),
  status: text("status").notNull(), // ok | partial | failed
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  latencyMs: integer("latency_ms"),
  httpStatus: integer("http_status"),
  errorCode: text("error_code"),
  attempts: integer("attempts").notNull().default(1),
  detail: text("detail"),
});

export const analysisQueue = pgTable("analysis_queue", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull(),
  kind: text("kind").notNull().default("analysis"), // analysis | price
  payload: jsonb("payload").$type<QueuedPayload>().notNull(),
  attempts: integer("attempts").notNull().default(0),
  status: text("status").notNull().default("pending"), // pending | running | done | failed
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  analysisId: integer("analysis_id"),
  error: text("error"),
});

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: serial("id").primaryKey(),
    scope: text("scope").notNull(), // analise | comparativo
    chatKey: text("chat_key").notNull(),
    role: text("role").notNull(), // user | assistant
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("chat_messages_scope_key_id_idx").on(t.scope, t.chatKey, t.id)],
);

/** Veredito comparativo salvo por par (ordem exibida) e versão dos dados. */
export const comparisons = pgTable(
  "comparisons",
  {
    id: serial("id").primaryKey(),
    pair: text("pair").notNull(),
    hash: text("hash").notNull(),
    text: text("text").notNull(),
    model: text("model").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("comparisons_pair_idx").on(t.pair)],
);

export type Car = typeof cars.$inferSelect;
export type Analysis = typeof analyses.$inferSelect;
export type Score = typeof scores.$inferSelect;
export type Offer = typeof offers.$inferSelect;
export type Run = typeof runs.$inferSelect;
export type KeySlot = typeof apiKeys.$inferSelect;
