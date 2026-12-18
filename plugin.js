/// <reference path="./kino.d.ts" />
// Kinora: catálogo por API, stream capturado del reproductor del sitio.
// apiVersion 20. QuickJS: un archivo, sin import, sin fetch/Buffer/process.
// kino.browser.capture solo vale dentro de resolve.

const BASE = "https://kinora.com.co";
const HLS = "application/vnd.apple.mpegurl";
const MP4 = "video/mp4";
const VERSION = "1.6.0";

const SESS_KEY = "sess";
const SESS_TTL_MS = 25 * 60 * 1000;
const AUTO_KEY = "autoAt";
const AUTO_COOLDOWN_MS = 30 * 1000;
const HIDDEN_TIMEOUT_MS = 25000;
const CLEARANCE = "cf_clearance";
const UA_FALLBACK =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const LANGS = ["es-MX", "es-ES", "en", "pt-BR"];
const KEEP_HEADERS = ["referer", "origin", "user-agent"];

const AUTH_MSG = "Kinora necesita verificación. Abre el plugin y pulsa Verificar sesión.";
const NO_WINDOW_MSG =
  "Con la ventana apagada la sesión solo se obtiene al reproducir. Enciéndela en Ajustes o pulsa Reproducir.";

function log(m) {
  try { kino.log("[kinora] " + m); } catch (e) { /* nada */ }
}

function cfg(key, fallback) {
  try {
    const v = kino.config[key];
    return v === undefined || v === null || v === "" ? fallback : v;
  } catch (e) { return fallback; }
}

