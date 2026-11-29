importScripts("sources.js");

const ALARM = "carai-coleta";
const SWEEP_ALARM = "carai-fotos";
const BATCH = 4;
const LOCK_MS = 15 * 60 * 1000;
const SOURCE_COOLDOWN_MS = 30 * 60 * 1000;
const DETAIL_LIMIT = 24;
const BACKFILL_BATCHES = 1;
const GROUPS_PER_TICK = 4;
const MAX_STALLED = 5;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function log(message) {
  const { log: previous = [] } = await chrome.storage.local.get("log");
  const entry = { at: new Date().toISOString(), message: String(message).slice(0, 320) };
  await chrome.storage.local.set({ log: [entry, ...previous].slice(0, 200) });
  console.log("[CARAÍ]", entry.message);
}

async function fetchText(url, tries = 2, headers = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const response = await fetch(url, { credentials: "include", cache: "no-store", headers });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }
      return await response.text();
    } catch (error) {
      last = error;
      if (i < tries - 1) await delay(2500 * (i + 1));
    }
  }
  throw last;
}

/** 403 repetido da fonte ganha uma pausa curta para não virar bloqueio. */
async function cooldownSource(source, error) {
  if (!/403/.test(String(error?.message ?? error))) return;
  const { sourceCooldown = {} } = await chrome.storage.local.get("sourceCooldown");
  await chrome.storage.local.set({ sourceCooldown: { ...sourceCooldown, [source]: Date.now() } });
}

/** O proxy ora devolve markdown, ora um envelope com `data.content`. */
function jinaPayload(text, marker = "") {
  let raw = text;
  try {
    const outer = JSON.parse(raw);
    if (typeof outer?.data?.content === "string") raw = outer.data.content;
  } catch {
    // Já é o conteúdo cru.
  }
  const md = raw.indexOf("Markdown Content:");
  if (md >= 0) raw = raw.slice(md + "Markdown Content:".length).trimStart();
  if (marker) {
    const start = raw.indexOf(marker);
    if (start >= 0) raw = raw.slice(start);
  }
  return raw;
}

