// SoloLatino para Kino (QuickJS: un archivo, sin import, sin fetch/crypto globales).
const BASE = "https://sololatino.net";
const EMBED = "https://embed69.org";
const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const HLS = "application/vnd.apple.mpegurl";
const MP4 = "video/mp4";

const HEAD = { "User-Agent": UA, Referer: BASE + "/", "Accept-Language": "es-MX,es;q=0.9" };
const FICHAS = new Map();

function abs(u) {
  const s = String(u || "");
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  return BASE + (s.charAt(0) === "/" ? "" : "/") + s;
}
function ruta(u) {
  return abs(u).replace(BASE, "") || "/";
}
function idDe(u) {
  const s = ruta(u).replace(/[^A-Za-z0-9._~-]+/g, "_").replace(/^_+|_+$/g, "");
  return (s || "x").slice(0, 120);
}
function esSerie(x) {
  return /serie|anime|tv/i.test(String(x.type || "") + " " + String(x.url || ""));
}

async function get(url, extra) {
  const r = await kino.fetch(url, { headers: Object.assign({}, HEAD, extra || {}), timeoutMs: 15000 });
  if (r.status === 429) throw kino.error("rate_limited", "SoloLatino está recibiendo muchas peticiones");
  if (!r.ok) throw kino.error("unavailable", "SoloLatino respondió " + r.status);
  return r;
}

function mapear(data) {
  const arr = Array.isArray(data) ? data
    : (data && (data.results || data.data || data.items || data.suggestions)) || [];
  const out = [];
  (Array.isArray(arr) ? arr : []).forEach((x) => {
    if (!x || !(x.url || x.link || x.permalink) || x.type === "person") return;
    const u = x.url || x.link || x.permalink;
    out.push({
      id: idDe(u),
      ref: ruta(u),
      title: String(x.title || x.name || "Sin título"),
      kind: esSerie({ type: x.type, url: u }) ? "series" : "movie",
      year: x.year ? Number(String(x.year).slice(0, 4)) || undefined : undefined,
      poster: (x.poster || x.image || x.thumb) ? abs(x.poster || x.image || x.thumb) : undefined
    });
  });
  return out;
}

