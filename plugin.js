// keflix: catálogo y reproducción de Keflix para Kino.
const API = "https://script.google.com/macros/s/AKfycbzNK3ZBsDgg95FJ20z25AUJe6zIZsbXt3Z8XvZvWeQsiwBKrJMSex0zx571AGJSTEtLCg/exec";
const EMAIL = "keflix.kino.1797625547158@gmail.com";
const CRED = "d52f3c247df162029de5ea54d57b1046bcdccf3ea8efb8d5ca3a1fc3aa059c6a";
const DEV = "e65e43868f1eaf0c6753d647a4357fa01c0bdc9760a7f6a927ce778ea7791c2e";
const HLS = "application/vnd.apple.mpegurl";
const TTL = 600000;

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64(s) {
  let o = "";
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i);
    const b = i + 1 < s.length ? s.charCodeAt(i + 1) : -1;
    const c = i + 2 < s.length ? s.charCodeAt(i + 2) : -1;
    o += B64[a >> 2];
    o += B64[((a & 3) << 4) | (b < 0 ? 0 : b >> 4)];
    o += b < 0 ? "=" : B64[((b & 15) << 2) | (c < 0 ? 0 : c >> 6)];
    o += c < 0 ? "=" : B64[c & 63];
  }
  return o;
}

function dec(ref) {
  try { return JSON.parse(String(ref)); } catch (e) { throw kino.error("invalid_request", "ref inválida"); }
}

async function sess(force) {
  let s = force ? null : kino.storage.get("sess");
  if (s) return s;
  const r = await kino.fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: { json: { action: "apkLogin", deviceId: DEV, deviceName: "Kino", email: EMAIL, credential: CRED } },
    timeoutMs: 20000
  });
  let j = null;
  try { j = r.json(); } catch (e) { j = null; }
  if (!j || !j.ok) throw kino.error("unavailable", "sin sesión");
  s = j.data.session;
  kino.storage.set("sess", s, { ttlMs: 86400000 });
  return s;
}

async function call(action, extra, session) {
  const body = { action: action, deviceId: DEV, deviceName: "Kino", session: session };
  if (extra) for (const k of Object.keys(extra)) body[k] = extra[k];
  const r = await kino.fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: { json: body },
    timeoutMs: 25000
  });
  if (r.status === 429) throw kino.error("rate_limited", "demasiadas peticiones");
  try { return JSON.parse(r.text()); } catch (e) { throw kino.error("unavailable", "respuesta inválida"); }
}

async function api(action, extra) {
  let s = await sess(false);
  let j = await call(action, extra, s);
  if (!j.ok && String(j.error || "").toUpperCase().indexOf("SESSION") >= 0) {
    s = await sess(true);
    j = await call(action, extra, s);
  }
  if (!j.ok) throw kino.error("unavailable", String(j.error || "error del servidor"));
  return j.data;
}

async function catalog() {
  const at = kino.storage.get("catAt");
  const raw = kino.storage.get("cat");
  if (raw && at && Date.now() - Number(at) < TTL) {
    try { return JSON.parse(raw); } catch (e) {}
  }
  const list = await api("apkCatalog", null);
  const arr = Array.isArray(list) ? list : [];
  try {
    kino.storage.set("cat", JSON.stringify(arr), { ttlMs: TTL * 6 });
    kino.storage.set("catAt", String(Date.now()), { ttlMs: TTL * 6 });
  } catch (e) {}
  return arr;
}

function toItem(c) {
  const g = c.genres ? String(c.genres).split(",").map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 5) : undefined;
  return {
    id: String(c.id),
    ref: JSON.stringify({ i: c.id, u: c.url }),
    title: String(c.title || ""),
    kind: c.type === "SERIE" ? "series" : "movie",
    year: c.year || undefined,
    poster: c.poster || undefined,
    backdrop: c.backdrop || undefined,
    overview: c.overview || undefined,
    genres: g,
    badges: c.latestEpisode ? ["Nuevo episodio"] : undefined
  };
}

export async function search(q) {
  const needle = String((q && q.q) || "").trim().toLowerCase();
  const arr = await catalog();
  const out = arr.filter(function (c) {
    if (!needle) return true;
    const t = String(c.title || "").toLowerCase();
    const g = String(c.genres || "").toLowerCase();
    return t.indexOf(needle) >= 0 || g.indexOf(needle) >= 0;
  }).slice(0, 80).map(toItem);
  if (!out.length) throw kino.error("not_found", "sin resultados");
  return out;
}

export async function home() {
  const arr = await catalog();
  const rows = [];
  function row(id, title, genre, list) {
    const items = list.slice(0, 20).map(toItem);
    if (items.length) rows.push({ id: id, title: title, genre: genre, ref: "row:" + id, items: items });
  }
  row("estrenos", "Estrenos", "peliculas", arr.filter(function (c) { return (c.labels || []).indexOf("estreno") >= 0; }));
  row("series", "Series", "series", arr.filter(function (c) { return c.type === "SERIE"; }));
  row("peliculas", "Películas", "peliculas", arr.filter(function (c) { return c.type !== "SERIE"; }));
  row("accion", "Acción", "peliculas", arr.filter(function (c) { return (c.labels || []).indexOf("accion") >= 0; }));
  row("terror", "Terror", "otros", arr.filter(function (c) { return (c.labels || []).indexOf("terror") >= 0; }));
  return rows;
}

