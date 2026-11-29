"use client";

import { useEffect, useRef, useState } from "react";
import { DEFAULT_WEIGHTS } from "@/lib/ranking";

/** Pesos com salvamento no banco a cada mudança (debounce curto). */
export function useWeights(initial?: Record<string, number> | null) {
  const [weights, setWeights] = useState<Record<string, number>>({
    ...DEFAULT_WEIGHTS,
    ...(initial ?? {}),
  });
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void fetch("/api/ranking/weights", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ weights }),
      }).catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [weights]);

  return [weights, setWeights] as const;
}
