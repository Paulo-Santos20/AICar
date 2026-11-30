/** Consulta paginada dos anúncios salvos — nunca raspa sites. */
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import { db } from "./db";
import { dateTimeBR } from "./format";
import { carFamily } from "./pure.ts";
import { automaticCarFilter, extensionCarRows } from "./queries";
import { analyses, cars, offers, type OfferDetails } from "./schema";

export const CONSULTA_PAGE_SIZE = 20;

/** Anúncio com câmbio manual detectado na ficha nunca entra na consulta. */
export const automaticOfferFilter = sql`lower(coalesce(${offers.details}->>'gearbox', '')) <> 'manual'`;

/**
 * O mesmo link costuma ser salvo em várias análises (versões/anos vizinhos).
 * A chave canônica é a URL; anúncio manual sem URL usa o próprio id.
 */
const offerKey = sql`coalesce(${offers.url}, 'manual:' || ${offers.id}::text)`;

/** Ids escolhidos: um por anúncio, mantendo a captura mais recente. */
function dedupedOfferIds(where: SQL) {
  return sql`(
    select distinct on (${offerKey}) ${offers.id}
    from ${offers}
    inner join ${analyses} on ${offers.analysisId} = ${analyses.id}
    inner join ${cars} on ${analyses.carId} = ${cars.id}
    where ${where}
    order by ${offerKey}, ${offers.capturedAt} desc, ${offers.id} desc
  )`;
}

export type ConsultaDetails = OfferDetails;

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

export type ConsultaFilters = {
  car?: string;
  q?: string;
  source?: string;
  seller?: string;
  minYear?: string;
  maxYear?: string;
  maxPrice?: string;
  maxKm?: string;
  sort?: string;
};

