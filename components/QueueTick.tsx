"use client";

import { useEffect } from "react";

/** Uma vez por sessão do navegador: acorda a fila se o cron do GitHub atrasou. */
export function QueueTick() {
  useEffect(() => {
    try {
      if (sessionStorage.getItem("queue-tick")) return;
      sessionStorage.setItem("queue-tick", "1");
    } catch {
      /* navegador sem storage */
    }
    void fetch("/api/queue/tick", { method: "POST" }).catch(() => {});
  }, []);

  return null;
}
