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

function limpiar(t) {
  return String(t || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}
const SECC = /^\/(pelicula|peliculas|serie|series|anime|animes|movie|movies|tv|ver|film|films)\//i;

// Lee las tarjetas de una página del sitio: enlaces a fichas con su título y carátula.
function tarjetas(html) {
  const out = [];
  const vistos = new Set();
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const p = ruta(m[1].split("#")[0].split("?")[0]);
    if (!SECC.test(p) || /\/temporada[-/]/.test(p) || p.split("/").filter(Boolean).length < 2) continue;
    if (vistos.has(p)) continue;
    const tag = m[0];
    const inner = m[2];
    const img = (inner.match(/<img\b[^>]*>/i) || [""])[0];
    const poster = (img.match(/(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i) || [])[1];
    const alt = (img.match(/alt=["']([^"']*)["']/i) || [])[1];
    const attrTitle = (tag.match(/\stitle=["']([^"']+)["']/i) || [])[1];
    let title = limpiar(attrTitle || alt || inner);
    if (!title || title.length > 140) continue;
    vistos.add(p);
    const y = title.match(/\((\d{4})\)\s*$/);
    out.push({
      id: idDe(p),
      ref: p,
      title: y ? title.replace(/\s*\(\d{4}\)\s*$/, "") : title,
      kind: /^\/(serie|series|anime|animes|tv)\//i.test(p) ? "series" : "movie",
      year: y ? Number(y[1]) : undefined,
      poster: poster && !/^data:/.test(poster) ? abs(poster) : undefined
    });
  }
  return out;
}

function hist(html) {
  const c = {};
  (html.match(/href=["'](?:https?:\/\/sololatino\.net)?\/([a-z0-9-]+)\/[^"'#?]{2,}/gi) || []).forEach((h) => {
    const k = (h.match(/\/([a-z0-9-]+)\//i) || [])[1];
    if (k) c[k] = (c[k] || 0) + 1;
  });
  return Object.keys(c).sort((x, y) => c[y] - c[x]).slice(0, 12).map((k) => k + "=" + c[k]).join(" ");
}

async function pagina(path) {
  const r = await get(BASE + path);
  const html = await r.text();
  const t = tarjetas(html);
  kino.log("pagina " + path + " bytes=" + html.length + " tarjetas=" + t.length + " secciones: " + hist(html));
  if (!t.length) {
    const ej = (html.match(/<a\b[^>]*href=["'][^"']*\/[a-z-]+\/[^"']+["'][^>]*>/gi) || []).slice(0, 6).join(" ");
    kino.log("pagina sin tarjetas, ejemplo de enlaces: " + ej.slice(0, 500));
  }
  return t;
}

async function sugerir(q) {
  return pagina("/buscar?q=" + encodeURIComponent(q));
}

export async function search(arg) {
  const q = String((arg && (arg.q || arg.query)) || (typeof arg === "string" ? arg : "")).trim();
  if (!q) return [];
  return sugerir(q);
}

export async function home() {
  const fuentes = [
    ["recientes", "Recientes", "/buscar?sort=a%C3%B1o-desc"],
    ["valoradas", "Mejor valoradas", "/buscar?sort=rating"]
  ];
  const res = await Promise.all(fuentes.map((f) => pagina(f[2]).catch((e) => {
    kino.log("inicio " + f[0] + " falló: " + String((e && (e.message || e.code)) || e));
    return [];
  })));
  const rows = [];
  fuentes.forEach((f, i) => { if (res[i].length) rows.push({ id: f[0], title: f[1], items: res[i].slice(0, 40) }); });
  if (!rows.length) throw kino.error("unavailable", "No se pudo leer el inicio de SoloLatino");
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
  const re = /href=["']([^"']*\/temporada[-/](\d+)\/(?:episodio|capitulo)[-/](\d+)[^"']*)["']/gi;
  let m;
  while ((m = re.exec(html))) {
    const p = ruta(m[1].split("#")[0].split("?")[0]);
    if (vistos.has(p)) continue;
    vistos.add(p);
    out.push({ season: Number(m[2]), number: Number(m[3]), ref: p, title: "Temporada " + m[2] + " · Episodio " + m[3] });
  }
  out.sort((a, b) => a.season - b.season || a.number - b.number);
  kino.log("episodios " + ruta(ref) + " encontrados=" + out.length);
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
  if (!meta.imdb) {
    kino.log("ficha sin imdb: " + ruta(ref) + " bytes=" + meta.html.length + " imdbMention=" + /imdb/i.test(meta.html) + " embed=" + (meta.html.match(/embed[a-z0-9.-]*\.[a-z]+\/[^"'\s]{0,60}/i) || ["-"])[0]);
    throw kino.error("not_found", "No se encontró el título en SoloLatino");
  }
  const se = String(ref).match(/temporada[-/](\d+)\/(?:episodio|capitulo)[-/](\d+)/i);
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
