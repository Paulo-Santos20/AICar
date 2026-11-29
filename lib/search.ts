import { lease, markFailure } from "./keys";

export type SearchHit = { title: string; url: string; content: string; raw?: string };

export type SearchOptions = {
  domains?: string[];
  country?: "brazil";
  maxAgeHours?: number;
  rawContent?: boolean;
};

/**
 * Tavily: 1 crédito por busca (search_depth "basic"). Sem a busca, nenhuma
 * oferta é considerada verificada. Duas tentativas: 429/403/5xx troca de chave.
 * No plano free `max_age_hours` pode devolver 434 — nesse caso refaz sem ele,
 * sem consumir crédito nem marcar a chave como ruim.
 */
export async function webSearch(
  query: string,
  maxResults = 6,
  options: SearchOptions = {},
): Promise<SearchHit[]> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const slot = await lease("tavily");
    try {
      const payload: Record<string, unknown> = {
        query,
        max_results: maxResults,
        search_depth: "basic",
        include_answer: false,
        include_raw_content: options.rawContent ? "markdown" : false,
        ...(options.domains?.length
          ? { include_domains: options.domains, include_domains_mode: "restrict" }
          : {}),
        ...(options.country ? { country: options.country } : {}),
        ...(options.maxAgeHours ? { max_age_hours: options.maxAgeHours } : {}),
      };
      const post = (body: Record<string, unknown>) =>
        fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${slot.key}`,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(10000),
        });

      let res = await post(payload);
      if (res.status === 434 && options.maxAgeHours) {
        const withoutAge = { ...payload };
        delete withoutAge.max_age_hours;
        res = await post(withoutAge);
      }

      if (!res.ok) {
        const err = new Error(`Tavily respondeu ${res.status}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }

      const data = (await res.json()) as {
        results?: { title?: string; url?: string; content?: string; raw_content?: string }[];
      };
      return (data.results ?? [])
        .filter((r) => typeof r.url === "string" && /^https?:\/\//i.test(r.url))
        .map((r) => ({
          title: (r.title ?? "").slice(0, 140),
          url: (r.url as string).trim(),
          content: (r.content ?? "").replace(/\s+/g, " ").slice(0, 400),
          raw: (r.raw_content ?? "").replace(/\s+/g, " ").slice(0, 2500) || undefined,
        }));
    } catch (err) {
      lastError = err;
      const status = (err as Error & { status?: number }).status;
      const retryable =
        status === undefined ||
        status === 429 ||
        status === 403 ||
        status >= 500 ||
        err instanceof TypeError ||
        err instanceof DOMException;
      if (status !== 434) await markFailure("tavily", slot.slot, status === 429 ? 120 : 60);
      if (!retryable) throw err;
    }
  }
  throw lastError;
}
