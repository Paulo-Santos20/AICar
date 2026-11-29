importScripts("sources.js");

const ALARM = "carai-coleta";
const BATCH = 3;
const LOCK_MS = 50 * 60 * 1000;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function log(message) {
  const { log: previous = [] } = await chrome.storage.local.get("log");
  const entry = { at: new Date().toISOString(), message: String(message).slice(0, 220) };
  await chrome.storage.local.set({ log: [entry, ...previous].slice(0, 20) });
  console.log("[CARAÍ]", entry.message);
}

async function fetchText(url, tries = 2) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const response = await fetch(url, { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      last = error;
      if (i < tries - 1) await delay(2500 * (i + 1));
    }
  }
  throw last;
}

async function collectWebmotors(searchUrl) {
  // A API devolve 403 intermitente; a homepage primeiro costuma liberar a sessão.
  await fetchText("https://www.webmotors.com.br/", 1).catch(() => {});
  await delay(2500);
  return fetchText(`https://www.webmotors.com.br/api/search/car?url=${encodeURIComponent(searchUrl)}`, 3);
}

function waitForTab(tabId, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const done = (ok) => {
      chrome.tabs.onUpdated.removeListener(onUpdate);
      clearTimeout(timer);
      if (ok) resolve();
      else reject(new Error("timeout na aba da Mobiauto"));
    };
    const onUpdate = (id, info) => {
      if (id === tabId && info.status === "complete") done(true);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdate);
  });
}

async function collectMobiauto(url) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await waitForTab(tab.id);
    await delay(2000);
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: mobiautoExtract,
    });
    return JSON.stringify({ ads: result?.result ?? [] });
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

async function collectCar(car, base, headers) {
  const urls = searchUrls(car);
  const sources = await Promise.allSettled([
    fetchText(urls.olx).then((content) => ({ source: "olx.com.br", url: urls.olx, content })),
    collectWebmotors(urls.webmotors).then((content) => ({
      source: "webmotors.com.br",
      url: urls.webmotors,
      content,
    })),
    collectMobiauto(urls.mobiauto).then((content) => ({
      source: "mobiauto.com.br",
      url: urls.mobiauto,
      content,
    })),
  ]);

  const pages = sources.filter((item) => item.status === "fulfilled").map((item) => item.value);
  if (!pages.length) throw new Error(`${car.model}: nenhuma fonte respondeu`);
  const response = await fetch(`${base}/api/collect/ingest`, {
    method: "POST",
    headers,
    body: JSON.stringify({ analysisId: car.id, pages }),
  });
  if (!response.ok) throw new Error(`ingest ${car.id}: HTTP ${response.status}`);
  const result = await response.json();
  return `${car.model} ${car.year}: ${result.offers} ofertas (${pages.map((p) => p.source).join("/")})`;
}

async function run() {
  const state = await chrome.storage.local.get([
    "token",
    "baseUrl",
    "lastRun",
    "cursor",
  ]);
  if (!state.token) throw new Error("token não configurado");
  if (state.lastRun && Date.now() - state.lastRun < LOCK_MS) return { skipped: "execução recente" };
  await chrome.storage.local.set({ lastRun: Date.now() });

  const base = (state.baseUrl || DEFAULT_BASE).replace(/\/$/, "");
  const headers = {
    Authorization: `Bearer ${state.token}`,
    "Content-Type": "application/json",
  };
  const response = await fetch(`${base}/api/collect/cars`, { headers, cache: "no-store" });
  if (!response.ok) throw new Error(`cars: HTTP ${response.status}`);
  const { cars } = await response.json();
  if (!cars?.length) return { skipped: "sem carros analisados" };

  const cursor = state.cursor || 0;
  const batch = Array.from({ length: Math.min(BATCH, cars.length) }, (_, i) => cars[(cursor + i) % cars.length]);
  const messages = [];
  for (const car of batch) {
    try {
      messages.push(await collectCar(car, base, headers));
    } catch (error) {
      messages.push(`${car.model} ${car.year}: ${error.message}`);
    }
    await delay(1000);
  }
  await chrome.storage.local.set({ cursor: (cursor + batch.length) % cars.length });
  await log(messages.join(" · "));
  return { messages };
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM, { periodInMinutes: 60 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) run().catch((error) => log(error.message));
});

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.type === "runNow") {
    run()
      .then((result) => reply({ ok: true, ...result }))
      .catch((error) => reply({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === "status") {
    Promise.all([
      chrome.alarms.get(ALARM),
      chrome.storage.local.get(["token", "baseUrl", "lastRun", "log"]),
    ]).then(([alarm, state]) =>
      reply({
        baseUrl: state.baseUrl || DEFAULT_BASE,
        configured: Boolean(state.token),
        lastRun: state.lastRun ?? null,
        nextRun: alarm?.scheduledTime ?? null,
        log: state.log ?? [],
      }),
    );
    return true;
  }
});