async function collectWebmotors(searchUrl) {
  const api =
    `https://www.webmotors.com.br/api/search/car?url=${encodeURIComponent(searchUrl)}` +
    "&displayPerPage=47&actualPage=1&showMenu=true&showCount=true&showBreadCrumb=true&order=1&mediaZeroKm=true";
  try {
    // A API devolve 403 intermitente; a homepage primeiro costuma liberar a sessão.
    await fetchText("https://www.webmotors.com.br/", 1).catch(() => {});
    await delay(2500);
    return await fetchText(api, 3, { accept: "application/json" });
  } catch (error) {
    if (!/40[13]/.test(String(error?.status ?? error?.message ?? error))) throw error;
    // PerimeterX bloqueia a IP do navegador; o proxy devolve o mesmo JSON.
    const proxied = await fetchText(`https://r.jina.ai/${api}`, 2, { accept: "application/json" });
    return jinaPayload(proxied, '{"SearchResults"');
  }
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

/** 404/410 e anúncio de outro estado saem do banco em todas as análises. */
async function reportDead(base, headers, analysisId, dead) {
  if (!dead.length) return 0;
  try {
    const response = await fetch(`${base}/api/collect/ingest`, {
      method: "POST",
      headers,
      body: JSON.stringify({ analysisId, pages: dead }),
    });
    if (!response.ok) return 0;
    const result = await response.json();
    return result.removed || 0;
  } catch {
    return 0;
  }
}

function deadPage(url, source, status, reason) {
  return { type: "dead", source, url, content: "", status, reason };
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

async function fetchDetail(url, source) {
  // ServiceShopping renderiza o detalhe no cliente; a API de estoque traz a galeria.
  if (source === "servishopping.com.br") {
    const rows = [];
    for (let page = 1; page <= 10; page++) {
      const batch = JSON.parse(await fetchText(`https://www.servishopping.com.br/api/stock?pagina=${page}`, 1));
      const items = Array.isArray(batch) ? batch : batch?.data ?? [];
      rows.push(...items);
      if (items.length < 18) break;
    }
    return JSON.stringify(rows);
  }
  const target = detailTarget(url, source);
  const headers = source === "webmotors.com.br" ? { accept: "application/json" } : {};
  try {
    return await fetchText(target, 1, headers);
  } catch (error) {
    if (source !== "webmotors.com.br" || !/40[13]/.test(String(error?.status ?? error?.message ?? error))) {
      throw error;
    }
    const proxied = await fetchText(`https://r.jina.ai/${target}`, 1, headers);
    return jinaPayload(proxied);
  }
}

async function collectDetails(base, headers, analysisId, result) {
  const pages = [];
  const dead = [];
  for (const raw of (result.detailUrls || []).slice(0, DETAIL_LIMIT)) {
    const source = sourceOf(raw);
    try {
      const content = await fetchDetail(raw, source);
      pages.push({ type: "detail", source, url: raw, content });
    } catch (error) {
      if (error.status === 404 || error.status === 410) {
        dead.push(deadPage(raw, source, error.status, "fora do ar"));
      }
    }
    await delay(700);
  }
  const removed = await reportDead(base, headers, analysisId, dead);
  if (!pages.length) return removed;
  const enriched = await ingest(base, headers, analysisId, pages);
  return (enriched.enriched || 0) + removed;
}

/** Varre fotos faltantes em lotes retomáveis, sem mexer em preço nem mediana. */
async function backfillPhotos(base, headers) {
  let enriched = 0;
  let removed = 0;
  let batches = 0;
  let pending = 0;
  while (batches < BACKFILL_BATCHES) {
    const response = await fetch(`${base}/api/collect/missing`, { headers, cache: "no-store" });
    if (!response.ok) throw new Error(`fotos: HTTP ${response.status}`);
    const { groups = [], pending: remaining = 0 } = await response.json();
    pending = remaining;
    if (!groups.length) break;

    let batchEnriched = 0;
    for (const group of groups.slice(0, GROUPS_PER_TICK)) {
      const pages = [];
      const dead = [];
      for (const { url, source } of group.urls || []) {
        try {
          const content = await fetchDetail(url, source);
          pages.push({ type: "detail", source, url, content });
        } catch (error) {
          if (error.status === 404 || error.status === 410) {
            dead.push(deadPage(url, source, error.status, "fora do ar"));
          }
        }
        await delay(150);
      }
      const dropped = await reportDead(base, headers, group.analysisId, dead);
      removed += dropped;
      batchEnriched += dropped;
      if (!pages.length) continue;
      try {
        const result = await ingest(base, headers, group.analysisId, pages);
        const count = (result.enriched || 0) + (result.removed || 0);
        batchEnriched += count;
        enriched += count;
      } catch (error) {
        await log(`fotos: ${error.message}`);
      }
    }
    batches++;
    // Nada saiu da fila: são anúncios mortos. Outro ciclo tenta de novo.
    if (!batchEnriched) break;
  }
  return { enriched, removed, batches, pending };
}

async function stopSweep(reason) {
  await chrome.alarms.clear(SWEEP_ALARM);
  await chrome.storage.local.set({ sweeping: false, sweepStalled: 0 });
  await log(`fotos: varredura ${reason}`);
}

/** Um tick processa poucos grupos: o service worker não aguenta um loop longo. */
async function sweepTick(base, headers) {
  let result;
  try {
    result = await backfillPhotos(base, headers);
  } catch (error) {
    await log(`fotos: ${error.message}`);
    await stopSweep("interrompida por erro");
    return { enriched: 0, removed: 0, batches: 0, pending: 0 };
  }
  const { sweepStalled = 0 } = await chrome.storage.local.get("sweepStalled");
  const stalled = result.enriched || result.removed ? 0 : sweepStalled + 1;
  await chrome.storage.local.set({ sweepStalled: stalled });
  await log(
    `fotos: ${result.enriched} anúncio(s) · ${result.removed} removido(s) em ${result.batches} lote(s) · ${result.pending} pendente(s)`,
  );
  if (!result.pending) await stopSweep("concluída");
  else if (stalled >= MAX_STALLED) await stopSweep("pausada sem progresso");
  return result;
}

async function startSweep(state) {
  await chrome.storage.local.set({ sweeping: true, sweepStalled: 0 });
  await chrome.alarms.create(SWEEP_ALARM, { periodInMinutes: 1 });
  const base = (state.baseUrl || DEFAULT_BASE).replace(/\/$/, "");
  const headers = {
    Authorization: `Bearer ${state.token}`,
    "Content-Type": "application/json",
  };
  return sweepTick(base, headers);
}

async function collectCar(car, base, headers) {
  const urls = searchUrls(car);
  const entries = Object.values(urls).flat().map((url) => ({ url, source: sourceOf(url) }));
  const { sourceCooldown = {} } = await chrome.storage.local.get("sourceCooldown");
  const now = Date.now();
  const active = entries.filter(
    ({ source }) => !sourceCooldown[source] || now - sourceCooldown[source] > SOURCE_COOLDOWN_MS,
  );

  const settled = await Promise.allSettled(
    active.map(async ({ url, source }) => {
      const content =
        source === "webmotors.com.br" ? await collectWebmotors(url) : await fetchText(url);
      return { type: "search", source, url, content };
    }),
  );

  const pages = [];
  const failed = new Set();
  for (let i = 0; i < settled.length; i++) {
    if (settled[i].status === "fulfilled") pages.push(settled[i].value);
    else {
      failed.add(active[i].source);
      await cooldownSource(active[i].source, settled[i].reason);
    }
  }
  if (!pages.length) throw new Error(`${car.model}: nenhuma fonte respondeu (${[...failed].join(", ")})`);
  const result = await ingest(base, headers, car.id, pages);
  const details = await collectDetails(base, headers, car.id, result);
  return `${car.model} ${car.year}: ${pages.length} páginas · ${result.offers} ofertas${details ? ` · ${details} detalhes` : ""}${failed.size ? ` · erro: ${[...failed].join(", ")}` : ""}`;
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
  let photos = { enriched: 0, removed: 0, batches: 0, pending: 0 };
  const { sweeping } = await chrome.storage.local.get("sweeping");
  if (!sweeping) {
    try {
      photos = await sweepTick(base, headers);
    } catch (error) {
      await log(`fotos: ${error.message}`);
    }
  }
  await log(`${messages.join(" · ")}${photos.pending ? ` · ${photos.pending} anúncio(s) aguardando fotos` : ""}`);
  return { messages, photos: photos.enriched, pending: photos.pending };
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM, { periodInMinutes: 60 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) run().catch((error) => log(error.message));
  if (alarm.name === SWEEP_ALARM) {
    chrome.storage.local
      .get(["token", "baseUrl", "sweeping"])
      .then((state) => {
        if (!state.sweeping || !state.token) return stopSweep("cancelada");
        const base = (state.baseUrl || DEFAULT_BASE).replace(/\/$/, "");
        const headers = {
          Authorization: `Bearer ${state.token}`,
          "Content-Type": "application/json",
        };
        return sweepTick(base, headers);
      })
      .catch((error) => log(error.message));
  }
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(ALARM, { periodInMinutes: 60 });
  chrome.storage.local.get("sweeping").then(({ sweeping }) => {
    if (sweeping) chrome.alarms.create(SWEEP_ALARM, { periodInMinutes: 1 });
  });
});

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.type === "runNow") {
    run()
      .then((result) => reply({ ok: true, ...result }))
      .catch((error) => reply({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === "sweepNow") {
    chrome.storage.local
      .get(["token", "baseUrl"])
      .then(async (state) => {
        if (!state.token) throw new Error("token não configurado");
        return startSweep(state);
      })
      .then((result) => reply({ ok: true, ...result }))
      .catch((error) => reply({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === "status") {
    Promise.all([
      chrome.alarms.get(ALARM),
      chrome.storage.local.get(["token", "baseUrl", "lastRun", "log", "sweeping"]),
    ]).then(([alarm, state]) =>
      reply({
        baseUrl: state.baseUrl || DEFAULT_BASE,
        configured: Boolean(state.token),
        lastRun: state.lastRun ?? null,
        nextRun: alarm?.scheduledTime ?? null,
        sweeping: Boolean(state.sweeping),
        log: state.log ?? [],
      }),
    );
    return true;
  }
});
