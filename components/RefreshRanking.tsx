"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Recalcula o ranking com IA no mesmo instante, sem esperar o cron de 2h. */
export function RefreshRanking() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ranking/refresh", { method: "POST" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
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
        {busy ? "atualizando com IA…" : "atualizar agora"}
      </button>
      {error && (
        <span className="max-w-[260px] font-mono text-[9px] text-accent">{error}</span>
      )}
    </div>
  );
}
