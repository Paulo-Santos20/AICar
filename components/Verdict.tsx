"use client";

import { useEffect, useState } from "react";
import { dateTimeBR } from "@/lib/format";

export type VerdictText = { text: string; model: string; at: string };

export function Verdict({
  a,
  b,
  initial,
}: {
  a: number;
  b: number;
  initial: VerdictText | null;
}) {
  const [verdict, setVerdict] = useState<VerdictText | null>(initial);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initial) return;
    let alive = true;
    fetch("/api/veredito", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ a, b }),
    })
      .then(async (res) => {
        const data = (await res.json()) as VerdictText & { error?: string };
        if (!res.ok) throw new Error(data.error ?? "não foi possível gerar o veredito");
        if (alive) setVerdict(data);
      })
      .catch((err: Error) => {
        if (alive) setError(err.message);
      });
    return () => {
      alive = false;
    };
  }, [a, b, initial]);

  if (error) {
    return (
      <p className="mt-4 border border-dashed border-paper-night/25 px-4 py-6 font-mono text-[11px] text-paper-night/60">
        veredito indisponível agora ({error}). Recarregue para tentar de novo.
      </p>
    );
  }

  if (!verdict) {
    return (
      <p className="mt-4 animate-pulse font-mono text-[11px] uppercase tracking-[0.16em] text-paper-night/50">
        gerando veredito…
      </p>
    );
  }

  return (
    <div className="mt-4 border-l-2 border-paper-night/40 pl-4">
      {verdict.text.split(/\n{2,}/).map((paragraph, i) => (
        <p
          key={i}
          className="mt-2 text-[13px] leading-relaxed text-paper-night/85 first:mt-0"
        >
          {paragraph}
        </p>
      ))}
      <p className="mt-3 font-mono text-[9px] uppercase tracking-[0.16em] text-paper-night/40">
        {verdict.model === "regra" ? "regra" : "groq"} · {dateTimeBR(verdict.at)}
      </p>
    </div>
  );
}
