const BASE = "https://tv.aoneroom.com";
const HOSTP = "tv.aoneroom.com";
const SECRET = "76iRl07s0xSN9jqmEWAt79EBJZulIQIsV64FZr2O";
const CERT = "03d4b741632d136bc23e2de4c6adcdb7712f1980b619c183221801730bbd0410";
const PKG = "com.community.mbox.tv";

const K = [];
for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
const S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
           4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];

function md5(b) {
  const l = b.length, n = (((l + 8) >> 6) + 1) * 16;
  const w = new Int32Array(n);
  for (let i = 0; i < l; i++) w[i >> 2] |= b[i] << ((i % 4) * 8);
  w[l >> 2] |= 0x80 << ((l % 4) * 8);
  w[n - 2] = l * 8;
  let a = 1732584193, bb = -271733879, c = -1732584194, d = 271733878;
  for (let i = 0; i < n; i += 16) {
    const oa = a, ob = bb, oc = c, od = d;
    for (let j = 0; j < 64; j++) {
      let f, g;
      if (j < 16) { f = (bb & c) | (~bb & d); g = j; }
      else if (j < 32) { f = (d & bb) | (~d & c); g = (5 * j + 1) % 16; }
      else if (j < 48) { f = bb ^ c ^ d; g = (3 * j + 5) % 16; }
      else { f = c ^ (bb | ~d); g = (7 * j) % 16; }
      const t = d;
      d = c;
      c = bb;
      const x = (a + f + K[j] + w[i + g]) | 0;
      bb = (bb + ((x << S[j]) | (x >>> (32 - S[j])))) | 0;
      a = t;
    }
    a = (a + oa) | 0;
    bb = (bb + ob) | 0;
    c = (c + oc) | 0;
    d = (d + od) | 0;
  }
  const out = [];
  for (const v of [a, bb, c, d]) for (let i = 0; i < 4; i++) out.push((v >> (i * 8)) & 255);
  return out;
}

function utf8(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
    else if (c < 0xd800 || c >= 0xe000) {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    } else {
      i++;
      const d = s.charCodeAt(i);
      const u = 0x10000 + ((c & 0x3ff) << 10) + (d & 0x3ff);
      out.push(0xf0 | (u >> 18), 0x80 | ((u >> 12) & 63),
               0x80 | ((u >> 6) & 63), 0x80 | (u & 63));
    }
  }
  return out;
}

function hex(b) {
  let s = "";
  for (const v of b) s += (v < 16 ? "0" : "") + v.toString(16);
  return s;
}

const md5hex = (s) => hex(md5(utf8(s)));

const AB = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64bytes(b) {
  let o = "";
  for (let i = 0; i < b.length; i += 3) {
    const a = b[i], c = b[i + 1], d = b[i + 2];
    o += AB[a >> 2] + AB[((a & 3) << 4) | ((c || 0) >> 4)];
    o += c === undefined ? "=" : AB[((c & 15) << 2) | ((d || 0) >> 6)];
    o += d === undefined ? "=" : AB[d & 63];
  }
  return o;
}

function b64dec(s) {
  const t = String(s).replace(/[^A-Za-z0-9+/]/g, "");
  const out = [];
  for (let i = 0; i < t.length; i += 4) {
    const n = (AB.indexOf(t[i]) << 18) | (AB.indexOf(t[i + 1]) << 12) |
              ((AB.indexOf(t[i + 2]) & 63) << 6) | (AB.indexOf(t[i + 3]) & 63);
    out.push((n >> 16) & 255);
    if (t[i + 2] !== undefined) out.push((n >> 8) & 255);
    if (t[i + 3] !== undefined) out.push(n & 255);
  }
  return out;
}

function hmac(k, msg) {
  const inner = [], outer = [];
  for (let i = 0; i < 64; i++) { inner.push(k[i] ^ 0x36); outer.push(k[i] ^ 0x5c); }
  return md5(outer.concat(md5(inner.concat(msg))));
}

const rnd = (n) => Array.from({ length: n }, () =>
  "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");

async function state() {
  let s = await kino.storage.get("mb");
  try { s = s && typeof s === "string" ? JSON.parse(s) : s; } catch (e) { s = null; }
  if (!s || !s.did) {
    s = { did: rnd(32), gaid: rnd(32) + "-" + rnd(4) + "-" + rnd(4) + "-" + rnd(4) + "-" + rnd(12), token: "" };
    await kino.storage.set("mb", JSON.stringify(s));
  }
  return s;
}

