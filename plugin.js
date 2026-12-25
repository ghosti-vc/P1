mkdir -p ~/cdev/p && cd ~/cdev/p
cat > plugin.js <<'EOF'
const API = "https://colegialasdeverdad.com/wp-json/cdev/v1/";
const SITE = "https://colegialasdeverdad.com/";
const PLAYER = "https://colegialasdeverdad.vip/index.php";
const UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const TTL = 480000;
const B64C = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const pageCache = new Map();
const plists = new Map();
const urlCache = new Map();

function enc(s) { return new TextEncoder().encode(s); }

function b64(u8) {
  let o = "";
  for (let i = 0; i < u8.length; i += 3) {
    const a = u8[i], b = u8[i + 1], c = u8[i + 2];
    o += B64C[a >> 2];
    o += B64C[((a & 3) << 4) | ((b || 0) >> 4)];
    o += b === undefined ? "=" : B64C[((b & 15) << 2) | ((c || 0) >> 6)];
    o += c === undefined ? "=" : B64C[c & 63];
  }
  return o;
}

const B64I = {};
for (let i = 0; i < B64C.length; i++) B64I[B64C[i]] = i;

function fromB64(s) {
  s = String(s).replace(/[^A-Za-z0-9+/]/g, "");
  const out = [];
  for (let i = 0; i < s.length; i += 4) {
    const n = (B64I[s[i]] << 18) | (B64I[s[i + 1]] << 12) | ((B64I[s[i + 2]] || 0) << 6) | (B64I[s[i + 3]] || 0);
    out.push((n >> 16) & 255);
    if (s[i + 2] !== undefined) out.push((n >> 8) & 255);
    if (s[i + 3] !== undefined) out.push(n & 255);
  }
  return new Uint8Array(out);
}

