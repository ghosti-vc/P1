/// <reference path="./kino.d.ts" />
// Kinora por la API de la web. apiVersion 20.
// QuickJS: un archivo, sin import, sin fetch/Buffer/process.

const BASE = "https://kinora.com.co";
const HLS = "application/vnd.apple.mpegurl";
const MP4 = "video/mp4";
const VERSION = "1.0.0";

const SESS_KEY = "sess";
const SESS_TTL_MS = 25 * 60 * 1000;
const CLEARANCE = "cf_clearance";
const UA_FALLBACK =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const LANGS = ["es-MX", "es-ES", "en", "pt-BR"];

function log(m) {
  try { kino.log("[kinora] " + m); } catch (e) { /* nada */ }
}

function cfg(key, fallback) {
  try {
    const v = kino.config[key];
    return v === undefined || v === null || v === "" ? fallback : v;
  } catch (e) { return fallback; }
}

// ── sesión ──────────────────────────────────────────────────────────

function toCookieHeader(raw) {
  if (!raw) return "";
  if (typeof raw === "string") return raw;
  const out = [];
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i];
    if (!c) continue;
    if (typeof c === "string") out.push(c);
    else if (c.name && c.value !== undefined) out.push(c.name + "=" + c.value);
  }
  return out.join("; ");
}

async function readSession() {
  try {
    const s = await kino.storage.get(SESS_KEY);
    if (!s || !s.cookie || !s.at) return null;
    if (Date.now() - s.at > SESS_TTL_MS) return null;
    return s;
  } catch (e) { return null; }
}

async function dropSession() {
  try { await kino.storage.remove(SESS_KEY); } catch (e) { /* nada */ }
}

async function captureHidden() {
  if (!kino.browser || !kino.browser.capture) return null;
  const r = await kino.browser.capture({
    url: BASE + "/",
    match: "/api/",
    waitForCookie: CLEARANCE,
    returnCookiesOnTimeout: true,
    timeoutMs: 20000
  });
  const cookie = toCookieHeader(r && r.cookies);
  if (!cookie) return null;
  return { cookie: cookie, ua: (r && r.userAgent) || UA_FALLBACK, at: Date.now() };
}

async function captureVisual() {
  if (!kino.visualBrowser || kino.visualBrowser.available === false) return null;
  const r = await kino.visualBrowser.open({
    url: BASE + "/",
    title: "Verificación de Kinora",
    timeoutMs: 180000
  });
  if (!r || r.status !== "done") return null;
  const cookie = toCookieHeader(r.cookies);
  if (!cookie) return null;
  return { cookie: cookie, ua: r.userAgent || UA_FALLBACK, at: Date.now() };
}

async function getSession(force, visual) {
  if (!force) {
    const cached = await readSession();
    if (cached) return cached;
  }
  let s = null;
  try { s = await captureHidden(); } catch (e) { s = null; }
  if (!s && visual) {
    try { s = await captureVisual(); } catch (e) { s = null; }
  }
  if (!s) {
    throw kino.error(
      "auth_required",
      "Kinora pidió verificación. Entra al plugin, Ajustes y pulsa Verificar sesión."
    );
  }
  try { await kino.storage.set(SESS_KEY, s, SESS_TTL_MS * 2); } catch (e) { /* nada */ }
  return s;
}

// ── transporte ──────────────────────────────────────────────────────

function apiHeaders(sess) {
  const h = {
    Accept: "application/json",
    Origin: BASE,
    Referer: BASE + "/",
    "User-Agent": (sess && sess.ua) || UA_FALLBACK,
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin"
  };
  if (sess && sess.cookie) h.Cookie = sess.cookie;
  return h;
}

function withParams(path, params) {
  const u = new URL(BASE + path);
  const keys = params ? Object.keys(params) : [];
  for (let i = 0; i < keys.length; i += 1) {
    const v = params[keys[i]];
    if (v !== undefined && v !== null && v !== "") u.searchParams.set(keys[i], String(v));
  }
  return u.toString();
}

// capture: permite abrir página oculta (solo desde resolve)
async function api(path, params, opt) {
  const o = opt || {};
  const sess = await readSession();
  if (!sess && o.capture) await getSession(false, false);
  const s = (await readSession()) || sess;

  const r = await kino.fetch(withParams(path, params), {
    headers: apiHeaders(s),
    timeoutMs: o.timeoutMs || 12000
  });

  if (r.status === 429) throw kino.error("rate_limited", "Kinora está recibiendo muchas peticiones");

  if (r.status === 401 || r.status === 403) {
    let body = null;
    try { body = await r.json(); } catch (e) { body = null; }
    // El rechazo puede traer los idiomas disponibles: se devuelve tal cual.
    if (body && (body.available_langs || (body.error && String(body.error).indexOf("no_sources") >= 0))) {
      return body;
    }
    if (o.capture && !o.retried) {
      await dropSession();
      await getSession(true, false);
      const p = Object.assign({}, o, { retried: true });
      return api(path, params, p);
    }
    if (o.soft) return { ok: false, error: "visit_required" };
    throw kino.error("auth_required", "Kinora rechazó la sesión (" + r.status + ")");
  }

  if (!r.ok) {
    if (o.soft) return { ok: false, error: "http_" + r.status };
    throw kino.error("unavailable", "Kinora respondió " + r.status);
  }

  try { return await r.json(); } catch (e) {
    if (o.soft) return { ok: false, error: "bad_json" };
    throw kino.error("unavailable", "Respuesta ilegible de Kinora");
  }
}

