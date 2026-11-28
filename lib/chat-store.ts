import { and, desc, eq } from "drizzle-orm";
import type { ChatMessage, ChatRole, ChatScope } from "./chat";
import { db } from "./db";
import { chatMessages } from "./schema";

/** Histórico curto, ordenado do mais antigo para o mais recente. */
export async function loadChatHistory(key: string, scope: ChatScope): Promise<ChatMessage[]> {
  const rows = await db()
    .select({ role: chatMessages.role, content: chatMessages.content })
    .from(chatMessages)
    .where(and(eq(chatMessages.scope, scope), eq(chatMessages.chatKey, key)))
    .orderBy(desc(chatMessages.id))
    .limit(12);
  return rows.reverse().map((r) => ({ role: r.role as ChatRole, content: r.content }));
}
