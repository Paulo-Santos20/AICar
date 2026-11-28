"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/llm";

type Props = {
  scope: "analise" | "comparativo";
  ids: number[];
  initial?: ChatMessage[];
  dark?: boolean;
};

export function AiChat({ scope, ids, initial = [], dark = false }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const message = input.trim();
    if (!message || busy) return;
    setBusy(true);
    setError(null);
    setInput("");
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope, ids, message }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error ?? "falha ao responder");
      setMessages(out.messages as ChatMessage[]);
    } catch (err) {
      setError((err as Error).message);
      setInput(message);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (busy || !messages.length) return;
    await fetch(`/api/chat?scope=${scope}&ids=${ids.join(",")}`, { method: "DELETE" });
    setMessages([]);
    setError(null);
  }

  return (
    <section className={dark ? "border-t border-paper-night/25 pt-8" : "mt-12 border-t border-rule pt-8"}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl uppercase leading-none">Pergunte à IA</h2>
          <p className={dark ? "mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-paper-night/50" : "mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2"}>
            resposta limitada aos dados desta tela · histórico salvo no app
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={clear}
            className={dark ? "font-mono text-[9px] uppercase tracking-[0.14em] text-paper-night/60 underline" : "font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2 underline"}
          >
            limpar conversa
          </button>
        )}
      </div>

      <div className={dark ? "mt-4 max-h-80 space-y-3 overflow-y-auto border border-paper-night/25 p-4" : "mt-4 max-h-80 space-y-3 overflow-y-auto border border-rule bg-[#fbf9f4] p-4"}>
        {!messages.length && (
          <p className={dark ? "font-mono text-[10px] text-paper-night/45" : "font-mono text-[10px] text-ink-2"}>
            Ex.: “qual a melhor opção para quem roda muito na cidade?” ou “Por que o consumo dele é melhor?”.
          </p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : ""}>
            <p className={dark ? "font-mono text-[9px] uppercase tracking-[0.14em] text-paper-night/45" : "font-mono text-[9px] uppercase tracking-[0.14em] text-ink-2"}>
              {m.role === "user" ? "você" : "caraí"}
            </p>
            <p className={`mt-1 inline-block max-w-[85%] whitespace-pre-wrap text-left text-[12px] leading-snug ${
              m.role === "user"
                ? dark
                  ? "bg-paper-night/15 px-3 py-2"
                  : "bg-ink/10 px-3 py-2"
                : dark
                  ? "border-l-2 border-accent pl-3"
                  : "border-l-2 border-accent pl-3"
            }`}>
              {m.content}
            </p>
          </div>
        ))}
        {busy && (
          <p className={dark ? "font-mono text-[10px] text-paper-night/50" : "font-mono text-[10px] text-ink-2"}>
            carregar… pensando nos números da tela
          </p>
        )}
        <div ref={end} />
      </div>

      {error && <p className="mt-2 font-mono text-[10px] text-accent">{error}</p>}

      <form onSubmit={send} className="mt-3 flex gap-2">
        <input
          className="field flex-1"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="sua pergunta sobre estes carros"
          maxLength={1000}
          aria-label="Pergunta sobre o carro"
        />
        <button className="btn btn-ghost" type="submit" disabled={busy || !input.trim()}>
          {busy ? "…" : "enviar"}
        </button>
      </form>
    </section>
  );
}
