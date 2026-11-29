import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { parseWeights, toCsv } from "@/lib/export";
import { dateTimeBR } from "@/lib/format";
import { cleanDetails, isDeal } from "@/lib/pure";
import { analyzedCars, getAnalysis, groupAnalyzedCars } from "@/lib/queries";
import { CRITERIA, cleanWeights, composite } from "@/lib/ranking";
import { rankingState } from "@/lib/schema";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Row = NonNullable<Awaited<ReturnType<typeof getAnalysis>>>;

const HEADER = [
  "posicao",
  "marca",
  "modelo",
  "ano",
  "combustivel",
  "codigo_fipe",
  "orcamento",
  "fipe",
  "mediana_mercado",
  "preco_atual",
  "preco_score",
  "nota_final",
  ...CRITERIA.map((c) => `nota_${c.id}`),
  ...CRITERIA.map((c) => `justificativa_${c.id}`),
  "ipva_valor",
  "ipva_percentual",
  "ipva_estado",
  "revisao_10mil_km",
  "manutencao_pecas",
  "manutencao_nota",
  "consumo_cidade_km_l",
  "consumo_estrada_km_l",
  "consumo_fonte",
  "motor",
  "potencia_cv",
  "torque_nm",
  "zero_a_100_s",
  "velocidade_max_kmh",
  "peso_kg",
  "relacao_peso_cv",
  "desempenho_fonte",
  "pontos_bons",
  "pontos_ruins",
  "resumo",
  "ofertas_dominios",
  "ofertas_destaque",
  "ofertas",
  "atualizado_em",
];

const oneDecimal = (n: number | null | undefined) =>
  n == null ? null : Math.round(n * 10) / 10;

function carRow(pos: number, row: Row, weights: Record<string, number>) {
  const { car, analysis, scores, scoreMap, offers, price } = row;
  const meta = (analysis.meta ?? {}) as { summary?: string; details?: unknown };
  const details = cleanDetails(meta.details, { model: car.model, year: car.year });
  const byCriterion = new Map(scores.map((s) => [s.criterion, s]));

  return [
    pos,
    car.brand,
    car.model,
    car.year,
    car.fuel ?? "",
    car.fipeCode ?? "",
    analysis.budget,
    analysis.fipePrice,
    analysis.marketMedian,
    price,
    oneDecimal(scoreMap.preco),
    oneDecimal(composite(scoreMap, weights)),
    ...CRITERIA.map((c) => oneDecimal(scoreMap[c.id])),
    ...CRITERIA.map((c) =>
      c.id === "preco"
        ? `FIPE ${analysis.fipePrice ?? "n/d"} · mercado ${analysis.marketMedian ?? "n/d"} · âncora 10 até metade do orçamento`
        : c.id === "consumo"
          ? `${details?.consumo?.cidade ?? "n/d"} km/l cidade · âncora 5 em 10–12, 10 em 16+ · calculado`
          : (byCriterion.get(c.id)?.rationale ?? ""),
    ),
    details?.ipva?.valor ?? null,
    details?.ipva?.percentual ?? null,
    details?.ipva?.estado ?? "",
    details?.manutencao?.revisao ?? null,
    details?.manutencao?.pecas ?? "",
    details?.manutencao?.nota ?? null,
    details?.consumo?.cidade ?? null,
    details?.consumo?.estrada ?? null,
    details?.consumo?.fonte ?? "",
    details?.desempenho?.motor ?? "",
    details?.desempenho?.potencia ?? null,
    details?.desempenho?.torque ?? null,
    details?.desempenho?.zeroA100 ?? null,
    details?.desempenho?.velocidadeMax ?? null,
    details?.desempenho?.peso ?? null,
    details?.desempenho?.peso != null && details?.desempenho?.potencia
      ? Math.round(details.desempenho.peso / details.desempenho.potencia)
      : null,
    details?.desempenho?.fonte ?? "",
    details?.observacoes?.bons.join(" · ") ?? "",
    details?.observacoes?.ruins.join(" · ") ?? "",
    meta.summary ?? "",
    [...new Set(offers.map((o) => o.source).filter(Boolean))].join(" / ") || "n/d",
    offers
      .filter((o) => isDeal(o.price, analysis.fipePrice) && !o.auction && o.url)
      .sort((a, b) => (a.price as number) - (b.price as number))
      .map((o) => [o.title, o.price ?? "s/ preço", o.source ?? "", o.url].join(" | "))
      .join(" / "),
    offers
      .map((o) =>
        [
          o.title,
          o.price ?? "s/ preço",
          o.source ?? "",
          o.url ?? "sem url",
          dateTimeBR(o.capturedAt),
        ].join(" | "),
      )
      .join(" / "),
    dateTimeBR(analysis.finishedAt ?? analysis.createdAt),
  ];
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") ?? "ranking";
  // Sem `w`, o CSV segue os mesmos pesos salvos do pátio — não os padrões de fábrica.
  const rawWeights = url.searchParams.get("w");
  const [saved] = rawWeights
    ? []
    : await db()
        .select({ weights: rankingState.weights })
        .from(rankingState)
        .where(eq(rankingState.id, 1))
        .limit(1);
  const weights = rawWeights ? parseWeights(rawWeights) : cleanWeights(saved?.weights ?? undefined);

  let rows: Row[] = [];
  let filename = "carai.csv";

  if (scope === "analise") {
    const id = Number(url.searchParams.get("id"));
    const row = Number.isInteger(id) && id > 0 ? await getAnalysis(id) : null;
    if (!row) return Response.json({ error: "análise não encontrada" }, { status: 404 });
    rows = [row];
    filename = `carai-ficha-${id}.csv`;
  } else if (scope === "comparativo") {
    const ids = ["a", "b"]
      .map((key) => Number(url.searchParams.get(key)))
      .filter((n) => Number.isInteger(n) && n > 0);
    const found = await Promise.all(ids.map((id) => getAnalysis(id)));
    rows = found.filter((row): row is Row => row !== null);
    if (rows.length < 2) {
      return Response.json({ error: "informe os carros a e b" }, { status: 400 });
    }
    filename = `carai-comparativo-${ids[0]}-${ids[1]}.csv`;
  } else {
    const top = Math.min(Math.max(Number(url.searchParams.get("top")) || 30, 1), 100);
    const ranked = groupAnalyzedCars(await analyzedCars())
      .filter((row) => row.analysis.status === "complete" || row.analysis.status === "partial")
      .map((row) => ({ id: row.analysis.id, score: composite(row.scores, weights) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, top);
    const found = await Promise.all(ranked.map((row) => getAnalysis(row.id)));
    rows = found.filter((row): row is Row => row !== null);
    filename = `carai-ranking-${new Date().toISOString().slice(0, 10)}.csv`;
  }

  const nd = (v: unknown) => (v == null || v === "" ? "n/d" : v);
  return new Response(
    toCsv([HEADER, ...rows.map((row, i) => carRow(i + 1, row, weights).map(nd))]),
    {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
      },
    },
  );
}
