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

function unb64u(s) {
  return new TextDecoder().decode(fromB64(String(s).replace(/-/g, "+").replace(/_/g, "/")));
}

function dec(s) {
  return String(s)
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); })
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&hellip;/g, "\u2026").replace(/&laquo;/g, "\u00ab").replace(/&raquo;/g, "\u00bb");
}

function pathOf(u) {
  try { return new URL(u).pathname.replace(/^\/+|\/+$/g, ""); } catch (e) { return ""; }
}

function slugOf(u) {
  const p = pathOf(u).split("/").filter(Boolean);
  return p.length ? p[p.length - 1] : "";
}

function mins(d) {
  if (!d) return undefined;
  const p = String(d).split(":").map(Number);
  if (p.some(isNaN)) return undefined;
  let s = 0;
  for (const n of p) s = s * 60 + n;
  return Math.max(1, Math.round(s / 60));
}

function qOf(query) {
  let s = "";
  if (typeof query === "string") s = query;
  else if (query) s = String(query.q || query.query || query.term || "");
  return s.trim().replace(/-+/g, " ").replace(/\s+/g, " ").trim();
}

function qRef(q) { return "q:" + b64u(qOf(q)); }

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
    id: slug, ref: "v:" + slug, title: dec(v.titulo || slug), kind: "series",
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
    id: id, ref: "s:" + slug, title: dec(s.titulo || slug), kind: "series",
    poster: s.poster || s.imagen || undefined, runtimeMinutes: mins(s.duracion)
  });
}

function parseCards(html) {
  const out = { arr: [], seen: new Set() };
  const parts = String(html).split('<div class="--card');
  for (let i = 1; i < parts.length; i++) {
    const c = parts[i];
    const h = c.match(/href="https:\/\/colegialasdeverdad\.com\/([a-z0-9-]+)\/"/);
    if (!h) continue;
    const slug = h[1];
    if (slug === "shorts" || slug === "categorias" || slug === "etiquetas" || slug === "trending") continue;
    if (out.seen.has(slug)) continue;
    const img = c.match(/<img[^>]+src="([^"]+)"/);
    const alt = c.match(/alt="([^"]*)"/);
    const h3 = c.match(/<h3>([^<]*)<\/h3>/);
    const dur = c.match(/--th-i">([0-9:]+)</);
    out.seen.add(slug);
    out.arr.push({
      id: slug, ref: "v:" + slug, kind: "series",
      title: dec((h3 && h3[1]) || (alt && alt[1]) || slug),
      poster: img ? img[1] : undefined,
      runtimeMinutes: mins(dur && dur[1])
    });
  }
  return out.arr;
}

function parseShorts(html) {
  const out = { arr: [], seen: new Set() };
  const parts = String(html).split('<div class="swiper-slide cdev-short');
  for (let i = 1; i < parts.length; i++) {
    const c = parts[i];
    const h = c.match(/href="https:\/\/colegialasdeverdad\.com\/shorts\/([a-z0-9-]+)\//);
    if (!h) continue;
    const slug = h[1];
    const id = "s." + slug;
    if (out.seen.has(id)) continue;
    const img = c.match(/src="([^"]+)"/);
    const alt = c.match(/alt="([^"]*)"/);
    out.seen.add(id);
    out.arr.push({
      id: id, ref: "s:" + slug, kind: "series",
      title: dec((alt && alt[1]) || slug), poster: img ? img[1] : undefined
    });
  }
  return out.arr;
}

const RESERVED = {
  shorts: 1, categorias: 1, etiquetas: 1, trending: 1, "paginas-porno": 1, tag: 1,
  page: 1, faq: 1, contacto: 1, reportes: 1, tos: 1, dmca: 1, "planes-vip": 1,
  search: 1, "18-usc-2257": 1
};

function catItem(slug, name) {
  return { id: "c." + slug, ref: "d:" + b64u(slug), kind: "series", title: name };
}

