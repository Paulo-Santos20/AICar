import { eq } from "drizzle-orm";
import type { ChatRow } from "./chat";
import { db } from "./db";
import { chat } from "./llm";
import { comparisons } from "./schema";
import { fallbackVerdict, verdictHash, verdictPrompt } from "./verdict";

export type Verdict = { text: string; model: string; at: string };

function pairKey(rows: ChatRow[]) {
  return `${rows[0].analysis.id}-${rows[1].analysis.id}`;
}

/** Só devolve quando o texto salvo ainda corresponde aos dados atuais. */
export async function readVerdict(rows: ChatRow[]): Promise<Verdict | null> {
  const [row] = await db()
    .select()
    .from(comparisons)
    .where(eq(comparisons.pair, pairKey(rows)))
    .limit(1);
  if (!row || row.hash !== verdictHash(rows)) return null;
  return { text: row.text, model: row.model, at: row.updatedAt.toISOString() };
}

export async function generateVerdict(rows: ChatRow[]): Promise<Verdict> {
  const at = new Date().toISOString();
  try {
    const result = await chat(verdictPrompt(rows), [
      { role: "user", content: "Escreva o veredito comparativo agora." },
    ]);
    const text = result.text.trim().slice(0, 4000);
    if (text) return { text, model: result.model, at };
  } catch {
    // Chave fora do ar ou resposta vazia: o fallback mantém a seção útil.
  }
  return { text: fallbackVerdict(rows), model: "regra", at };
}

export async function saveVerdict(rows: ChatRow[], verdict: Verdict) {
  const hash = verdictHash(rows);
  await db()
    .insert(comparisons)
    .values({ pair: pairKey(rows), hash, text: verdict.text, model: verdict.model })
    .onConflictDoUpdate({
      target: comparisons.pair,
      set: { hash, text: verdict.text, model: verdict.model, updatedAt: new Date() },
    });
}
