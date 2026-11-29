import {
  CONSULTA_PAGE_SIZE,
  queryConsulta,
  type ConsultaFilters,
} from "@/lib/consulta";

export const dynamic = "force-dynamic";

/** Página de anúncios filtrada no banco; a consulta nunca raspa os sites. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const filters: ConsultaFilters = {
    car: params.get("car") ?? "",
    q: params.get("q") ?? "",
    source: params.get("source") ?? "",
    seller: params.get("seller") ?? "",
    minYear: params.get("minYear") ?? "",
    maxYear: params.get("maxYear") ?? "",
    maxPrice: params.get("maxPrice") ?? "",
    maxKm: params.get("maxKm") ?? "",
    sort: params.get("sort") ?? "",
  };
  const offset = Math.max(0, Number(params.get("offset")) || 0);
  const limit = Math.min(60, Math.max(1, Number(params.get("limit")) || CONSULTA_PAGE_SIZE));

  const { rows, total } = await queryConsulta(filters, offset, limit);
  return Response.json({ rows, total, offset, limit });
}