async function diagnostico() {
  try {
    const r = await kino.fetch(BASE + "/", { headers: HEAD, timeoutMs: 15000 });
    const html = await r.text();
    kino.log("diag inicio status=" + r.status + " bytes=" + html.length);
    const forms = (html.match(/<form[^>]*>/gi) || []).slice(0, 4).join(" | ");
    kino.log("diag forms: " + forms.slice(0, 400));
    const apis = Array.from(new Set(html.match(/["'`][^"'`\s]*\/(?:api|wp-json|ajax|search|buscar)[^"'`\s]*["'`]/gi) || [])).slice(0, 12);
    kino.log("diag rutas: " + apis.join(" ").slice(0, 600));
    const hrefs = Array.from(new Set((html.match(/href="\/[a-z0-9-]+\/[^"]{3,60}"/gi) || []))).slice(0, 12);
    kino.log("diag enlaces: " + hrefs.join(" ").slice(0, 600));
  } catch (e) { kino.log("diag falló: " + String((e && e.message) || e)); }
}

async function sugerir(q) {
  const enc = encodeURIComponent(q);
  const rutas = [
    "/api/search/suggest?q=" + enc,
    "/api/search?q=" + enc,
    "/api/search/suggest?query=" + enc,
    "/api/suggest?q=" + enc
  ];
  const estados = [];
  for (let i = 0; i < rutas.length; i += 1) {
    try {
      const r = await kino.fetch(BASE + rutas[i], {
        headers: Object.assign({}, HEAD, { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" }),
        timeoutMs: 15000
      });
      estados.push(rutas[i].split("?")[0] + "=" + r.status);
      if (r.status === 429) throw kino.error("rate_limited", "SoloLatino está recibiendo muchas peticiones");
      if (!r.ok) continue;
      let data = null;
      try { data = await r.json(); } catch (e) { continue; }
      const out = mapear(data);
      kino.log("buscar " + rutas[i].split("?")[0] + " items=" + out.length);
      if (out.length || i === rutas.length - 1) return out;
    } catch (e) {
      if (e && e.code === "rate_limited") throw e;
      estados.push(rutas[i].split("?")[0] + "=err");
    }
  }
  kino.log("buscar sin respuesta: " + estados.join(" "));
  await diagnostico();
  throw kino.error("unavailable", "SoloLatino cambió su búsqueda");
}

export async function search(arg) {
  const q = String((arg && (arg.q || arg.query)) || (typeof arg === "string" ? arg : "")).trim();
  if (!q) return [];
  return sugerir(q);
}

export async function home() {
  const letras = ["a", "e", "o", "l", "s", "m"];
  const listas = await Promise.all(letras.map((q) => sugerir(q).catch(() => [])));
  const vistos = new Set();
  const pelis = [];
  const series = [];
  listas.forEach((l) => l.forEach((it) => {
    if (vistos.has(it.id)) return;
    vistos.add(it.id);
    (it.kind === "series" ? series : pelis).push(it);
  }));
  const rows = [];
  if (pelis.length) rows.push({ id: "peliculas", title: "Películas", items: pelis.slice(0, 40) });
  if (series.length) rows.push({ id: "series", title: "Series y animes", items: series.slice(0, 40) });
  return rows;
}

async function leer(ref) {
  const key = ruta(ref);
  if (FICHAS.has(key)) return FICHAS.get(key);
  const r = await get(abs(ref));
  const html = await r.text();
  const uno = (re) => (html.match(re) || [])[1] || "";
  const meta = {
    imdb: uno(/imdb\.com\/title\/(tt\d+)/),
    html: html
  };
  if (FICHAS.size > 40) FICHAS.delete(FICHAS.keys().next().value);
  FICHAS.set(key, meta);
  return meta;
}

export async function episodes(ref) {
  const r = await get(abs(ref));
  const html = await r.text();
  const out = [];
  const vistos = new Set();
  const re = /href="([^"]*\/temporada\/(\d+)\/capitulo\/(\d+)[^"]*)"/g;
  let m;
  while ((m = re.exec(html))) {
    const p = ruta(m[1]);
    if (vistos.has(p)) continue;
    vistos.add(p);
    out.push({ season: Number(m[2]), number: Number(m[3]), ref: p, title: "Temporada " + m[2] + " · Episodio " + m[3] });
  }
  if (!out.length) out.push({ season: 1, number: 1, ref: ruta(ref), title: "Ver" });
  return { episodes: out };
}

function b64ahex(b) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let bits = "";
  let hex = "";
  const t = String(b).replace(/=+$/, "");
  for (let i = 0; i < t.length; i += 1) {
    bits += ("000000" + A.indexOf(t.charAt(i)).toString(2)).slice(-6);
    while (bits.length >= 8) {
      hex += ("0" + parseInt(bits.slice(0, 8), 2).toString(16)).slice(-2);
      bits = bits.slice(8);
    }
  }
  return hex;
}

// Los servidores vienen cifrados en la página del embed (AES-256-CBC, clave = sha256(challenge+salt)).
async function servidores(pagina) {
  const r = await kino.fetch(pagina, { headers: { "User-Agent": UA, Accept: "text/html,*/*" }, timeoutMs: 15000 });
  if (!r.ok) return [];
  const html = await r.text();
  const ch = (html.match(/LINK_CHALLENGE\s*=\s*['"]([^'"]+)/) || [])[1];
  const sa = (html.match(/LINK_SALT\s*=\s*['"]([^'"]+)/) || [])[1];
  if (!ch || !sa) return [];
  const blobs = (html.match(/['"]([A-Za-z0-9+/=]{120,})['"]/g) || [])
    .map((s) => s.slice(1, -1))
    .sort((a, b) => b.length - a.length);
  if (!blobs.length) return [];
  try {
    const clave = kino.crypto.hash("sha256", ch + sa, { outputEncoding: "hex" });
    const hex = typeof kino.crypto.convert === "function" ? kino.crypto.convert(blobs[0], "base64", "hex") : b64ahex(blobs[0]);
    const plano = kino.crypto.decrypt("aes-256-cbc", {
      key: clave, keyEncoding: "hex",
      iv: hex.slice(0, 32), ivEncoding: "hex",
      data: hex.slice(32), inputEncoding: "hex",
      outputEncoding: "utf8"
    });
    const data = JSON.parse(plano);
    const lista = Array.isArray(data) ? data : (data.servers || data.s || []);
    return lista
      .map((o) => ({ name: String(o.s || o.name || ""), url: String(o.u || o.url || "") }))
      .filter((o) => /\.(m3u8|mp4)(\?|$)/i.test(o.url));
  } catch (e) {
    kino.log("no se pudo descifrar la lista de servidores: " + String((e && e.message) || e));
    return [];
  }
}

function calidad(u, name) {
  const m = u.match(/(\d{3,4})p/) || name.match(/(\d{3,4})p/);
  return m ? Number(m[1]) : 0;
}

export async function resolve(ref) {
  const meta = await leer(ref);
  if (!meta.imdb) throw kino.error("not_found", "No se encontró el título en SoloLatino");
  const se = String(ref).match(/temporada\/(\d+)\/capitulo\/(\d+)/);
  const destino = se ? EMBED + "/f/" + meta.imdb + "-" + se[1] + "x" + se[2] : EMBED + "/f/" + meta.imdb;
  const lista = await servidores(destino);
  if (!lista.length) throw kino.error("not_found", "SoloLatino no entregó enlaces para este título");
  lista.sort((a, b) => calidad(b.url, b.name) - calidad(a.url, a.name));
  const headers = { "User-Agent": UA, Referer: EMBED + "/", Origin: EMBED };
  const mimeDe = (u) => (/\.mp4(\?|$)/i.test(u) ? MP4 : HLS);
  const q = (o) => (calidad(o.url, o.name) ? calidad(o.url, o.name) + "p" : "auto");
  const main = lista[0];
  return {
    url: main.url,
    mime: mimeDe(main.url),
    headers: headers,
    label: q(main) + " · SoloLatino",
    alternatives: lista.slice(1, 6).map((o) => ({ url: o.url, mime: mimeDe(o.url), label: q(o) + (o.name ? " " + o.name : "") }))
  };
}
