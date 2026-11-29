const $ = (id) => document.getElementById(id);
const message = (text) => ($("message").textContent = text);
const when = (ms) => (ms ? new Date(ms).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "nunca");

async function refresh() {
  const status = await chrome.runtime.sendMessage({ type: "status" });
  const { token, baseUrl } = await chrome.storage.local.get(["token", "baseUrl"]);
  if (document.activeElement !== $("token")) $("token").value = token || "";
  if (document.activeElement !== $("baseUrl")) $("baseUrl").value = baseUrl || "";
  $("status").textContent = `Configurado: ${status.configured ? "sim" : "não"} · Última coleta: ${when(status.lastRun)} · Próxima: ${when(status.nextRun)}`;
  $("log").innerHTML = status.log
    .map((entry) => `<li>${when(new Date(entry.at).getTime())} — ${entry.message.replace(/[<>&]/g, "")}</li>`)
    .join("");
}

$("save").addEventListener("click", async () => {
  const token = $("token").value.trim();
  if (!token) return message("Informe o token.");
  await chrome.storage.local.set({ token, baseUrl: $("baseUrl").value.trim() });
  message("Salvo.");
  refresh();
});

$("runNow").addEventListener("click", async () => {
  message("Coletando…");
  const result = await chrome.runtime.sendMessage({ type: "runNow" });
  message(result.error || (result.messages || []).join(" · ") || result.skipped || "Concluído.");
  refresh();
});

$("sweepNow").addEventListener("click", async () => {
  message("Varrendo fotos…");
  const result = await chrome.runtime.sendMessage({ type: "sweepNow" });
  message(
    result.error ||
      `${result.enriched || 0} foto(s) em ${result.batches || 0} lote(s) · ${result.pending || 0} pendente(s)`,
  );
  refresh();
});

refresh();