function positive(value: string | null | undefined): number | null {
  if (!value) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

async function whereFilters(filters: ConsultaFilters): Promise<SQL[]> {
  const conditions: SQL[] = [ne(offers.kind, "fipe"), automaticCarFilter, automaticOfferFilter];

  const [brand, name, exactYear] = (filters.car ?? "").split("|");
  if (brand && name) {
    conditions.push(eq(cars.brand, brand));
    const year = positive(exactYear);
    if (year != null) {
      conditions.push(eq(cars.model, name), eq(cars.year, year));
    } else {
      // O filtro "modelo" agrupa versões e anos pela família canônica da FIPE.
      const rows = await db()
        .select({ model: cars.model })
        .from(cars)
        .where(eq(cars.brand, brand));
      const models = [
        ...new Set(rows.map((row) => row.model).filter((model) => carFamily(brand, model) === name)),
      ];
      conditions.push(models.length ? inArray(cars.model, models) : sql`false`);
    }
  }

  const q = filters.q?.trim();
  if (q) {
    conditions.push(
      sql`concat_ws(' ', ${offers.title}, ${cars.brand}, ${cars.model}, ${cars.year}, ${offers.description}, ${offers.details}::text) ilike ${`%${q}%`}`,
    );
  }

  if (filters.source === "manual") conditions.push(eq(offers.kind, "manual"));
  else if (filters.source && filters.source !== "todas") {
    conditions.push(eq(offers.source, filters.source));
  }

  if (filters.seller) {
    conditions.push(sql`btrim(${offers.details}->>'seller') = ${filters.seller}`);
  }

  const from = positive(filters.minYear);
  const to = positive(filters.maxYear);
  if (from != null) conditions.push(sql`coalesce(${offers.year}, ${cars.year}) >= ${from}`);
  if (to != null) conditions.push(sql`coalesce(${offers.year}, ${cars.year}) <= ${to}`);

  const maxPrice = positive(filters.maxPrice);
  if (maxPrice != null) conditions.push(sql`${offers.price} <= ${maxPrice}`);

  const maxKm = positive(filters.maxKm);
  if (maxKm != null) conditions.push(sql`${offers.mileageKm} <= ${maxKm}`);

  return conditions;
}

const selection = {
  id: offers.id,
  title: offers.title,
  price: offers.price,
  url: offers.url,
  source: offers.source,
  kind: offers.kind,
  mileageKm: offers.mileageKm,
  auction: offers.auction,
  promotion: offers.promotion,
  capturedAt: offers.capturedAt,
  photos: offers.photos,
  description: offers.description,
  year: offers.year,
  details: offers.details,
  brand: cars.brand,
  model: cars.model,
  carYear: cars.year,
  fipePrice: analyses.fipePrice,
};

function orderBy(sort: string | undefined) {
  if (sort === "menor-preco") return [asc(offers.price)];
  if (sort === "maior-preco") return [desc(offers.price)];
  if (sort === "menor-km") return [asc(offers.mileageKm)];
  if (sort === "relevantes") {
    return [
      desc(offers.promotion),
      asc(sql`${offers.price} / nullif(${analyses.fipePrice}, 0)`),
      asc(offers.mileageKm),
      desc(offers.capturedAt),
    ];
  }
  return [desc(offers.capturedAt)];
}

export async function queryConsulta(
  filters: ConsultaFilters,
  offset = 0,
  limit = CONSULTA_PAGE_SIZE,
) {
  const where = and(...(await whereFilters(filters))) ?? sql`true`;
  const ids = dedupedOfferIds(where);
  const [raw, count] = await Promise.all([
    db()
      .select(selection)
      .from(offers)
      .innerJoin(analyses, eq(offers.analysisId, analyses.id))
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(and(where, sql`${offers.id} in ${ids}`))
      .orderBy(...orderBy(filters.sort))
      .limit(limit)
      .offset(offset),
    db()
      .select({ total: sql<number>`count(distinct ${offerKey})::int` })
      .from(offers)
      .innerJoin(analyses, eq(offers.analysisId, analyses.id))
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(where),
  ]);

  const rows: ConsultaRow[] = raw.map((row) => ({
    ...row,
    capturedLabel: dateTimeBR(row.capturedAt),
  }));
  return { rows, total: Number(count[0]?.total ?? 0) };
}

/** Dados imutáveis da página: carros, anos, total salvo e último capturado. */
export async function consultaMeta() {
  const [saved, carRows, yearRows, extensionRows, sourceRows, sellerRows] = await Promise.all([
    db()
      .select({
        total: sql<number>`count(distinct ${offerKey})::int`,
        latest: sql<Date | string | null>`max(${offers.capturedAt})`,
      })
      .from(offers)
      .innerJoin(analyses, eq(offers.analysisId, analyses.id))
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(and(ne(offers.kind, "fipe"), automaticCarFilter, automaticOfferFilter)),
    db()
      .select({ brand: cars.brand, model: cars.model, year: cars.year })
      .from(cars)
      .where(automaticCarFilter)
      .orderBy(cars.brand, cars.model, cars.year),
    db()
      .select({ year: offers.year, carYear: cars.year })
      .from(offers)
      .innerJoin(analyses, eq(offers.analysisId, analyses.id))
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(and(ne(offers.kind, "fipe"), automaticCarFilter, automaticOfferFilter)),
    extensionCarRows(),
    db()
      .select({ source: offers.source, n: sql<number>`count(distinct ${offerKey})::int` })
      .from(offers)
      .innerJoin(analyses, eq(offers.analysisId, analyses.id))
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(and(ne(offers.kind, "fipe"), automaticCarFilter, automaticOfferFilter))
      .groupBy(offers.source)
      .orderBy(desc(sql`count(distinct ${offerKey})`)),
    db()
      .select({
        seller: sql<string>`btrim(${offers.details}->>'seller')`,
        n: sql<number>`count(distinct ${offerKey})::int`,
      })
      .from(offers)
      .innerJoin(analyses, eq(offers.analysisId, analyses.id))
      .innerJoin(cars, eq(analyses.carId, cars.id))
      .where(and(ne(offers.kind, "fipe"), automaticCarFilter, automaticOfferFilter, sql`nullif(btrim(${offers.details}->>'seller'), '') is not null`))
      .groupBy(sql`btrim(${offers.details}->>'seller')`)
      .orderBy(desc(sql`count(distinct ${offerKey})`)),
  ]);

  const seen = new Set<string>();
  const options = carRows.flatMap((car) => {
    const family = carFamily(car.brand, car.model);
    const key = `${car.brand}|${family}`;
    if (!family || seen.has(key)) return [];
    seen.add(key);
    return [{ key, label: `${car.brand} ${family}` }];
  });
  const years = [
    ...new Set(yearRows.map((row) => row.year ?? row.carYear).filter((year): year is number => Boolean(year))),
  ].sort((a, b) => b - a);

  const collectSeen = new Set<string>();
  const collectCars = extensionRows.flatMap(({ c }) => {
    const family = carFamily(c.brand, c.model);
    const key = `${c.brand}|${family}`;
    if (!family || collectSeen.has(key)) return [];
    collectSeen.add(key);
    return [{ key, label: `${c.brand} ${family}` }];
  });

  const sources = sourceRows
    .filter((row) => Boolean(row.source))
    .map((row) => ({ key: row.source as string, label: `${row.source} · ${row.n}` }));
  const sellers = sellerRows
    .filter((row) => Boolean(row.seller))
    .map((row) => ({ key: row.seller, label: `${row.seller} · ${row.n}` }));

  return {
    saved: Number(saved[0]?.total ?? 0),
    updatedLabel: dateTimeBR(saved[0]?.latest),
    cars: options,
    years,
    collectCars,
    sources,
    sellers,
  };
}
