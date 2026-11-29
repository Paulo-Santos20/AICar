import type { Provider, Slot } from "./env";
import { lease, markFailure } from "./keys";

export { extractJson } from "./pure";

export class KeyError extends Error {
  status: number;
  retryAfter?: number;

  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export type LlmResult = {
  text: string;
  sources: string[];
  model: string;
  slot: number;
  label: string;
  attempts: number;
};

async function withKeys<T>(
  provider: Provider,
  fn: (slot: Slot) => Promise<T>,
  attempts = 3,
): Promise<{ value: T; slot: Slot; attempts: number }> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    const slot = await lease(provider);
    try {
      return { value: await fn(slot), slot, attempts: i + 1 };
    } catch (err) {
      lastError = err;
      // Só a chave culpa se a falha for dela. Resposta vazia/parse quebrado
      // não pode colocar 5 chaves saudáveis em cooldown de 60 s.
      const keyError = err instanceof KeyError;
      const network = err instanceof TypeError || err instanceof DOMException;
      if (!keyError && !network) throw err;
      const status = keyError ? err.status : 0;
      const retryable = status === 0 || status === 429 || status === 403 || status >= 500;
      if (!retryable) throw err;
      const wait = keyError && err.retryAfter ? err.retryAfter : 60;
      await markFailure(provider, slot.slot, wait);
    }
  }
  throw lastError;
}

/** Schema nativo do Gemini: sem ele o modelo escreve valor sem aspas em `rationale`. */
const RESEARCH_SCHEMA = {
  type: "OBJECT",
  properties: {
    criteria: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          score: { type: "NUMBER" },
          rationale: { type: "STRING" },
          confidence: { type: "STRING" },
        },
        required: ["id", "score", "rationale", "confidence"],
      },
    },
    offers: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          price: { type: "NUMBER", nullable: true },
          url: { type: "STRING", nullable: true },
          source: { type: "STRING", nullable: true },
        },
        required: ["title"],
      },
    },
    summary: { type: "STRING", nullable: true },
    notes: { type: "STRING", nullable: true },
    details: {
      type: "OBJECT",
      nullable: true,
      properties: {
        consumo: {
          type: "OBJECT",
          properties: {
            cidade: { type: "NUMBER", nullable: true },
            estrada: { type: "NUMBER", nullable: true },
            fonte: { type: "STRING", nullable: true },
          },
        },
        desempenho: {
          type: "OBJECT",
          properties: {
            motor: { type: "STRING", nullable: true },
            potencia: { type: "NUMBER", nullable: true },
            torque: { type: "NUMBER", nullable: true },
            zeroA100: { type: "NUMBER", nullable: true },
            velocidadeMax: { type: "NUMBER", nullable: true },
            peso: { type: "NUMBER", nullable: true },
            fonte: { type: "STRING", nullable: true },
          },
        },
        ipva: {
          type: "OBJECT",
          properties: {
            percentual: { type: "NUMBER", nullable: true },
            valor: { type: "NUMBER", nullable: true },
            estado: { type: "STRING", nullable: true },
          },
        },
        manutencao: {
          type: "OBJECT",
          properties: {
            revisao: { type: "NUMBER", nullable: true },
            pecas: { type: "STRING", nullable: true },
            nota: { type: "NUMBER", nullable: true },
          },
        },
        observacoes: {
          type: "OBJECT",
          properties: {
            bons: { type: "ARRAY", items: { type: "STRING" } },
            ruins: { type: "ARRAY", items: { type: "STRING" } },
          },
        },
      },
    },
  },
  required: ["criteria", "offers"],
};

function retryAfterSeconds(res: Response) {
  const raw = res.headers.get("retry-after");
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.min(n, 300) : undefined;
}

export async function gemini(
  prompt: string,
  schema: unknown = RESEARCH_SCHEMA,
  maxTokens = 4096,
): Promise<LlmResult> {
  const model = process.env.GEMINI_MODEL ?? "gemini-3.1-flash-lite";
  const { value, slot, attempts } = await withKeys("gemini", async (s) => {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": s.key },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: maxTokens,
            responseMimeType: "application/json",
            responseSchema: schema,
          },
        }),
        signal: AbortSignal.timeout(20000),
      },
    );
    const body = await res.text();
    if (!res.ok) throw new KeyError(res.status, body.slice(0, 300), retryAfterSeconds(res));
    const data = JSON.parse(body);
    const candidate = data.candidates?.[0];
    const text: string =
      candidate?.content?.parts
        ?.map((p: { text?: string }) => p.text)
        .filter(Boolean)
        .join("\n") ?? "";
    if (!text.trim()) throw new Error("Gemini devolveu resposta vazia");
    const sources: string[] =
      candidate?.groundingMetadata?.groundingChunks
        ?.map((c: { web?: { uri?: string } }) => c.web?.uri)
        .filter(Boolean) ?? [];
    return { text, sources };
  });

  return { ...value, model, slot: slot.slot, label: slot.label, attempts };
}

export async function groq(prompt: string, maxTokens = 4096): Promise<LlmResult> {
  const model = process.env.GROQ_MODEL ?? "openai/gpt-oss-120b";
  const { value, slot, attempts } = await withKeys("groq", async (s) => {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${s.key}` },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: maxTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Você responde apenas JSON válido, sem markdown." },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.text();
    if (!res.ok) throw new KeyError(res.status, body.slice(0, 300), retryAfterSeconds(res));
    const data = JSON.parse(body);
    const text: string = data.choices?.[0]?.message?.content ?? "";
    if (!text.trim()) throw new Error("Groq devolveu resposta vazia");
    return { text, sources: [] as string[] };
  });

  return { ...value, model, slot: slot.slot, label: slot.label, attempts };
}

export type ChatMessage = { role: "user" | "assistant"; content: string };

/** Chat em texto com o Groq; `groq()` é só para respostas JSON do pipeline. */
export async function chat(system: string, history: ChatMessage[]): Promise<LlmResult> {
  const model = process.env.GROQ_MODEL ?? "openai/gpt-oss-120b";
  const { value, slot, attempts } = await withKeys("groq", async (s) => {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${s.key}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 1200,
        messages: [{ role: "system", content: system }, ...history],
      }),
      signal: AbortSignal.timeout(20000),
    });
    const body = await res.text();
    if (!res.ok) throw new KeyError(res.status, body.slice(0, 300), retryAfterSeconds(res));
    const data = JSON.parse(body);
    const text: string = data.choices?.[0]?.message?.content ?? "";
    if (!text.trim()) throw new Error("Groq devolveu resposta vazia");
    return { text, sources: [] as string[] };
  });
  return { ...value, model, slot: slot.slot, label: slot.label, attempts };
}