function allowWindow() {
  return !cfg("noWindow", false);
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

async function saveSession(s) {
  try { await kino.storage.set(SESS_KEY, s, SESS_TTL_MS * 2); } catch (e) { /* nada */ }
}

async function dropSession() {
  try { await kino.storage.remove(SESS_KEY); } catch (e) { /* nada */ }
}

async function requireSession() {
  const s = await readSession();
  if (s) return s;
  throw kino.error("auth_required", AUTH_MSG);
}

async function autoCooldownOk() {
  try {
    const t = await kino.storage.get(AUTO_KEY);
    if (t && Date.now() - Number(t) < AUTO_COOLDOWN_MS) return false;
    await kino.storage.set(AUTO_KEY, Date.now(), 3600000);
    return true;
  } catch (e) { return true; }
}

// Solo dentro de resolve.
async function captureHidden(url) {
  if (!kino.browser || !kino.browser.capture) return null;
  const r = await kino.browser.capture({
    url: url || BASE + "/",
    match: "/api/",
    waitForCookie: CLEARANCE,
    returnCookiesOnTimeout: true,
    timeoutMs: HIDDEN_TIMEOUT_MS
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

// inResolve habilita el intento oculto; fuera de resolve va directo a la ventana.
async function bootstrap(force, inResolve) {
  if (!force) {
    const cached = await readSession();
    if (cached) return cached;
  }
  let s = null;
  if (inResolve) {
    try { s = await captureHidden(BASE + "/"); } catch (e) { s = null; }
    if (!s) {
      try { s = await captureHidden(BASE + "/buscar"); } catch (e) { s = null; }
    }
  }
  if (!s && allowWindow()) {
    try { s = await captureVisual(); } catch (e) { s = null; }
  }
  if (!s) throw kino.error("auth_required", inResolve || allowWindow() ? AUTH_MSG : NO_WINDOW_MSG);
  await saveSession(s);
  return s;
}

async function getSession(force) {
  return bootstrap(force, true);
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

async function api(path, params, opt) {
  const o = opt || {};
  const sess = await requireSession();

  const r = await kino.fetch(withParams(path, params), {
    headers: apiHeaders(sess),
    timeoutMs: o.timeoutMs || 12000
  });

  if (r.status === 429) {
    throw kino.error("rate_limited", "Kinora está recibiendo muchas peticiones");
  }

  if (r.status === 401 || r.status === 403) {
    let body = null;
    try { body = await r.json(); } catch (e) { body = null; }
    if (body && (body.available_langs ||
        (body.error && String(body.error).indexOf("no_sources") >= 0))) {
      return body;
    }
    if (o.capture && !o.retried) {
      await dropSession();
      await getSession(true);
      return api(path, params, Object.assign({}, o, { retried: true }));
    }
    await dropSession();
    throw kino.error("auth_required", "La sesión de Kinora caducó. Pulsa Verificar sesión.");
  }

  if (!r.ok) throw kino.error("unavailable", "Kinora respondió " + r.status);

  try { return await r.json(); } catch (e) {
    throw kino.error("unavailable", "Respuesta ilegible de Kinora");
  }
}

// ── mapeo ───────────────────────────────────────────────────────────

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

const VERIFY_ID = "verify";

function verifyItem() {
  return {
    id: VERIFY_ID,
    title: "Verificar sesión",
    kind: "movie",
    overview: "Kinora pide una verificación antes de mostrar el catálogo. Toca aquí."
  };
}

function verifyRow() {
  return { rows: [{ key: "verify", title: "Kinora", items: [verifyItem()] }] };
}

function parseRef(ref) {
  const raw = String(ref || "");
  const parts = raw.split("|");
  const head = parts[0].split(":");
  let lang = null;
  for (let i = 1; i < parts.length; i += 1) {
    if (parts[i].indexOf("lang=") === 0) lang = parts[i].slice(5);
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
  return u.charAt(0) === BASE ? u : u.charAt(0) === "/" ? BASE + u : u;
}

// ── catálogo ────────────────────────────────────────────────────────

export async function search(arg) {
  const q = (arg && arg.query) || "";
  if (!q) return { items: [] };
  const s = await readSession();
  if (!s) return { items: [verifyItem()] };
  const type = arg && arg.type === "series" ? "tv" : (arg && arg.type) || "all";
  let body;
  try {
    body = await api("/api/search", { q: q, type: type, audio: "all", batch: 1 });
  } catch (e) {
    if (e && e.code === "auth_required") return { items: [verifyItem()] };
    throw e;
  }
  return { items: mapItems(body) };
}

export async function home() {
  const s = await readSession();
  if (!s) return verifyRow();
  let body;
  try {
    body = await api("/api/home", { ui_lang: "es-MX" });
  } catch (e) {
    if (e && e.code === "auth_required") return verifyRow();
    throw e;
  }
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
  await requireSession();
  const media = (arg && arg.media) || "movie";
  const body = await api("/api/browse", {
    media: media,
    category: (arg && arg.category) || "all",
    batch: 1
  });
  return {
    items: mapItems(body),
    cursor: body && body.next_cursor ? String(body.next_cursor) : undefined
  };
}

export async function episodes(ref) {
  await requireSession();
  const r = parseRef(ref);
  const path = cfg("episodesPath", "/api/detail");
  const body = await api(path, { media: "tv", id: r.id });

  const out = [];
  const flat = (body && body.episodes) || [];
  for (let i = 0; i < flat.length; i += 1) {
    const e = flat[i];
    if (!e) continue;
    out.push({
      season: Number(e.season || e.season_number || 1),
      number: Number(e.episode || e.episode_number || i + 1),
      title: e.title || e.name || "Episodio " + (i + 1),
      overview: e.overview || undefined,
      still: e.still || e.still_path || undefined
    });
  }
  const seasons = (body && body.seasons) || [];
  for (let s = 0; s < seasons.length; s += 1) {
    const se = seasons[s] || {};
    const eps = se.episodes || [];
    for (let i = 0; i < eps.length; i += 1) {
      const e = eps[i];
      if (!e) continue;
      out.push({
        season: Number(se.season || se.number || 1),
        number: Number(e.episode || e.episode_number || i + 1),
        title: e.title || e.name || "Episodio " + (i + 1)
      });
    }
  }
  return { episodes: out };
}

// ── captura del reproductor ─────────────────────────────────────────

function watchUrl(r) {
  const tpl = String(cfg("watchPath", "/ver/{media}/{id}"));
  const hasSeason = tpl.indexOf("{season}") >= 0;
  let u = tpl
    .split("{media}").join(r.media === "tv" ? "tv" : "movie")
    .split("{id}").join(r.id)
    .split("{season}").join(r.season === undefined ? "" : String(r.season))
    .split("{episode}").join(r.episode === undefined ? "" : String(r.episode));
  if (!hasSeason && r.season !== undefined) {
    u += (u.indexOf("?") >= 0 ? "&" : "?") + "season=" + r.season + "&episode=" + (r.episode || 1);
  }
  return u.charAt(0) === "/" ? BASE + u : u;
}

function pickHeaders(src) {
  const out = {};
  if (!src) return out;
  const keys = Object.keys(src);
  for (let i = 0; i < keys.length; i += 1) {
    if (KEEP_HEADERS.indexOf(keys[i].toLowerCase()) >= 0) out[keys[i]] = src[keys[i]];
  }
  return out;
}

async function captureStream(r) {
  if (!kino.browser || !kino.browser.capture) return null;
  let res;
  try {
    res = await kino.browser.capture({
      url: watchUrl(r),
      match: ".m3u8",
      alsoMatch: [".mp4"],
      captureAll: true,
      timeoutMs: HIDDEN_TIMEOUT_MS
    });
  } catch (e) {
    log("captura falló: " + ((e && e.code) || "error"));
    return null;
  }
  const reqs = (res && res.requests) || [];
  for (let i = 0; i < reqs.length; i += 1) {
    const q = reqs[i] || {};
    const u = String(q.url || "");
    if (u.indexOf(".m3u8") < 0 && u.indexOf(".mp4") < 0) continue;
    return {
      url: absolutize(u),
      mime: u.indexOf(".m3u8") >= 0 ? HLS : MP4,
      headers: pickHeaders(q.headers),
      ua: res.userAgent
    };
  }
  return null;
}

// ── reproducción ────────────────────────────────────────────────────

async function probe(url, mimeHint, cookie) {
  const headers = {
    Accept: "*/*",
    Origin: BASE,
    Referer: BASE + "/",
    "User-Agent": UA_FALLBACK
  };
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
    else return null;
  }
  let quality = null;
  const m = /RESOLUTION=\s*\d+x(\d+)/i.exec(text);
  if (m) quality = Number(m[1]);
  return { url: url, mime: mime, quality: quality };
}

function streamCandidates(body) {
  const list = [];
  const src = (body && (body.streams || body.sources || body.links)) || [];
  if (Array.isArray(src)) {
    for (let i = 0; i < src.length; i += 1) if (src[i]) list.push(src[i]);
  }
  if (body && (body.url || body.proxy_url)) {
    list.push({ url: body.url, proxy_url: body.proxy_url, type: body.type });
  }
  return list;
}

function outHeaders(base, url, cookie) {
  const h = Object.assign({}, base);
  h.Accept = "*/*";
  if (!h.Origin) h.Origin = BASE;
  if (!h.Referer) h.Referer = BASE + "/";
  if (!h["User-Agent"]) h["User-Agent"] = UA_FALLBACK;
  if (cookie && url.indexOf(BASE + "/") === 0) h.Cookie = cookie;
  return h;
}

// inResolve decide si se intenta en oculto.
async function verifySession(inResolve) {
  let v = null;
  if (inResolve) {
    try { v = await captureHidden(BASE + "/"); } catch (e) { v = null; }
  }
  if (!v && allowWindow()) v = await captureVisual();
  if (!v) throw kino.error("auth_required", NO_WINDOW_MSG);
  await saveSession(v);
  return v;
}

async function resolveVerify() {
  await verifySession(true);
  throw kino.error("not_found", "Sesión verificada. Vuelve a Inicio.");
}

export async function resolve(ref) {
  const r = parseRef(ref);
  if (r.id === VERIFY_ID) return resolveVerify();
  if (!r.id) throw kino.error("not_found", "Título sin identificador");

  const cached = await readSession();

  const cap = await captureStream(r);
  if (cap) {
    const p = await probe(cap.url, cap.mime, cached && cached.cookie);
    if (p) {
      return {
        url: p.url,
        mime: p.mime,
        headers: outHeaders(cap.headers, p.url, cached && cached.cookie),
        expiresInSeconds: 7200,
        label: (p.quality ? p.quality + "p · " : "") + "Kinora"
      };
    }
    log("captura sin respuesta utilizable");
  }

  const sess = await getSession(false);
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
    if (!body || body.ok === false) continue;

    const cands = streamCandidates(body);
    const picks = [];
    for (let c = 0; c < cands.length && picks.length < 8; c += 1) {
      const raw = cands[c].proxy_url || cands[c].url || "";
      if (!raw) continue;
      const hint = cands[c].type === "mp4" ? MP4 : null;
      const p = await probe(absolutize(raw), hint, sess.cookie);
      if (p) picks.push(p);
    }
    if (!picks.length) continue;

    picks.sort(function (a, b) { return (b.quality || 0) - (a.quality || 0); });
    const main = picks[0];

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
      headers: outHeaders({ "User-Agent": sess.ua }, main.url, sess.cookie),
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

// ── pantalla ────────────────────────────────────────────────────────

// Fuera de resolve solo hay ventana.
async function autoVerify() {
  if (!allowWindow()) return null;
  if (!(await autoCooldownOk())) return null;
  let v = null;
  try { v = await captureVisual(); } catch (e) { v = null; }
  if (v) await saveSession(v);
  return v;
}

export async function screen(arg) {
  let s = await readSession();
  if (!s) s = await autoVerify();
  const ok = !!s;
  const text = ok
    ? "Sesión activa. Ya puedes buscar y reproducir."
    : allowWindow()
      ? "Sin sesión. Kinora pide una verificación antes de mostrar el catálogo."
      : "Sin sesión y sin ventana. Pulsa Reproducir en un título para verificar en oculto.";
  return {
    root: {
      type: "col",
      padding: 16,
      gap: 12,
      children: [
        { type: "text", style: "h2", text: "Kinora" },
        { type: "text", text: text },
        {
          type: "button",
          label: ok ? "Renovar sesión" : "Verificar sesión",
          variant: "primary",
          fill: true,
          onTap: { event: "verify" }
        }
      ]
    }
  };
}

export async function screenEvent(arg) {
  const ev = arg && arg.event;
  if (ev !== "verify") return {};
  await dropSession();
  try {
    await verifySession(false);
  } catch (e) {
    return { toast: "No se pudo verificar: " + ((e && e.userMessage) || "error") };
  }
  return { toast: "Sesión verificada" };
}

export async function action(arg) {
  const key = arg && arg.key;
  if (key === "sess") {
    await dropSession();
    try {
      await verifySession(false);
    } catch (e) {
      return { message: "No se pudo verificar: " + ((e && e.userMessage) || "error") };
    }
    return { message: "Sesión verificada." };
  }
  if (key === "about") return { message: "Kinora " + VERSION };
  return { message: "" };
}