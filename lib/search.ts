import { lease, markFailure } from "./keys";

export type SearchHit = { title: string; url: string; content: string };

/**
 * Tavily: 1.000 créditos/mês grátis, 1 por busca (search_depth "basic").
 * Sem a busca, nenhuma oferta é considerada verificada.
 * Duas tentativas: se a chave estiver em 429/403/5xx, a próxima saudável assume.
 */
export async function webSearch(query: string, maxResults = 6): Promise<SearchHit[]> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const slot = await lease("tavily");
    try {
      const res = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${slot.key}`,
        },
        body: JSON.stringify({
          query,
          max_results: maxResults,
          search_depth: "basic",
          include_answer: false,
          include_raw_content: false,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        const err = new Error(`Tavily respondeu ${res.status}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }

      const data = (await res.json()) as {
        results?: { title?: string; url?: string; content?: string }[];
      };
      return (data.results ?? [])
        .filter((r) => typeof r.url === "string" && /^https?:\/\//i.test(r.url))
        .map((r) => ({
          title: (r.title ?? "").slice(0, 140),
          url: (r.url as string).trim(),
          content: (r.content ?? "").replace(/\s+/g, " ").slice(0, 400),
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
      await markFailure("tavily", slot.slot, status === 429 ? 120 : 60);
      if (!retryable) throw err;
    }
  }
  throw lastError;
}