// ── mapeo de items ──────────────────────────────────────────────────

function kindOf(it) {
  const k = it.kind || it.media || it.type || "movie";
  if (k === "tv" || k === "series") return "series";
  return "movie";
}

function toItem(it) {
  if (!it || it.id === undefined || it.id === null) return null;
  const kind = kindOf(it);
  const out = {
    id: String(it.id),
    title: String(it.title || it.name || "Sin título"),
    kind: kind,
    year: it.year || (it.date ? Number(String(it.date).slice(0, 4)) : undefined),
    poster: it.poster || it.poster_path || undefined,
    backdrop: it.backdrop || it.backdrop_path || undefined,
    overview: it.overview || undefined,
    rating: typeof it.rating === "number" ? it.rating : undefined,
    adult: it.adult === true ? true : undefined
  };
  if (kind === "series" && it.date) out.airDate = String(it.date).slice(0, 10);
  return out;
}

function mapItems(body) {
  const arr = (body && (body.results || body.items)) || [];
  const out = [];
  for (let i = 0; i < arr.length; i += 1) {
    const it = toItem(arr[i]);
    if (it) out.push(it);
  }
  return out;
}

// ── exports ─────────────────────────────────────────────────────────

export async function search(arg) {
  const q = (arg && arg.query) || "";
  if (!q) return { items: [] };
  const type = arg && arg.type === "series" ? "tv" : (arg && arg.type) || "all";
  const body = await api("/api/search", { q: q, type: type, audio: "all", batch: 1 }, { soft: true });
  return { items: mapItems(body) };
}

export async function home() {
  const body = await api("/api/home", { ui_lang: "es-MX" }, { soft: true });
  const rows = [];
  if (body && body.hero) {
    const hero = mapItems({ results: body.hero });
    if (hero.length) rows.push({ key: "hero", title: "Destacado", items: hero.slice(0, 12) });
  }
  const src = (body && body.rows) || [];
  for (let i = 0; i < src.length; i += 1) {
    const row = src[i];
    const items = mapItems({ results: row.items });
    if (!items.length) continue;
    rows.push({ key: String(row.key || "fila" + i), title: String(row.title || "Kinora"), items: items });
  }
  return { rows: rows };
}

export async function browse(arg) {
  const media = (arg && arg.media) || "movie";
  const body = await api(
    "/api/browse",
    { media: media, category: (arg && arg.category) || "all", batch: 1 },
    { soft: true }
  );
  return { items: mapItems(body), cursor: body && body.next_cursor ? String(body.next_cursor) : undefined };
}

export async function episodes(ref) {
  const r = parseRef(ref);
  const path = cfg("episodesPath", "/api/episodes");
  const body = await api(
    path,
    { media: "tv", id: r.id, audio: cfg("audioLang", "es-MX") },
    { soft: true }
  );
  const src = (body && (body.episodes || body.results)) || [];
  const out = [];
  for (let i = 0; i < src.length; i += 1) {
    const e = src[i];
    if (!e) continue;
    out.push({
      season: Number(e.season || e.season_number || 1),
      number: Number(e.episode || e.episode_number || e.number || i + 1),
      title: e.title || e.name || "Episodio " + (i + 1),
      overview: e.overview || undefined,
      still: e.still || e.still_path || undefined,
      airDate: e.date || e.air_date || undefined
    });
  }
  return { episodes: out };
}

function parseRef(ref) {
  const raw = String(ref || "");
  const parts = raw.split("|");
  const head = parts[0].split(":");
  let lang = null;
  for (let i = 1; i < parts.length; i += 1) {
    const p = parts[i];
    if (p.indexOf("lang=") === 0) lang = p.slice(5);
  }
  const media = head[0] === "tv" || head[0] === "series" ? "tv" : "movie";
  return {
    media: media,
    id: head[1] || "",
    season: head[2] ? Number(head[2]) : undefined,
    episode: head[3] ? Number(head[3]) : undefined,
    lang: lang
  };
}

function langOrder(preferred) {
  const first = preferred || "es-MX";
  const out = [first];
  for (let i = 0; i < LANGS.length; i += 1) if (LANGS[i] !== first) out.push(LANGS[i]);
  return out;
}

