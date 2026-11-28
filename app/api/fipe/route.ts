import { brands, models, modelsByYear, price, years } from "@/lib/fipe";

const NUM = /^\d+$/;
const YEAR = /^[\d-]{2,10}$/;
const FULL_YEAR = /^(19|20)\d{2}$/;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind");

  try {
    if (kind === "brands") return Response.json(await brands());

    const brand = params.get("brand") ?? "";
    if (!NUM.test(brand)) return Response.json({ error: "brand inválido" }, { status: 400 });

    if (kind === "models") return Response.json(await models(brand));

    if (kind === "models-by-year") {
      const wantedYear = params.get("year") ?? "";
      if (!FULL_YEAR.test(wantedYear)) {
        return Response.json({ error: "ano inválido" }, { status: 400 });
      }
      const found = await modelsByYear(
        brand,
        Number(wantedYear),
        params.get("q") ?? "",
      );
      return Response.json(found);
    }

    const model = params.get("model") ?? "";
    if (!NUM.test(model)) return Response.json({ error: "model inválido" }, { status: 400 });

    if (kind === "years") return Response.json(await years(brand, model));

    const year = params.get("year") ?? "";
    if (!YEAR.test(year)) return Response.json({ error: "year inválido" }, { status: 400 });

    if (kind === "price") return Response.json(await price(brand, model, year));

    return Response.json({ error: "kind inválido" }, { status: 400 });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502 });
  }
}