function clientInfo(s) {
  return JSON.stringify({
    package_name: PKG, version_name: "1.1.9.0820.04", version_code: "50040018",
    os: "android", os_version: "13", device_id: s.did, gaid: s.gaid,
    brand: "samsung", model: "SM-G991B", system_language: "es",
    net: "NETWORK_WIFI", region: "US", country_iso_code: "US",
    timezone: "America/Bogota", sp_code: "334030", "X-Play-Mode": "2"
  });
}

async function call(method, path, params, body, s) {
  const q = Object.keys(params || {}).sort()
    .map((k) => k + "=" + params[k]).join("&");
  const resource = path + (q ? "?" + q : "");
  const ts = String(Date.now());
  const b = body ? utf8(body) : null;
  const canon = [
    method, "application/json", "application/json;charset=UTF-8",
    b ? String(b.length) : "", ts, b ? hex(md5(b)) : "", resource
  ].join("\n");
  const stamp = String(Math.floor(Number(ts) / 1000)) +
    ts.slice(-3) + "000" + Math.floor(Math.random() * 1000);
  const h = {
    "Accept": "application/json",
    "Content-Type": "application/json;charset=UTF-8",
    "User-Agent": PKG + "/50040018 (Linux; U; Android 13; es_CO; SM-G991B; Build/TQ2A.230405.003; Cronet/135.0.7012.3)",
    "X-M-Version": "4.0.02",
    "X-Client-Build": stamp + "." + md5hex(CERT + "oneroom" + stamp),
    "X-Client-Token": ts + "," + md5hex(ts.split("").reverse().join("")),
    "x-tr-signature": ts + "|2|" + b64bytes(hmac(b64dec(SECRET), utf8(canon))),
    "x-tr-signature-method": "HMAC-MD5",
    "x-tr-devtype": "android",
    "x-tr-region": "US",
    "x-tr-meta-gaid": s.gaid,
    "X-Client-Info": clientInfo(s),
    "X-Play-Mode": "stream",
    "X-Family-Mode": "0",
    "X-Forwarded-For": "103.241." + (1 + Math.floor(Math.random() * 250)) +
      "." + (1 + Math.floor(Math.random() * 250))
  };
  if (s.token) h["Authorization"] = "Bearer " + s.token;
  const r = await kino.fetch(BASE + resource, {
    method: method, headers: h, body: body || undefined
  });
  if (r.status === 429) throw kino.error("rate_limited", "demasiadas peticiones");
  const raw = await r.text();
  let j = null;
  try { j = JSON.parse(raw); } catch (e) {}
  if (!j) throw kino.error("unavailable", String(raw).slice(0, 80));
  if (j.code === 401 || j.code === 403) throw kino.error("unavailable", j.message || "sin acceso");
  if (j.code !== 0) throw kino.error("unavailable", j.message || "error " + j.code);
  return j.data || {};
}

async function boot() {
  const s = await state();
  if (!s.token) {
    const d = await call("POST", "/wefeed-tv-bff/user/visitor-login", null, "{}", s);
    s.token = d.token;
    await kino.storage.set("mb", JSON.stringify(s));
  }
  return s;
}

function item(v) {
  const id = String(v.subjectId || v.id || "");
  const t = Number(v.subjectType);
  return {
    id: id,
    ref: "m:" + id,
    title: String(v.title || "Sin título").trim(),
    kind: t === 2 ? "series" : "movie",
    overview: v.description ? String(v.description).slice(0, 400) : undefined,
    year: v.releaseDate ? String(v.releaseDate).slice(0, 4) : undefined,
    poster: (v.cover && (v.cover.url || v.cover)) || undefined,
    genres: String(v.genre || "").split(/[,，]/).map((x) => x.trim())
      .filter(Boolean).slice(0, 3),
    rating: Number(v.score) > 0 ? Number(v.score) : undefined,
    duration: v.duration ? Number(v.duration) : undefined
  };
}

function collect(d) {
  const out = [];
  for (const blk of d.items || []) {
    for (const s of blk.subjects || []) if (s && s.subjectId) out.push(item(s));
  }
  return out;
}

function genreOf(id, name) {
  const t = (String(id) + " " + String(name)).toLowerCase();
  if (/serie|series|tv|show|drama/.test(t)) return "series";
  if (/anime|animaci|kids|infantil/.test(t)) return "anime";
  return "peliculas";
}

async function row(s, tab) {
  const d = await call("GET", "/wefeed-tv-bff/home/operating",
    { tabId: tab.id, page: "1", perPage: "24", host: HOSTP }, null, s);
  const items = collect(d);
  if (!items.length) return null;
  return {
    id: "t" + tab.id, title: tab.name, ref: "t:" + tab.id,
    items: items.slice(0, 24), genre: genreOf(tab.id, tab.name)
  };
}