export async function browse(ref, cursor) {
  const arr = await catalog();
  const r = String(ref || "");
  let list;
  if (r === "row:series") list = arr.filter(function (c) { return c.type === "SERIE"; });
  else if (r === "row:peliculas") list = arr.filter(function (c) { return c.type !== "SERIE"; });
  else if (r.indexOf("row:") === 0 || r.indexOf("genre:") === 0) {
    const lab = r.replace(/^row:/, "").replace(/^genre:/, "");
    list = arr.filter(function (c) { return (c.labels || []).indexOf(lab) >= 0; });
  } else list = arr;
  const off = Number(cursor || 0) || 0;
  const page = list.slice(off, off + 60);
  return { items: page.map(toItem), next: off + 60 < list.length ? String(off + 60) : undefined };
}

export async function episodes(ref) {
  const o = dec(ref);
  const arr = await catalog();
  const c = arr.find(function (x) { return x.id === o.i; });
  if (!c) throw kino.error("not_found", "título no encontrado");
  const eps = (c.episodes || []).map(function (e) {
    const s = e.season || 1;
    return {
      season: s,
      number: e.episode,
      title: e.title || "Episodio " + e.episode,
      ref: JSON.stringify({ i: c.id, u: c.url, s: s, e: e.episode })
    };
  });
  if (!eps.length) throw kino.error("not_found", "sin episodios");
  return { episodes: eps };
}

function abs(u, base, dir) {
  if (/^https?:\/\//i.test(u)) return u;
  if (u.indexOf("//") === 0) return "https:" + u;
  if (u.charAt(0) === "/") {
    const i = base.indexOf("/", 8);
    return (i < 0 ? base : base.slice(0, i)) + u;
  }
  return dir + u;
}

function rewrite(text, base) {
  const dir = base.slice(0, base.lastIndexOf("/") + 1);
  return text.split("\n").map(function (line) {
    const t = line.trim();
    if (!t) return line;
    if (t.charAt(0) === "#") {
      return t.replace(/URI="([^"]+)"/, function (m, u) { return 'URI="' + abs(u, base, dir) + '"'; });
    }
    return abs(t, base, dir);
  }).join("\n");
}

function key() {
  return "s" + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36);
}

export async function resolve(ref) {
  const o = dec(ref);
  const data = await api("apkStream", { contentId: o.i, season: o.s || 0, episode: o.e || 0, pageUrl: o.u });
  const v = (data && data.videoUrls) || {};
  let url = typeof v.es_latino === "string" ? v.es_latino : "";
  if (!url) {
    for (const k of Object.keys(v)) {
      if (typeof v[k] === "string" && v[k].indexOf("https://") === 0) { url = v[k]; break; }
    }
  }
  if (!url) throw kino.error("not_found", "sin enlace de video");
  const k = key();
  if (/\.m3u8/i.test(url)) {
    const r = await kino.fetch(url, { timeoutMs: 20000 });
    if (!r.ok) throw kino.error("unavailable", "playlist " + r.status);
    const text = rewrite(r.text(), url);
    kino.storage.set(k, JSON.stringify({ t: 1, b: text }), { ttlMs: 3600000 });
    return { source: "plugin", handle: k, size: text.length, mime: HLS };
  }
  let len = 0;
  try {
    const h = await kino.fetch(url, { method: "HEAD", timeoutMs: 15000 });
    if (h.ok) len = Number(h.headers["content-length"] || 0);
  } catch (e) {}
  if (!(len > 0)) {
    const g = await kino.fetch(url, { headers: { Range: "bytes=0-0" }, timeoutMs: 15000 });
    const cr = String(g.headers["content-range"] || "");
    const m = cr.lastIndexOf("/");
    if (m >= 0) len = Number(cr.slice(m + 1));
    if (!(len > 0)) throw kino.error("unavailable", "sin tamaño");
  }
  kino.storage.set(k, JSON.stringify({ t: 2, u: url }), { ttlMs: 3600000 });
  return { source: "plugin", handle: k, size: len, mime: "video/mp4" };
}

export async function read(arg) {
  const raw = kino.storage.get(arg.handle);
  if (!raw) throw kino.error("not_found", "stream caducado");
  const o = JSON.parse(raw);
  if (o.t === 2) {
    const r = await kino.fetch(o.u, { headers: { Range: "bytes=" + arg.offset + "-" + (arg.offset + arg.length - 1) }, timeoutMs: 20000 });
    if (r.status !== 206 && !r.ok) throw kino.error("unavailable", "segmento " + r.status);
    return { bytes: r.base64() };
  }
  return { bytes: b64(o.b.slice(arg.offset, arg.offset + arg.length)) };
}