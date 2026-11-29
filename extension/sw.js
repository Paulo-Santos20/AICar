importScripts("sources.js");

const ALARM = "carai-coleta";
const BATCH = 3;
const LOCK_MS = 50 * 60 * 1000;
const DETAIL_LIMIT = 6;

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

async function ingest(base, headers, analysisId, pages) {
  const response = await fetch(`${base}/api/collect/ingest`, {
    method: "POST",
    headers,
    body: JSON.stringify({ analysisId, pages }),
  });
  if (!response.ok) throw new Error(`ingest ${analysisId}: HTTP ${response.status}`);
  return response.json();
}

function detailTarget(url, source) {
  if (source === "webmotors.com.br" && url.includes("/comprar/")) {
    return url.replace(
      "https://www.webmotors.com.br/comprar/",
      "https://www.webmotors.com.br/api/detail/car/",
    );
  }
  if (source === "mobiauto.com.br" && !new URL(url).search) return `${url}?page=detail`;
  return url;
}

async function collectDetails(base, headers, analysisId, result) {
  const pages = [];
  for (const raw of (result.detailUrls || []).slice(0, DETAIL_LIMIT)) {
    const source = sourceOf(raw);
    try {
      const content = await fetchText(detailTarget(raw, source), 1);
      pages.push({ type: "detail", source, url: raw, content });
    } catch {
      // Um anúncio indisponível não invalida os demais.
    }
    await delay(700);
  }
  if (!pages.length) return 0;
  const enriched = await ingest(base, headers, analysisId, pages);
  return enriched.enriched || 0;
}

/** Preenche fotos de anúncios antigos, sem mexer em preço nem mediana. */
async function backfillPhotos(base, headers) {
  const response = await fetch(`${base}/api/collect/missing`, { headers, cache: "no-store" });
  if (!response.ok) throw new Error(`fotos: HTTP ${response.status}`);
  const { groups = [] } = await response.json();
  let enriched = 0;
  for (const group of groups) {
    const pages = [];
    for (const { url, source } of group.urls || []) {
      try {
        const content = await fetchText(detailTarget(url, source), 1);
        pages.push({ type: "detail", source, url, content });
      } catch {
        // Anúncio fora do ar não bloqueia os outros.
      }
      await delay(500);
    }
    if (!pages.length) continue;
    try {
      const result = await ingest(base, headers, group.analysisId, pages);
      enriched += result.enriched || 0;
    } catch (error) {
      await log(`fotos: ${error.message}`);
    }
  }
  return enriched;
}

async function collectCar(car, base, headers) {
  const urls = searchUrls(car);
  const sources = await Promise.allSettled([
    fetchText(urls.olx).then((content) => ({ type: "search", source: "olx.com.br", url: urls.olx, content })),
    collectWebmotors(urls.webmotors).then((content) => ({
      type: "search",
      source: "webmotors.com.br",
      url: urls.webmotors,
      content,
    })),
    fetchText(urls.mobiauto).then((content) => ({
      type: "search",
      source: "mobiauto.com.br",
      url: urls.mobiauto,
      content,
    })),
    fetchText(urls.napista).then((content) => ({
      type: "search",
      source: "napista.com.br",
      url: urls.napista,
      content,
    })),
  ]);

  const pages = sources.filter((item) => item.status === "fulfilled").map((item) => item.value);
  if (!pages.length) throw new Error(`${car.model}: nenhuma fonte respondeu`);
  const result = await ingest(base, headers, car.id, pages);
  const details = await collectDetails(base, headers, car.id, result);
  return `${car.model} ${car.year}: ${result.offers} ofertas${details ? ` · ${details} detalhes` : ""} (${pages.map((p) => p.source).join("/")})`;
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
  let photos = 0;
  try {
    photos = await backfillPhotos(base, headers);
  } catch (error) {
    await log(`fotos: ${error.message}`);
  }
  await log(`${messages.join(" · ")}${photos ? ` · ${photos} foto(s) antigas` : ""}`);
  return { messages, photos };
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
