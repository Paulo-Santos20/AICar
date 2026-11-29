"use client";

import { useEffect } from "react";

/** Instala o service worker sem bloquear a página nem exigir permissão. */
export function RegisterServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}
