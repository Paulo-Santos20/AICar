import { ConsultaBoard } from "@/components/ConsultaBoard";
import { consultaMeta, CONSULTA_PAGE_SIZE, queryConsulta } from "@/lib/consulta";

export const dynamic = "force-dynamic";

/** Snapshot inicial de 20 anúncios; o resto vem da API ao rolar a página. */
export default async function ConsultaPage() {
  const [meta, firstPage] = await Promise.all([
    consultaMeta(),
    queryConsulta({ sort: "relevantes" }, 0, CONSULTA_PAGE_SIZE),
  ]);

  return (
    <ConsultaBoard
      initialRows={firstPage.rows}
      total={firstPage.total}
      saved={meta.saved}
      updatedLabel={meta.updatedLabel}
      cars={meta.cars}
      years={meta.years}
      collectCars={meta.collectCars}
      sources={meta.sources}
      sellers={meta.sellers}
    />
  );
}
