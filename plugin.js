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

async function get(url, extra, intento) {
  const r = await kino.fetch(url, { headers: Object.assign({}, HEAD, extra || {}), timeoutMs: 15000 });
  if (r.status === 403 && !intento) { await kino.sleep(1200); return get(url, extra, 1); }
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
    const tag = (m[0].match(/^<a\b[^>]*>/i) || [m[0]])[0];
    const inner = m[2];
    const img = (inner.match(/<img\b[^>]*>/i) || [""])[0];
    const poster = (img.match(/(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i) || [])[1];
    const alt = (img.match(/alt=["']([^"']*)["']/i) || [])[1];
    const attrTitle = (tag.match(/\stitle=["']([^"']+)["']/i) || [])[1];
    const head = (inner.match(/<(?:h[1-6]|strong|b)\b[^>]*>([\s\S]*?)<\/(?:h[1-6]|strong|b)>/i) || [])[1];
    const claseT = (inner.match(/<[^>]*class=["'][^"']*(?:title|titulo|name)[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i) || [])[1];
    let title = "";
    [attrTitle, alt, head, claseT, inner].forEach((c) => {
      if (title) return;
      const t = limpiar(c).replace(/\b(Favorito|Favoritos|Agregar|Añadir|Ver ahora|Ver)\b/gi, " ").replace(/\s+/g, " ").trim();
      if (t.length >= 2 && t.length <= 140) title = t;
    });
    if (!title) {
      const slug = p.split("/").filter(Boolean).pop() || "";
      title = slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    }
    if (!title) continue;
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

async function soloPeliculas() {
  const cand = ["/peliculas", "/buscar?tipo=pelicula", "/buscar?type=movie", "/buscar?tipo=peliculas", "/pelicula"];
  for (let i = 0; i < cand.length; i += 1) {
    try {
      const t = (await pagina(cand[i])).filter((x) => x.kind === "movie");
      kino.log("peliculas " + cand[i] + " -> " + t.length);
      if (t.length >= 5) return t;
    } catch (e) {
      kino.log("peliculas " + cand[i] + " falló: " + String((e && (e.message || e.code)) || e));
    }
  }
  return [];
}

export async function home() {
  const fuentes = [
    ["recientes", "Recientes", "/buscar?sort=a%C3%B1o-desc"],
    ["valoradas", "Mejor valoradas", "/buscar?sort=rating"]
  ];
  const [res, pelis] = await Promise.all([
    Promise.all(fuentes.map((f) => pagina(f[2]).catch((e) => {
      kino.log("inicio " + f[0] + " falló: " + String((e && (e.message || e.code)) || e));
      return [];
    }))),
    soloPeliculas()
  ]);
  const rows = [];
  if (pelis.length) rows.push({ id: "peliculas", title: "Películas", items: pelis.slice(0, 40) });
  fuentes.forEach((f, i) => { if (res[i].length) rows.push({ id: f[0], title: f[1], items: res[i].slice(0, 40) }); });
  if (!rows.length) throw kino.error("unavailable", "No se pudo leer el inicio de SoloLatino");
  // cómo se llaman los filtros del sitio (para las próximas versiones)
  try {
    const r = await get(BASE + "/");
    const h = await r.text();
    const nav = Array.from(new Set((h.match(/href=["'](?:https?:\/\/sololatino\.net)?\/[a-z0-9-]{3,20}\/?["']/gi) || []))).slice(0, 25).join(" ");
    kino.log("menu: " + nav.slice(0, 700));
    const bq = Array.from(new Set((h.match(/buscar\?[^"'\s<>]{3,60}/gi) || []))).slice(0, 20).join(" ");
    kino.log("filtros: " + bq.slice(0, 700));
  } catch (e) { /* solo diagnóstico */ }
  return rows;
}


function plano(t) {
  return String(t || "").replace(/\\u002F/gi, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&");
}
function reproductores(html) {
  const h = plano(html);
  const out = [];
  (h.match(/data-resolved-url=["']([^"']+)["']/gi) || []).forEach((a) => {
    const u = (a.match(/=["']([^"']+)/) || [])[1];
    if (u && /^(https?:)?\/\//i.test(u)) out.push(u.indexOf("//") === 0 ? "https:" + u : u);
  });
  (h.match(/(?:https?:)?\/\/[a-z0-9.-]*pelisserieshoy\.com\/[^"'\s<>\\)]+/gi) || []).forEach((u) => {
    const f = u.indexOf("//") === 0 ? "https:" + u : u;
    if (out.indexOf(f) < 0) out.push(f);
  });
  return out;
}
function mediasEn(texto) {
  const h = plano(texto);
  const out = [];
  (h.match(/https?:\/\/[^"'\s<>\\)]+\.(?:m3u8|mp4)(?:\?[^"'\s<>\\)]*)?/gi) || []).forEach((u) => {
    if (out.indexOf(u) < 0) out.push(u);
  });
  return out;
}


function ctxBotones(html) {
  const out = [];
  const re = /<[a-z]+\b[^>]*data-player-token=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 8) {
    const attrs = m[0].replace(/data-player-token=["'][^"']+["']/i, "").replace(/\s+/g, " ");
    out.push({ token: m[1], attrs: attrs.slice(0, 260) });
  }
  return out;
}

function csrfDe(html) {
  const meta = (html.match(/<meta[^>]*name=["']csrf-token["'][^>]*content=["']([^"']+)/i) || html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*name=["']csrf-token["']/i) || [])[1] || "";
  let xsrf = "";
  try { xsrf = decodeURIComponent(kino.cookies.get(BASE + "/", "XSRF-TOKEN") || ""); } catch (e) { xsrf = ""; }
  return { meta: meta, xsrf: xsrf };
}

// El sitio pide el reproductor con POST /api/player-url { t: data-player-token }.
async function porApi(meta, ref) {
  const botones = ctxBotones(meta.html);
  kino.log("botones " + botones.length + ": " + botones.map((b) => b.attrs).join(" || ").slice(0, 900));
  if (!botones.length) return null;
  const etq = (meta.html.match(/<button[^>]*data-server-btn[^>]*>[\s\S]{0,160}?<\/button>/gi) || []).map((x) => limpiar(x)).join(" | ");
  const grp = (meta.html.match(/<[a-z]+[^>]*data-lang-group[^>]*>/gi) || []).join(" ").replace(/\s+/g, " ");
  kino.log("servidores: " + etq.slice(0, 300) + " grupos: " + grp.slice(0, 300));
  const c = csrfDe(meta.html);
  const pref = botones.slice().sort((a, b) => (/lat|esp|mx|dub/i.test(b.attrs) ? 1 : 0) - (/lat|esp|mx|dub/i.test(a.attrs) ? 1 : 0));
  const headers = {
    "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest", Origin: BASE, Referer: abs(ref)
  };
  if (c.meta) headers["X-CSRF-TOKEN"] = c.meta;
  if (c.xsrf) headers["X-XSRF-TOKEN"] = c.xsrf;
  const medios = [];
  let ultimo = "";
  for (let i = 0; i < pref.length && i < 4; i += 1) {
    let r;
    try {
      r = await kino.fetch(BASE + "/api/player-url", { method: "POST", headers: headers, body: JSON.stringify({ t: pref[i].token }), timeoutMs: 15000 });
    } catch (e) { kino.log("player-url error: " + String((e && e.message) || e)); continue; }
    const txt = await r.text();
    kino.log("player-url #" + i + " status=" + r.status + " csrf=" + (c.meta ? "meta" : "-") + "/" + (c.xsrf ? "xsrf" : "-") + " cuerpo=" + txt.slice(0, 300));
    ultimo = txt.slice(0, 120);
    let j = null;
    try { j = JSON.parse(txt); } catch (e) { j = null; }
    const u = j && (j.url || (j.data && j.data.url));
    if (!u) continue;
    const url = abs(plano(u));
    const directos = mediasEn(url);
    if (directos.length) { medios.push({ url: directos[0], page: BASE + "/" }); continue; }
    try {
      const pr = await kino.fetch(url, { headers: { "User-Agent": UA, Referer: BASE + "/", Accept: "text/html,*/*" }, timeoutMs: 15000 });
      const ph = await pr.text();
      const med = mediasEn(ph);
      kino.log("player-page " + url.slice(0, 110) + " status=" + pr.status + " bytes=" + ph.length + " medios=" + med.length);
      if (med.length) { med.slice(0, 3).forEach((m) => medios.push({ url: m, page: url })); }
      else kino.log("player-page inicio: " + ph.replace(/\s+/g, " ").slice(0, 600) + " | scripts: " + (ph.match(/<script[^>]*src=["'][^"']+/gi) || []).slice(0, 4).join(" ").slice(0, 300));
    } catch (e) { kino.log("player-page error: " + String((e && e.message) || e)); }
    if (medios.length) break;
  }
  return medios.length ? medios : null;
}

async function porReproductor(meta, ref) {
  const url = meta.players.filter((u) => /\.php|\/e\/|\/v\//i.test(u))[0] || meta.players[0];
  if (!url) return null;
  kino.log("reproductor " + url.slice(0, 160));
  const r = await kino.fetch(url, { headers: { "User-Agent": UA, Referer: BASE + "/", Accept: "text/html,*/*" }, timeoutMs: 15000 });
  const h = await r.text();
  const med = mediasEn(h);
  kino.log("reproductor status=" + r.status + " bytes=" + h.length + " medios=" + med.length +
    " scripts=" + (h.match(/<script[^>]*src=["'][^"']+/gi) || []).slice(0, 5).join(" ").slice(0, 300) +
    " eval=" + /eval\(function/.test(h) + " iframes=" + (h.match(/<iframe[^>]*src=["'][^"']+/gi) || []).slice(0, 3).join(" ").slice(0, 300));
  if (!med.length) {
    kino.log("reproductor inicio: " + h.replace(/\s+/g, " ").slice(0, 700));
    return null;
  }
  return { url: url, medios: med, ref: url };
}


let DIAGJS = false;
// El sitio carga su código desde archivos externos: aquí se ve qué hace con data-player-token.
async function diagnosticoJs(html) {
  if (DIAGJS) return;
  DIAGJS = true;
  try {
    const H = plano(html);
    const srcs = Array.from(new Set((H.match(/<script[^>]*\ssrc=["']([^"']+)["']/gi) || [])
      .map((t) => (t.match(/src=["']([^"']+)/i) || [])[1])
      .filter((u) => u && !/cloudflare|google|gtag|analytics|adsbygoogle/i.test(u))));
    kino.log("js archivos: " + srcs.join(" ").slice(0, 700));
    for (let i = 0; i < srcs.length && i < 6; i += 1) {
      const u = abs(srcs[i]);
      if (u.indexOf(BASE) !== 0) continue;
      try {
        const r = await kino.fetch(u, { headers: Object.assign({}, HEAD, { Accept: "*/*" }), timeoutMs: 15000, maxBytes: 1500000 });
        const t = await r.text();
        const hits = [];
        const corta = (re, antes, largo) => {
          const k = t.search(re);
          if (k >= 0) hits.push(t.slice(Math.max(0, k - antes), k + largo).replace(/\s+/g, " "));
        };
        corta(/async function H\(/, 0, 1100);
        corta(/async function s\(d\)/, 0, 1700);
        corta(/\/api\/player-embed/, 300, 700);
        const apis = Array.from(new Set(t.match(/["'`]\/api\/[a-zA-Z0-9_\/.-]{2,60}/g) || [])).slice(0, 25).join(" ");
        kino.log("js " + srcs[i].slice(0, 80) + " status=" + r.status + " bytes=" + t.length + " apis=" + apis.slice(0, 500));
        hits.forEach((h, n) => kino.log("js trozo " + n + ": " + h.slice(0, 1800)));
      } catch (e) {
        kino.log("js " + srcs[i].slice(0, 60) + " falló: " + String((e && (e.message || e.code)) || e));
      }
    }
  } catch (e) { kino.log("diagnóstico js falló: " + String((e && e.message) || e)); }
}

async function leer(ref) {
  const key = ruta(ref);
  if (FICHAS.has(key)) return FICHAS.get(key);
  const r = await get(abs(ref));
  const html = await r.text();
  const uno = (re) => (html.match(re) || [])[1] || "";
  const meta = {
    imdb: uno(/imdb\.com\/title\/(tt\d+)/),
    players: reproductores(html),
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
  kino.log("ficha " + ruta(ref) + " imdb=" + (meta.imdb || "-") + " reproductores=" + meta.players.length + " " + meta.players.slice(0, 2).join(" ").slice(0, 300));
  const headersEmbed = { "User-Agent": UA, Referer: EMBED + "/", Origin: EMBED };
  const mimeDe = (u) => (/\.mp4(\?|$)/i.test(u) ? MP4 : HLS);

  // 0) la API del sitio con el token de la ficha
  try {
    const ms = await porApi(meta, ref);
    if (ms) {
      const main = ms[0];
      return {
        url: main.url, mime: mimeDe(main.url),
        headers: { "User-Agent": UA, Referer: main.page || (BASE + "/") },
        label: "SoloLatino",
        alternatives: ms.slice(1, 5).map((o) => ({ url: o.url, mime: mimeDe(o.url), label: "Alterno" }))
      };
    }
  } catch (e) {
    kino.log("api del sitio falló: " + String((e && (e.message || e.code)) || e));
  }

  // 1) el reproductor actual del sitio
  try {
    const rp = await porReproductor(meta, ref);
    if (rp) {
      const h = { "User-Agent": UA, Referer: rp.url };
      const main = rp.medios[0];
      return {
        url: main, mime: mimeDe(main), headers: h, label: "SoloLatino",
        alternatives: rp.medios.slice(1, 5).map((u) => ({ url: u, mime: mimeDe(u), label: "Alterno" }))
      };
    }
  } catch (e) {
    kino.log("reproductor falló: " + String((e && (e.message || e.code)) || e));
  }

  // 2) el método anterior (IMDb + embed69)
  if (meta.imdb) {
    const se = String(ref).match(/temporada[-/](\d+)\/(?:episodio|capitulo)[-/](\d+)/i);
    const destino = se ? EMBED + "/f/" + meta.imdb + "-" + se[1] + "x" + se[2] : EMBED + "/f/" + meta.imdb;
    const lista = await servidores(destino);
    if (lista.length) {
      lista.sort((a, b) => calidad(b.url, b.name) - calidad(a.url, a.name));
      const q = (o) => (calidad(o.url, o.name) ? calidad(o.url, o.name) + "p" : "auto");
      const main = lista[0];
      return {
        url: main.url, mime: mimeDe(main.url), headers: headersEmbed, label: q(main) + " · SoloLatino",
        alternatives: lista.slice(1, 6).map((o) => ({ url: o.url, mime: mimeDe(o.url), label: q(o) + (o.name ? " " + o.name : "") }))
      };
    }
  }
  await diagnosticoJs(meta.html);
  const H = plano(meta.html);
  const apis = Array.from(new Set(H.match(/["'`]\/(?:api|ajax|player|embed|ver)[a-zA-Z0-9_\/.?=&-]{0,70}["'`]/g) || [])).slice(0, 15).join(" ");
  kino.log("ficha rutas: " + apis.slice(0, 600));
  const uso = [];
  const reT = /.{0,160}(?:playerToken|player-token|data-resolved-url|resolvedUrl|\.dataset)[^"'=]{0,200}/g;
  let mt;
  while ((mt = reT.exec(H)) && uso.length < 4) {
    if (/data-player-token=["']eyJ/.test(mt[0])) continue;
    uso.push(mt[0].replace(/\s+/g, " ").slice(0, 420));
  }
  kino.log("ficha js: " + uso.join(" || ").slice(0, 1500));
  kino.log("ficha resolved: " + ((H.match(/data-resolved-url=["']([^"']*)/) || [])[1] || "(vacío)").slice(0, 160));
  const pistas = (plano(meta.html).match(/(?:data-[a-z-]*(?:player|embed|url|src|video)[a-z-]*|iframe[^>]*src)=["'][^"']{5,120}/gi) || []).slice(0, 8).join(" | ");
  kino.log("ficha sin video: pistas " + pistas.slice(0, 700));
  throw kino.error("not_found", "SoloLatino no entregó enlaces para este título");
}