export async function home() {
  const s = await boot();
  const tabs = await call("GET", "/wefeed-tv-bff/tab/list", null, null, s);
  const list = (tabs.tabs || [])
    .map((t) => ({ id: String(t.tabId || ""), name: String(t.name || t.tabId || "") }))
    .filter((t) => t.id);
  const rows = [];
  for (const t of list) {
    if (/inicio|home/i.test(t.name)) continue;
    try { const r = await row(s, t); if (r) rows.push(r); } catch (e) {}
  }
  if (!rows.length) {
    for (const t of list) {
      try { const r = await row(s, t); if (r) rows.push(r); } catch (e) {}
    }
  }
  if (!rows.length) throw kino.error("unavailable", "MovieBox no devolvió catálogo");
  return rows;
}

export async function browse(ref, cursor) {
  const s = await boot();
  if (!ref || !ref.startsWith("t:")) return { items: [] };
  const page = String(Number(cursor) || 1);
  const d = await call("GET", "/wefeed-tv-bff/home/operating",
    { tabId: ref.slice(2), page: page, perPage: "24", host: HOSTP }, null, s);
  const items = collect(d);
  return { items: items, nextCursor: items.length ? String(Number(page) + 1) : undefined };
}

export async function search(q) {
  const s = await boot();
  const kw = String(q.q || "").trim();
  if (!kw) return [];
  let d = await call("GET", "/wefeed-tv-bff/search/result",
    { keyword: kw, page: "1", perPage: "24", subjectType: "0", host: HOSTP }, null, s);
  let out = (d.items || []).map(item).filter((x) => x.title && x.id);
  if (!out.length) {
    d = await call("GET", "/wefeed-tv-bff/search/everyone",
      { keyword: kw, host: HOSTP }, null, s);
    out = (d.items || []).map(item).filter((x) => x.title && x.id);
  }
  return out;
}

function pickStream(p) {
  const list = p.streams || p.resources || [];
  const mp4 = list.find((x) => {
    const u = String((x && x.url) || x || "");
    return String((x && x.format) || "").toUpperCase() === "MP4" || /\.mp4(\?|$)/i.test(u);
  });
  return mp4 || list[0];
}

export async function episodes(ref) {
  const s = await boot();
  const id = String(ref).replace(/^[ms]:/, "").split(":")[0];
  const det = await call("GET", "/wefeed-tv-bff/subject/get",
    { subjectId: id, host: HOSTP }, null, s);
  const serie = { ref: "m:" + id, title: String(det.title || "Sin título") };
  if (Number(det.subjectType) !== 2) {
    return {
      series: serie,
      episodes: [{ season: 1, number: 1, ref: "m:" + id + ":0:0", title: "Película" }]
    };
  }
  const sea = await call("GET", "/wefeed-tv-bff/subject/season-info",
    { subjectId: id, host: HOSTP }, null, s);
  const episodes = [];
  for (const sn of sea.seasons || []) {
    const se = Number(sn.se || 1);
    const max = Math.min(Number(sn.maxEp || 0), 99999);
    for (let ep = 1; ep <= max; ep++) {
      episodes.push({
        season: se, number: ep, ref: "m:" + id + ":" + se + ":" + ep,
        title: "T" + se + " E" + ep
      });
    }
  }
  if (!episodes.length) {
    episodes.push({ season: 1, number: 1, ref: "m:" + id + ":1:1", title: "T1 E1" });
  }
  return { series: serie, episodes: episodes };
}

export async function resolve(ref) {
  const s = await boot();
  const parts = String(ref).replace(/^[ms]:/, "").split(":");
  const id = parts[0];
  const det = await call("GET", "/wefeed-tv-bff/subject/get",
    { subjectId: id, host: HOSTP }, null, s);
  let se = parts[1] || "0";
  let ep = parts[2] || "0";
  if (Number(det.subjectType) === 2 && (!parts[1] || !parts[2])) {
    try {
      const sea = await call("GET", "/wefeed-tv-bff/subject/season-info",
        { subjectId: id, host: HOSTP }, null, s);
      const first = (sea.seasons || [])[0];
      if (first) se = String(first.se || 1);
      ep = "1";
    } catch (e) {}
  }
  const p = await call("GET", "/wefeed-tv-bff/subject/play-info/v2",
    { subjectId: id, se: se, ep: ep, vipLevel: "2", host: HOSTP }, null, s);
  const r = pickStream(p);
  const url = r && (r.url || r);
  if (!url) throw kino.error("unavailable", "MovieBox no entregó el enlace");
  const mime = /\.mpd(\?|$)/i.test(url) ? "application/dash+xml" : "video/mp4";
  const headers = r && r.signCookie ? { Cookie: r.signCookie } : undefined;
  return { url: url, mime: mime, headers: headers };
}