function b64u(s) {
  return b64(enc(s)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function slugOf(u) {
  try {
    const p = new URL(u).pathname.split("/").filter(Boolean);
    return p.length ? p[p.length - 1] : "";
  } catch (e) { return ""; }
}

function mins(d) {
  if (!d) return undefined;
  const p = String(d).split(":").map(Number);
  if (p.some(isNaN)) return undefined;
  let s = 0;
  for (const n of p) s = s * 60 + n;
  return Math.max(1, Math.round(s / 60));
}

async function req(url, opt) {
  const o = opt || {};
  const h = { "User-Agent": UA, "Referer": SITE };
  if (o.headers) for (const k in o.headers) h[k] = o.headers[k];
  return kino.fetch(url, { method: o.method || "GET", headers: h, body: o.body });
}

async function json(path) {
  const r = await req(API + path);
  if (r.status !== 200) throw kino.error("network", "HTTP " + r.status);
  return r.json();
}

function rewrite(text, base) {
  const abs = function (u) {
    try { return new URL(u, base).href; } catch (e) { return u; }
  };
  return text.split("\n").map(function (l) {
    const t = l.trim();
    if (!t) return l;
    if (t.charAt(0) === "#") {
      return l.replace(/URI="([^"]+)"/g, function (m, u) { return 'URI="' + abs(u) + '"'; });
    }
    return abs(t);
  }).join("\n");
}

function vItem(v, out) {
  const slug = slugOf(v.link);
  if (!slug || out.seen.has(slug)) return;
  out.seen.add(slug);
  out.arr.push({
    id: slug, ref: "v:" + slug, title: v.titulo, kind: "series",
    poster: v.imagen || undefined, overview: v.categoria || undefined,
    runtimeMinutes: mins(v.duracion)
  });
}

function sItem(s, out) {
  const slug = slugOf(s.enlace);
  if (!slug) return;
  const id = "s." + slug;
  if (out.seen.has(id)) return;
  out.seen.add(id);
  out.arr.push({
    id: id, ref: "s:" + slug, title: s.titulo, kind: "series",
    poster: s.poster || s.imagen || undefined, runtimeMinutes: mins(s.duracion)
  });
}

async function pageHtml(slug) {
  const now = Date.now();
  const c = pageCache.get(slug);
  if (c && now - c.t < TTL) return c.h;
  const r = await req(SITE + slug + "/");
  if (r.status !== 200) throw kino.error("not_found", "Video no disponible");
  const h = await r.text();
  if (pageCache.size > 40) pageCache.clear();
  pageCache.set(slug, { t: now, h: h });
  return h;
}

async function playlist(slug) {
  const c = plists.get(slug);
  if (c) return c;
  const r = await req(SITE + "shorts/" + slug + "/");
  if (r.status !== 200) throw kino.error("not_found", "Short no disponible");
  const h = await r.text();
  const m = h.match(/https:\/\/cdn\.colegialasdeverdad\.vip\/shorts\/[^"'\s<>]+\.m3u8/);
  if (!m) throw kino.error("not_found", "Sin origen del short");
  const src = m[0].replace(/&amp;/g, "&");
  const pr = await req(src);
  if (pr.status !== 200) throw kino.error("network", "HTTP " + pr.status);
  const buf = enc(rewrite(await pr.text(), src));
  if (plists.size > 30) plists.clear();
  plists.set(slug, buf);
  return buf;
}

export async function search(query) {
  const q = String((query && query.q) || "").trim();
  const out = { arr: [], seen: new Set() };
  if (!q) return out.arr;
  try {
    const j = await json("buscar?tipo=videos&q=" + encodeURIComponent(q));
    for (const v of (j.videos || [])) vItem(v, out);
  } catch (e) {}
  try {
    const j = await json("shorts?pagina=1&buscar=" + encodeURIComponent(q));
    for (const s of (j.items || [])) sItem(s, out);
  } catch (e) {}
  return out.arr;
}

export async function home() {
  const rows = [];
  const add = async function (id, title, path, kind, ref) {
    try {
      const j = await json(path);
      const out = { arr: [], seen: new Set() };
      if (kind === "s") for (const s of (j.items || [])) sItem(s, out);
      else for (const v of (j.videos || [])) vItem(v, out);
      if (!out.arr.length) return;
      const row = { id: id, title: title, items: out.arr };
      if (ref) row.ref = ref;
      rows.push(row);
    } catch (e) {}
  };
  await add("shorts", "Shorts", "shorts?pestana=trending&pagina=1", "s", "");
  await add("mex", "Mexicanas", "shorts?categoria=colegialas-mexicanas&pagina=1", "s", "c:colegialas-mexicanas");
  await add("cas", "Porno casero", "shorts?categoria=porno-casero&pagina=1", "s", "c:porno-casero");
  await add("cul", "Culonas", "shorts?categoria=culonas&pagina=1", "s", "c:culonas");
  await add("jov", "Jovencitas", "shorts?categoria=jovencitas-xxx&pagina=1", "s", "c:jovencitas-xxx");
  await add("ama", "Amateur mexicano", "shorts?categoria=amateur-mexicano&pagina=1", "s", "c:amateur-mexicano");
  return rows;
}

export async function browse(ref, cursor) {
  const slug = String(ref || "").replace(/^c:/, "");
  const page = Math.max(1, Number(cursor || "1") || 1);
  const j = await json("shorts?categoria=" + encodeURIComponent(slug) + "&pagina=" + page);
  const out = { arr: [], seen: new Set() };
  for (const s of (j.items || [])) sItem(s, out);
  const res = { items: out.arr };
  if (j.mas) res.next = String(page + 1);
  return res;
}

export async function episodes(ref) {
  if (String(ref).indexOf("s:") === 0) {
    return { episodes: [{ number: 1, ref: ref, title: "Short" }] };
  }
  const slug = String(ref).replace(/^v:/, "");
  const h = await pageHtml(slug);
  const eps = [{ number: 1, ref: "v:" + slug, title: "Completo" }];
  const sm = h.match(/colegialasdeverdad\.com\/shorts\/([a-z0-9-]+)\//);
  if (sm) eps.push({ number: 2, ref: "s:" + sm[1], title: "Short" });
  return { episodes: eps };
}

async function sizeOf(url) {
  try {
    const r = await req(url, { method: "HEAD" });
    const h = r.headers || {};
    const cl = h["content-length"] || h["Content-Length"];
    if (cl) return Number(cl);
  } catch (e) {}
  const r2 = await req(url, { headers: { Range: "bytes=0-0" } });
  const h2 = r2.headers || {};
  const cr = h2["content-range"] || h2["Content-Range"];
  const m = cr ? String(cr).match(/\/(\d+)\s*$/) : null;
  if (m) return Number(m[1]);
  throw kino.error("network", "Sin tamano");
}

async function videoUrl(slug) {
  const now = Date.now();
  const c = urlCache.get(slug);
  if (c && now - c.t < TTL) return c;
  const h = await pageHtml(slug);
  const m = h.match(/data-cdev-iframe-payload="([^"]+)"/);
  if (!m) throw kino.error("not_found", "Sin reproductor para este video");
  const r = await req(PLAYER, {
    method: "POST",
    body: "payload=" + encodeURIComponent(m[1]),
    headers: { "Content-Type": "application/x-www-form-urlencoded" }
  });
  if (r.status !== 200) throw kino.error("network", "HTTP " + r.status);
  const body = await r.text();
  const u = body.match(/https:\/\/cdn\.colegialasdeverdad\.vip\/videos\/[^"'\s<>?]+\.mp4\?[^"'\s<>]+/);
  if (!u) throw kino.error("not_found", "Sin origen de video");
  const url = u[0].replace(/&amp;/g, "&");
  const size = await sizeOf(url);
  const rec = { url: url, size: size, t: now };
  if (urlCache.size > 40) urlCache.clear();
  urlCache.set(slug, rec);
  return rec;
}

export async function resolve(ref) {
  const r = String(ref);
  if (r.indexOf("s:") === 0) {
    const slug = r.slice(2);
    const buf = await playlist(slug);
    return { source: "plugin", handle: "s1." + slug, size: buf.length, mime: "application/vnd.apple.mpegurl" };
  }
  const slug = r.replace(/^v:/, "");
  const rec = await videoUrl(slug);
  return { source: "plugin", handle: "v1." + b64u(rec.url), size: rec.size, mime: "video/mp4" };
}

export async function read(arg) {
  const handle = String(arg.handle);
  const offset = Number(arg.offset) || 0;
  const length = Number(arg.length) || 0;
  const dot = handle.indexOf(".");
  const tag = handle.slice(0, dot);
  const key = handle.slice(dot + 1);
  if (tag === "s1") {
    const buf = await playlist(key);
    return { bytes: b64(buf.subarray(offset, offset + length)) };
  }
  const rec = await videoUrl(key);
  if (offset >= rec.size) return { bytes: "" };
  const end = Math.min(offset + length, rec.size) - 1;
  const r = await req(rec.url, { headers: { Range: "bytes=" + offset + "-" + end } });
  if (r.status !== 206 && r.status !== 200) throw kino.error("network", "HTTP " + r.status);
  let u8;
  if (typeof r.arrayBuffer === "function") u8 = new Uint8Array(await r.arrayBuffer());
  else u8 = fromB64(await r.base64());
  if (u8.length > length) u8 = u8.subarray(0, length);
  return { bytes: b64(u8) };
}
EOF