function absolutize(u) {
  if (!u) return "";
  return u.charAt(0) === "/" ? BASE + u : u;
}

// Verifica qué hay detrás de la URL: HLS (#EXT) o MP4 (ftyp).
async function probe(url, mimeHint, cookie) {
  const headers = { Accept: "*/*", Origin: BASE, Referer: BASE + "/", "User-Agent": UA_FALLBACK };
  if (cookie && url.indexOf(BASE + "/") === 0) headers.Cookie = cookie;
  let r;
  try {
    r = await kino.fetch(url, { headers: headers, maxBytes: 20000, timeoutMs: 8000 });
  } catch (e) { return null; }
  if (!r.ok) return null;
  let text = "";
  try { text = await r.text(); } catch (e) { text = ""; }
  let mime = mimeHint || null;
  if (!mime) {
    if (text.indexOf("#EXT") >= 0) mime = HLS;
    else if (text.indexOf("ftyp") >= 0) mime = MP4;
    else if (text.indexOf("<html") >= 0) return null;
    else return null;
  }
  let quality = null;
  const m = /RESOLUTION=\s*\d+x(\d+)/i.exec(text);
  if (m) quality = Number(m[1]);
  return { url: url, mime: mime, quality: quality, text: text };
}

function streamCandidates(body) {
  const list = [];
  const src = (body && (body.streams || body.sources || body.links)) || [];
  if (Array.isArray(src)) {
    for (let i = 0; i < src.length; i += 1) if (src[i]) list.push(src[i]);
  }
  if (body && (body.url || body.proxy_url)) list.push({ url: body.url, proxy_url: body.proxy_url, type: body.type });
  return list;
}

export async function resolve(ref) {
  const r = parseRef(ref);
  if (!r.id) throw kino.error("not_found", "Título sin identificador");

  const sess = await getSession(false, true);
  const path = cfg("streamPath", "/api/stream");
  const langs = langOrder(r.lang || cfg("audioLang", "es-MX"));

  let lastError = null;
  for (let i = 0; i < langs.length; i += 1) {
    let body;
    try {
      body = await api(
        path,
        {
          media: r.media,
          id: r.id,
          season: r.season,
          episode: r.episode,
          audio: langs[i]
        },
        { capture: true, timeoutMs: 15000 }
      );
    } catch (e) {
      lastError = e;
      continue;
    }
    if (!body || body.ok === false) { lastError = null; continue; }

    const cands = streamCandidates(body);
    const picks = [];
    for (let c = 0; c < cands.length && picks.length < 8; c += 1) {
      const raw = cands[c].proxy_url || cands[c].url || "";
      if (!raw) continue;
      const hint = cands[c].type === "mp4" ? MP4 : null;
      const url = absolutize(raw);
      const p = await probe(url, hint, sess.cookie);
      if (p) picks.push(p);
    }
    if (!picks.length) continue;

    picks.sort(function (a, b) { return (b.quality || 0) - (a.quality || 0); });
    const main = picks[0];

    const headers = {
      Accept: "*/*",
      Origin: BASE,
      Referer: BASE + "/",
      "User-Agent": sess.ua || UA_FALLBACK
    };
    if (main.url.indexOf(BASE + "/") === 0) headers.Cookie = sess.cookie;

    const alternatives = [];
    for (let k = 1; k < picks.length; k += 1) {
      alternatives.push({
        url: picks[k].url,
        mime: picks[k].mime,
        label: (picks[k].quality ? picks[k].quality + "p " : "") + langs[i]
      });
    }

    return {
      url: main.url,
      mime: main.mime,
      headers: headers,
      expiresInSeconds: 7200,
      label: (main.quality ? main.quality + "p · " : "") + langs[i] + " · Kinora",
      alternatives: alternatives
    };
  }

  if (lastError) throw lastError;
  throw kino.error("not_found", "Kinora no tiene este título en los idiomas probados");
}

export async function sign(arg) {
  await null;
  let cookie = "";
  try { cookie = JSON.parse((arg && arg.context) || "{}").c || ""; } catch (e) { cookie = ""; }
  if (!cookie) {
    const s = await readSession();
    if (s) cookie = s.cookie;
  }
  const headers = {
    Accept: "*/*",
    Origin: BASE,
    Referer: BASE + "/",
    "User-Agent": UA_FALLBACK
  };
  if (cookie) headers.Cookie = cookie;
  return { headers: headers };
}

export async function action(arg) {
  const key = arg && arg.key;
  if (key === "sess") {
    await dropSession();
    try {
      await getSession(true, true);
    } catch (e) {
      return { message: "No se pudo verificar: " + ((e && e.userMessage) || (e && e.message) || "error") };
    }
    return { message: "Sesión verificada." };
  }
  if (key === "about") return { message: "Kinora " + VERSION };
  return { message: "" };
}