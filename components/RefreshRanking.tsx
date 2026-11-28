"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Recalcula o ranking com IA no mesmo instante, sem esperar o cron de 2h. */
export function RefreshRanking() {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function refresh() {
    setBusy(true);
    setError(null);
    setProgress({ done: 0, total: 0 });
    try {
      let offset = 0;
      let count = 0;
      let total = 0;
      let done = false;
      while (!done) {
        const res = await fetch(`/api/ranking/refresh?offset=${offset}`, { method: "POST" });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          cars?: number;
          total?: number;
          done?: boolean;
          next?: number | null;
        };
        if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
        total = data.total ?? total;
        count += data.cars ?? 0;
        setProgress({ done: count, total });
        done = data.done === true;
        if (!done) {
          if (data.next === null || data.next === undefined) break;
          offset = data.next;
        }
      }
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void refresh()}
        className="border border-paper-night/40 px-3 py-2 font-mono text-[9px] uppercase tracking-[0.14em] text-paper-night transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
      >
        {busy
          ? `atualizando com IA… ${progress.done}/${progress.total || "?"}`
          : "atualizar agora"}
      </button>
      {error && (
        <span className="max-w-[260px] font-mono text-[9px] text-accent">{error}</span>
      )}
    </div>
  );
}
