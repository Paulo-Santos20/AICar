const $ = (id) => document.getElementById(id);

const when = (ms) =>
  ms ? new Date(ms).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "nunca";

let entries = [];
let statusText = "Carregando…";

function paint() {
  const term = $("filter").value.trim().toLocaleLowerCase("pt-BR");
  const visible = entries.filter((entry) => !term || entry.message.toLocaleLowerCase("pt-BR").includes(term));
  const list = $("entries");
  list.replaceChildren();

  for (const entry of visible) {
    const item = document.createElement("li");
    const time = document.createElement("time");
    time.dateTime = entry.at;
    time.textContent = when(new Date(entry.at).getTime());
    const message = document.createElement("span");
    message.className = "msg";
    message.textContent = entry.message;
    item.append(time, message);
    list.append(item);
  }

  $("empty").hidden = visible.length > 0;
  $("status").textContent = `${statusText} · ${visible.length}/${entries.length} evento(s)`;
}

async function refresh() {
  try {
    const status = await chrome.runtime.sendMessage({ type: "status" });
    entries = status.log ?? [];
    statusText = `Configurado: ${status.configured ? "sim" : "não"} · Última coleta: ${when(status.lastRun)} · Próxima: ${when(status.nextRun)}${status.sweeping ? " · Varrendo fotos" : ""}`;
  } catch (error) {
    statusText = `Não foi possível ler o status: ${error.message}`;
  }
  paint();
}

function logText() {
  const header = [
    "CARAÍ — log da extensão",
    statusText,
    `Exportado em ${when(Date.now())}`,
    `Eventos: ${entries.length}`,
    "",
  ];
  return [...header, ...entries.map((entry) => `${when(new Date(entry.at).getTime())} — ${entry.message}`)].join("\n");
}

$("filter").addEventListener("input", paint);
$("refresh").addEventListener("click", refresh);
$("copy").addEventListener("click", async () => {
  const button = $("copy");
  const original = "Copiar log";
  try {
    await navigator.clipboard.writeText(logText());
    button.textContent = "Copiado!";
  } catch {
    button.textContent = "Falhou ao copiar";
  }
  setTimeout(() => {
    button.textContent = original;
  }, 1500);
});
$("clear").addEventListener("click", async () => {
  await chrome.storage.local.set({ log: [] });
  await refresh();
});
$("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.log || changes.lastRun || changes.sweeping)) refresh();
});

refresh();
setInterval(refresh, 4000);
