const $ = (id) => document.getElementById(id);
const message = (text) => ($("message").textContent = text);
const when = (ms) => (ms ? new Date(ms).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "nunca");

async function refresh() {
  const status = await chrome.runtime.sendMessage({ type: "status" });
  const { token, baseUrl } = await chrome.storage.local.get(["token", "baseUrl"]);
  if (document.activeElement !== $("token")) $("token").value = token || "";
  if (document.activeElement !== $("baseUrl")) $("baseUrl").value = baseUrl || "";
  $("status").textContent = `Configurado: ${status.configured ? "sim" : "não"} · Última coleta: ${when(status.lastRun)} · Próxima: ${when(status.nextRun)}${status.sweeping ? " · Varrendo fotos a cada 1 min" : ""}`;
  $("log").innerHTML = status.log
    .slice(0, 8)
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
  message("Iniciando varredura…");
  const result = await chrome.runtime.sendMessage({ type: "sweepNow" });
  message(
    result.error ||
      `Varredura ativa: ${result.enriched || 0} enriquecido(s) agora · ${result.pending || 0} pendente(s). Acompanhe o log.`,
  );
  refresh();
});

$("openLog").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("log.html") });
});

refresh();
