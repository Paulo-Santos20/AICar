import { and, desc, eq, inArray } from "drizzle-orm";
import { chatIds, chatKey, chatSystem, type ChatScope } from "@/lib/chat";
import { loadChatHistory } from "@/lib/chat-store";
import { db } from "@/lib/db";
import { chat } from "@/lib/llm";
import { RATE_WINDOW_MS } from "@/lib/pure";
import { getAnalysis } from "@/lib/queries";
import { chatMessages } from "@/lib/schema";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// ponytail: contador por instância; trocar por Redis/Neon se o app virar multiusuário.
const hits = new Map<string, number[]>();
function allow(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= 10) return false;
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

function scopeOf(value: unknown): ChatScope | null {
  return value === "analise" || value === "comparativo" ? value : null;
}

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!allow(ip)) {
    return Response.json({ error: "Muitas perguntas. Tente de novo em 10 minutos." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const scope = scopeOf((body as { scope?: unknown } | null)?.scope);
  const ids = scope ? chatIds(scope, (body as { ids?: unknown }).ids) : null;
  const message = typeof (body as { message?: unknown } | null)?.message === "string"
    ? (body as { message: string }).message.trim()
    : "";
  if (!scope || !ids || !message) {
    return Response.json({ error: "Escopo, fichas e pergunta são obrigatórios." }, { status: 400 });
  }
  if (message.length > 1000) {
    return Response.json({ error: "Pergunta muito longa (máx. 1000 caracteres)." }, { status: 400 });
  }

  const rows = await Promise.all(ids.map(getAnalysis));
  const found = rows.filter((r): r is NonNullable<typeof r> => r !== null);
  if (found.length !== ids.length) {
    return Response.json({ error: "Ficha não encontrada." }, { status: 404 });
  }

  const key = chatKey(scope, ids);
  const previous = await loadChatHistory(key, scope);
  let reply: string;
  try {
    const result = await chat(chatSystem(scope, found), [
      ...previous,
      { role: "user", content: message },
    ]);
    reply = result.text.trim().slice(0, 2000);
  } catch (err) {
    // A pergunta não foi cobrada nem salva: o usuário pode tentar de novo.
    hits.set(ip, (hits.get(ip) ?? []).slice(0, -1));
    return Response.json({ error: (err as Error).message.slice(0, 160) }, { status: 502 });
  }

  const d = db();
  await d.insert(chatMessages).values([
    { scope, chatKey: key, role: "user", content: message },
    { scope, chatKey: key, role: "assistant", content: reply },
  ]);
  // ponytail: mantém só as 50 últimas mensagens, sem migration nem cron.
  const excess = await d
    .select({ id: chatMessages.id })
    .from(chatMessages)
    .where(and(eq(chatMessages.scope, scope), eq(chatMessages.chatKey, key)))
    .orderBy(desc(chatMessages.id))
    .offset(50);
  if (excess.length) {
    await d.delete(chatMessages).where(inArray(chatMessages.id, excess.map((r) => r.id)));
  }

  return Response.json({ reply, messages: await loadChatHistory(key, scope) });
}

export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const scope = scopeOf(url.searchParams.get("scope"));
  const ids = scope ? chatIds(scope, url.searchParams.get("ids")?.split(",")) : null;
  if (!scope || !ids) return Response.json({ error: "Escopo inválido." }, { status: 400 });
  await db()
    .delete(chatMessages)
    .where(and(eq(chatMessages.scope, scope), eq(chatMessages.chatKey, chatKey(scope, ids))));
  return Response.json({ ok: true });
}