async function catList(page) {
  const out = [];
  const seen = new Set();
  try {
    const base = API.replace("cdev/v1/", "wp/v2/");
    const r = await req(base + "categories?per_page=100&orderby=count&order=desc&page=" + page);
    if (r.status === 200) {
      const arr = await r.json();
      if (Array.isArray(arr) && arr.length) {
        for (const c of arr) {
          const slug = pathOf(c.link || "");
          if (!slug || seen.has(slug)) continue;
          seen.add(slug);
          out.push(catItem(slug, dec(c.name || slug)));
        }
        return { items: out, next: arr.length >= 100 };
      }
    }
  } catch (e) {}
  try {
    const r2 = await req(SITE + "categorias/" + (page > 1 ? "page/" + page + "/" : ""));
    if (r2.status !== 200) return { items: [], next: false };
    const h = await r2.text();
    const re = /<a[^>]+href="https:\/\/colegialasdeverdad\.com\/([a-z0-9\-\/]+)\/"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = re.exec(h))) {
      const slug = m[1];
      if (RESERVED[slug] || seen.has(slug)) continue;
      const txt = dec(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      if (!txt || txt.length > 60) continue;
      seen.add(slug);
      out.push(catItem(slug, txt));
    }
    return { items: out, next: /rel=["']next["']/.test(h) };
  } catch (e) {
    return { items: [], next: false };
  }
}

async function listing(url) {
  const r = await req(url);
  if (r.status !== 200) return { items: [], next: false, html: "" };
  const h = await r.text();
  return { items: parseCards(h), next: /rel=["']next["']/.test(h), html: h };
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
  const q = qOf(query);
  const out = { arr: [], seen: new Set() };
  if (!q) return out.arr;
  const add = function (arr) {
    for (const it of arr) {
      if (out.seen.has(it.id)) continue;
      out.seen.add(it.id);
      out.arr.push(it);
    }
  };
  let data = { items: [], next: false, html: "" };
  try { data = await listing(SITE + "search/" + encodeURIComponent(q) + "/"); } catch (e) {}
  if (!data.items.length) {
    try { data = await listing(SITE + "?s=" + encodeURIComponent(q)); } catch (e) {}
  }
  add(parseShorts(data.html));
  add(data.items);
  if (data.next) {
    out.arr.push({
      id: "q.more", ref: qRef(q), kind: "series",
      title: "Ver todos los resultados",
      overview: "Resultados para: " + q
    });
  }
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

const CATS = { xv: "paginas-porno/xvideos" };

const ROWS = [
  ["new", "Recien subidos", "", "h:new"],
  ["tre", "Tendencias", "trending/", "t:trending"],
  ["vis", "Mas vistos", "?filter=most-viewed", "f:most-viewed"],
  ["lar", "Mas largos", "?filter=longest", "f:longest"],
  ["com", "Mas comentados", "?filter=most-commented", "f:most-commented"],
  ["mex", "Mexicanas", "colegialas-mexicanas/", "c:colegialas-mexicanas"],
  ["cas", "Porno casero", "porno-casero/", "c:porno-casero"],
  ["cul", "Culonas", "culonas/", "c:culonas"],
  ["jov", "Jovencitas", "jovencitas-xxx/", "c:jovencitas-xxx"],
  ["ama", "Amateur mexicano", "amateur-mexicano/", "c:amateur-mexicano"],
  ["xv", "XVideos", "paginas-porno/xvideos/", "c:xv"]
];

const TERMS = ["chavita", "culona", "profe", "prima", "prepa", "casero", "mexicana", "vecina"];

export async function home() {
  const rows = [];
  const sug = [];
  for (const t of TERMS) {
    sug.push({ id: "q." + t, ref: qRef(t), kind: "series", title: "Buscar: " + t });
  }
  rows.push({ id: "bus", title: "Buscar", ref: qRef(TERMS[0]), items: sug });
  try {
    const j = await json("shorts?pestana=trending&pagina=1");
    const out = { arr: [], seen: new Set() };
    for (const s of (j.items || [])) sItem(s, out);
    if (out.arr.length) rows.push({ id: "sho", title: "Shorts", ref: "s:shorts", items: out.arr });
  } catch (e) {}
  try {
    const c = await catList(1);
    if (c.items.length) rows.push({ id: "cat", title: "Categorias", ref: "g:", items: c.items });
  } catch (e) {}
  for (const r of ROWS) {
    try {
      const data = await listing(SITE + r[2]);
      if (!data.items.length) continue;
      rows.push({ id: r[0], title: r[1], ref: r[3], items: data.items });
    } catch (e) {}
  }
  return rows;
}

export async function browse(ref, cursor) {
  const r = String(ref || "");
  const page = Math.max(1, Number(cursor || "1") || 1);
  if (r === "s:shorts") {
    const j = await json("shorts?pestana=trending&pagina=" + page);
    const out = { arr: [], seen: new Set() };
    for (const s of (j.items || [])) sItem(s, out);
    const res = { items: out.arr };
    if (j.mas) res.next = String(page + 1);
    return res;
  }
  if (r === "g:") {
    const data = await catList(page);
    const res = { items: data.items };
    if (data.next) res.next = String(page + 1);
    return res;
  }
  if (r.indexOf("d:") === 0) {
    const slug = unb64u(r.slice(2));
    const url = SITE + slug + "/" + (page > 1 ? "page/" + page + "/" : "");
    const data = await listing(url);
    const res = { items: data.items };
    if (data.next) res.next = String(page + 1);
    return res;
  }
  if (r.indexOf("q:") === 0) {
    const term = unb64u(r.slice(2));
    const base = SITE + "search/" + encodeURIComponent(term) + "/";
    let data = await listing(page > 1 ? base + "page/" + page + "/" : base);
    if (!data.items.length && page === 1) {
      data = await listing(SITE + "?s=" + encodeURIComponent(term));
    }
    const res = { items: parseShorts(data.html).concat(data.items) };
    if (data.next) res.next = String(page + 1);
    return res;
  }
  let url;
  if (r.indexOf("c:") === 0) {
    const key = r.slice(2);
    url = SITE + (CATS[key] || key) + "/" + (page > 1 ? "page/" + page + "/" : "");
  } else if (r === "t:trending") {
    url = SITE + "trending/" + (page > 1 ? "page/" + page + "/" : "");
  } else if (r.indexOf("f:") === 0) {
    url = SITE + "?filter=" + r.slice(2) + (page > 1 ? "&paged=" + page : "");
  } else {
    url = SITE + (page > 1 ? "page/" + page + "/" : "");
  }
  const data = await listing(url);
  const res = { items: data.items };
  if (data.next) res.next = String(page + 1);
  return res;
}

export async function episodes(ref) {
  if (String(ref) === "g:") {
    const data = await catList(1);
    const eps = data.items.map(function (it, i) {
      return { number: i + 1, ref: it.ref, title: it.title };
    });
    if (!eps.length) throw kino.error("not_found", "Sin categorias");
    return { episodes: eps };
  }
  if (String(ref).indexOf("d:") === 0) {
    const slug = unb64u(String(ref).slice(2));
    const data = await listing(SITE + slug + "/");
    const eps = data.items.map(function (it, i) {
      return { number: i + 1, ref: it.ref, title: it.title };
    });
    if (!eps.length) throw kino.error("not_found", "Sin videos");
    return { episodes: eps };
  }
  if (String(ref).indexOf("q:") === 0) {
    const term = unb64u(String(ref).slice(2));
    let data = await listing(SITE + "search/" + encodeURIComponent(term) + "/");
    if (!data.items.length) data = await listing(SITE + "?s=" + encodeURIComponent(term));
    const all = parseShorts(data.html).concat(data.items);
    const eps = all.map(function (it, i) {
      return { number: i + 1, ref: it.ref, title: it.title };
    });
    if (!eps.length) throw kino.error("not_found", "Sin resultados");
    return { episodes: eps };
  }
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
  return { source: "plugin", handle: "v1." + rec.size + "." + b64u(rec.url), size: rec.size, mime: "video/mp4" };
}

export async function read(arg) {
  const handle = String(arg.handle);
  const offset = Number(arg.offset) || 0;
  const length = Number(arg.length) || 0;
  const a = handle.indexOf(".");
  const tag = handle.slice(0, a);
  if (tag === "s1") {
    const buf = await playlist(handle.slice(a + 1));
    return { bytes: b64(buf.subarray(offset, offset + length)) };
  }
  const b = handle.indexOf(".", a + 1);
  const size = Number(handle.slice(a + 1, b));
  const url = unb64u(handle.slice(b + 1));
  if (!(size > 0) || !url) throw kino.error("bad_request", "handle invalido");
  if (offset >= size) return { bytes: "" };
  const end = Math.min(offset + length, size) - 1;
  const r = await req(url, { headers: { Range: "bytes=" + offset + "-" + end } });
  if (r.status !== 206 && r.status !== 200) throw kino.error("network", "HTTP " + r.status);
  let out = r.base64();
  const max = Math.ceil(length / 3) * 4;
  if (out.length > max) out = out.slice(0, max);
  return { bytes: out };
}