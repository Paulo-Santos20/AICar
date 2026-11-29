import { and, eq, sql } from "drizzle-orm";
import { removeDeadOffers } from "@/lib/collect";
import { parseWebmotorsSearchIds } from "@/lib/collectParsers.ts";
import { cronAuthorized } from "@/lib/cron";
import { db } from "@/lib/db";
import { offers } from "@/lib/schema";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const GROUP_LIMIT = 4;
const SEARCH_PAGES = 8;

/** r.jina.ai devolve markdown puro ou um envelope com `data.content`. */
function jinaPayload(text: string) {
  let raw = text;
  try {
    const outer = JSON.parse(raw) as { data?: { content?: unknown } };
    if (typeof outer?.data?.content === "string") raw = outer.data.content;
  } catch {
    /* markdown puro */
  }
  const marker = "Markdown Content:";
  const at = raw.indexOf(marker);
  return at >= 0 ? raw.slice(at + marker.length).trimStart() : raw;
}

async function liveIds(brand: string, model: string) {
  const ids = new Set<number>();
  const searchUrl = `https://www.webmotors.com.br/carros/pe/${brand}/${model}?tipoveiculo=carros&estadocidade=Pernambuco&marca1=${brand}&modelo1=${model}&page=1`;
  for (let page = 1; page <= SEARCH_PAGES; page++) {
    const params = new URLSearchParams({
      url: searchUrl,
      displayPerPage: "47",
      actualPage: String(page),
      showMenu: "true",
      showCount: "true",
      showBreadCrumb: "true",
      order: "1",
      mediaZeroKm: "true",
    });
    const api = `https://www.webmotors.com.br/api/search/car?${params}`;
    try {
      const response = await fetch(`https://r.jina.ai/http://${api.slice("https://".length)}`);
      if (!response.ok) break;
      const raw = jinaPayload(await response.text());
      let totalPages = SEARCH_PAGES;
      try {
        totalPages = Number((JSON.parse(raw) as { Pagination?: { PageTotal?: number } }).Pagination?.PageTotal) || SEARCH_PAGES;
      } catch {
        /* sem paginação: usa o limite */
      }
      // Estoque maior que o limite não pode ser comparado por inteiro: não apaga nada.
      if (totalPages > SEARCH_PAGES) return new Set();
      const found = parseWebmotorsSearchIds(raw);
      found.forEach((id) => ids.add(id));
      if (found.length < 47 || page >= totalPages) break;
    } catch {
      break;
    }
  }
  return ids;
}

/** Compara o estoque Webmotors salvo com a busca; anúncio ausente é vendido/saiu do ar. */
export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  const raw = Number(new URL(request.url).searchParams.get("offset") ?? 0);
  const offset = Number.isInteger(raw) && raw >= 0 ? raw : 0;

  const rows = await db()
    .select({ analysisId: offers.analysisId, url: offers.url })
    .from(offers)
    .where(
      and(
        eq(offers.source, "webmotors.com.br"),
        eq(offers.kind, "grounding"),
        sql`${offers.url} is not null`,
      ),
    );

  const groups = new Map<
    string,
    { analysisId: number; brand: string; model: string; urls: { id: number; url: string }[] }
  >();
  for (const row of rows) {
    if (!row.url) continue;
    const path = row.url.match(/webmotors\.com\.br\/comprar\/([^/]+)\/([^/]+)\//);
    const id = Number(row.url.match(/(\d+)\/?$/)?.[1]);
    if (!path || !Number.isInteger(id)) continue;
    const key = `${row.analysisId}|${path[1]}|${path[2]}`;
    const group = groups.get(key) ?? {
      analysisId: row.analysisId,
      brand: path[1],
      model: path[2],
      urls: [],
    };
    group.urls.push({ id, url: row.url });
    groups.set(key, group);
  }

  const all = [...groups.values()];
  const batch = all.slice(offset, offset + GROUP_LIMIT);
  let removed = 0;
  for (const group of batch) {
    const ids = await liveIds(group.brand, group.model);
    if (!ids.size) continue; // busca indisponível nunca apaga anúncio
    const missing = group.urls.filter((offer) => !ids.has(offer.id));
    if (missing.length) {
      removed += (await removeDeadOffers(missing.map((o) => o.url), group.analysisId, "vendido")).removed;
    }
  }
  const next = offset + batch.length;
  return Response.json({ checked: batch.length, removed, groups: all.length, next, done: next >= all.length });
}
