const BASE = "https://sololatino.net";
const SITIO = BASE + "/";
const UA = "Mozilla/5.0 (Linux; Android 13; SM-A536B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const HLS = "application/vnd.apple.mpegurl";
const CF = /just a moment|cf-chl|challenge-platform|cf-turnstile/i;
const LOGIN = /<input[^>]+name=["']password["']/i;
const enc = encodeURIComponent;

const PROXIES = [
  (u) => "https://r.jina.ai/" + u,
  (u) => "https://api.allorigins.win/raw?url=" + enc(u),
  (u) => "https://corsproxy.io/?url=" + enc(u),
];

const ARRANQUE = [
  ["p", "perfectos-mentirosos", "Perfectos mentirosos"],
  ["p", "puedes-verlo-todo", "Puedes verlo todo"],
  ["p", "pecados", "Pecados"],
  ["p", "aniquilacion-2026", "Aniquilación"],
  ["p", "la-otra-madre", "Madre siniestra"],
  ["p", "heartland", "Heartland"],
  ["s", "fool-night", "Fool night"],
  ["s", "asi-aprenderas", "Así aprenderás"],
  ["s", "gordon", "Gordon"],
  ["s", "muertos-de-amor", "Muertos de amor"],
  ["s", "el-otro-padre", "My Daughter's Father"],
  ["s", "presidente-curtis", "El Presidente Curtis"],
];

const log = (m) => { try { kino.log(m); } catch (e) {} };
const get = async (k) => { try { return await kino.storage.get(k); } catch (e) { return null; } };
const set = async (k, v) => { try { await kino.storage.set(k, v); } catch (e) {} };
const saneado = (r) => String(r).replace(/[^A-Za-z0-9._~-]/g, "-").slice(0, 128);
const limpiar = (s) => String(s || "").replace(/\s+/g, " ").trim();

async function cuerpo(r) {
  try { if (r && typeof r.text === "function") return await r.text(); } catch (e) {}
  if (r && typeof r.text === "string") return r.text;
  if (r && typeof r.body === "string") return r.body;
  return "";
}

function absoluta(href, base) {
  const h = String(href || "").trim();
  if (!h) return "";
  if (/^https?:\/\//i.test(h)) return h;
  if (h.indexOf("//") === 0) return "https:" + h;
  if (/^(data|javascript|mailto|blob):/i.test(h)) return "";
  if (h.charAt(0) === "/") return (base || BASE) + h;
  return (base || BASE) + "/" + h;
}

function origen(u) {
  const m = /^(https?:\/\/[^\/?#]+)/i.exec(String(u || ""));
  return m ? m[1] : "";
}

function atributo(tag, n) {
  const m = new RegExp("\\b" + n + "\\s*=\\s*[\"']([^\"']*)[\"']", "i").exec(tag);
  return m ? m[1] : "";
}

function metaDe(html, prop) {
  const a = new RegExp("<meta[^>]+(?:property|name)=[\"']" + prop + "[\"'][^>]*content=[\"']([^\"']*)", "i").exec(html);
  if (a) return a[1];
  const b = new RegExp("<meta[^>]+content=[\"']([^\"']*)[\"'][^>]*(?:property|name)=[\"']" + prop + "[\"']", "i").exec(html);
  return b ? b[1] : "";
}

// Enlaces en HTML y en markdown: los lectores devuelven markdown.
function enlaces(texto) {
  const t = String(texto || "");
  const out = [];
  const reA = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = reA.exec(t))) out.push({ href: m[1], texto: m[2] });
  const reM = /\[([^\]]{0,200})\]\(\s*(https?:\/\/[^)\s]+|\/[^)\s]+)\s*\)/g;
  while ((m = reM.exec(t))) out.push({ href: m[2], texto: m[1] });
  return out;
}

// ---------- sesión ----------

function galletasDe(pg) {
  const c = (pg && pg.cookies) || null;
  if (!c) return "";
  return Object.keys(c).map((k) => k + "=" + c[k]).join("; ");
}

async function galletasSitio() {
  return (await get("galletas")) || "";
}

async function uaActual() {
  return (await get("ua")) || UA;
}

function bloqueado(html) {
  if (!html) return true;
  if (CF.test(html.slice(0, 4000))) return true;
  if (!LOGIN.test(html)) return false;
  return !/\/pelicula\/|\/serie\//.test(html);
}

async function cabecerasSitio(cookie) {
  const h = {
    "User-Agent": await uaActual(),
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "es-419,es;q=0.9",
    Referer: SITIO,
  };
  if (cookie) h.Cookie = cookie;
  return h;
}

// ---------- red ----------

async function traerDirecto(url, cookie) {
  try {
    const r = await kino.fetch(url, { headers: await cabecerasSitio(cookie) });
    return { status: r.status, html: await cuerpo(r), via: "directo" };
  } catch (e) {
    log("fetch fallo " + ((e && e.code) || e));
    return { status: 0, html: "", via: "directo" };
  }
}

async function traerProxy(url) {
  for (let i = 0; i < PROXIES.length; i++) {
    const pu = PROXIES[i](url);
    const host = origen(pu).replace(/^https?:\/\//, "");
    try {
      const r = await kino.fetch(pu, {
        headers: {
          "User-Agent": await uaActual(),
          Accept: "text/html,text/plain,text/markdown,*/*",
          "X-Return-Format": "markdown",
        },
      });
      const h = await cuerpo(r);
      if (r.status === 200 && h && h.length > 800 && !bloqueado(h)) {
        log("proxy ok " + host + " len=" + h.length);
        return { status: 200, html: h, via: host };
      }
      log("proxy " + host + "=" + r.status + " len=" + h.length);
    } catch (e) {
      log("proxy fallo " + host + " " + ((e && e.code) || e));
    }
  }
  return { status: 0, html: "", via: "" };
}

async function traer(url, cookie) {
  const d = await traerDirecto(url, cookie);
  if (d.status === 200 && !bloqueado(d.html) && d.html.length > 800) return d;
  return traerProxy(url);
}

async function pagina(ruta) {
  const url = /^https?:\/\//i.test(ruta) ? ruta : BASE + ruta;
  const x = await traer(url, await galletasSitio());
  if (x.status === 404) throw kino.error("not_found", "404 " + ruta);
  if (x.status === 200 && x.html) return x.html;
  throw kino.error("unavailable", "sin respuesta " + x.status, {
    userMessage: "SoloLatino no responde ahora mismo; vuelve a intentarlo en un momento.",
  });
}

// ---------- catálogo ----------

function imagenDe(frag) {
  const re = /<img\b[^>]*>/gi;
  let m;
  while ((m = re.exec(frag))) {
    const t = m[0];
    const src = atributo(t, "data-src") || atributo(t, "data-lazy-src") || atributo(t, "src");
    if (src && !/^data:/i.test(src)) return { src, alt: atributo(t, "alt") };
  }
  const md = /!\[([^\]]*)\]\(\s*(https?:[^)\s]+)\s*\)/.exec(frag);
  return md ? { src: md[2], alt: md[1] } : null;
}

const poster = (s) => {
  const u = absoluta(s);
  return u ? u.replace(/\/t\/p\/[^\/]+\//, "/t/p/w500/") : undefined;
};

function tarjetas(html) {
  const vistos = new Set();
  const out = [];

  for (const e of enlaces(html)) {
    const m = /(?:https?:\/\/[^\/]+)?\/(pelicula|serie)\/([^\/?#]+)\/?$/.exec(e.href);
    if (!m) continue;
    const tipo = m[1], slug = m[2];
    const id = tipo + ":" + slug;
    if (vistos.has(id)) continue;
    vistos.add(id);

    const i = html.indexOf(e.href);
    const cerca = i >= 0 ? html.slice(Math.max(0, i - 900), i + 300) : "";
    const img = cerca ? imagenDe(cerca) : null;

    let titulo = limpiar(String(e.texto || "").replace(/<[^>]+>/g, "")) || limpiar(img && img.alt);
    if (!titulo || titulo.length > 120) titulo = slug.replace(/-/g, " ");

    const serie = tipo === "serie";
    const ref = (serie ? "s|" : "p|") + slug;
    out.push({
      id: saneado(ref),
      ref,
      title: titulo,
      kind: serie ? "series" : "movie",
      poster: poster(img && img.src),
    });
  }
  return out;
}

function filaArranque() {
  return {
    id: "arranque",
    title: "Arranque",
    genre: "peliculas",
    items: ARRANQUE.map(([t, slug, titulo]) => ({
      id: saneado(t + "|" + slug),
      ref: t + "|" + slug,
      title: titulo,
      kind: t === "s" ? "series" : "movie",
    })),
  };
}

export async function home() {
  const ck = await galletasSitio();
  const filas = [];
  const fuentes = [
    ["/", "Recién agregado", null],
    ["/peliculas", "Películas", "peliculas"],
    ["/series", "Series", "series"],
  ];

  for (let i = 0; i < fuentes.length; i++) {
    const f = fuentes[i];
    try {
      const x = await traer(BASE + f[0], ck);
      const its = x.status === 200 ? tarjetas(x.html).slice(0, 40) : [];
      log("fila " + f[1] + " n=" + its.length + " via=" + x.via);
      if (!its.length) continue;
      const genre = f[2] || (its[0].kind === "series" ? "series" : "peliculas");
      filas.push({ id: "r" + i, title: f[1], genre, items: its });
    } catch (e) {
      log("fila fallo " + f[1] + " " + ((e && e.code) || e));
    }
  }

  if (!filas.length) filas.push(filaArranque());
  return filas;
}

export async function search(query) {
  const q = String((query && query.q) || (typeof query === "string" ? query : "") || "").trim();
  if (!q) return [];
  try {
    const x = await traer(BASE + "/buscar?q=" + enc(q), await galletasSitio());
    const its = x.status === 200 ? tarjetas(x.html).slice(0, 100) : [];
    log("buscar q=" + q + " n=" + its.length + " via=" + x.via);
    if (its.length) return its;
  } catch (e) {
    log("buscar fallo " + ((e && e.code) || e));
  }
  const ql = q.toLowerCase();
  return ARRANQUE.filter(([, , t]) => t.toLowerCase().indexOf(ql) >= 0).map(([t, slug, titulo]) => ({
    id: saneado(t + "|" + slug),
    ref: t + "|" + slug,
    title: titulo,
    kind: t === "s" ? "series" : "movie",
  }));
}

// ---------- series ----------

function trocear(ref) {
  const p = String(ref).split("|");
  return { tipo: p[0], slug: p[1], temp: p[2], ep: p[3] };
}

function episodiosDe(html, slug, t) {
  const nums = new Set();
  const re = new RegExp("/serie/" + slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "/temporada-" + t + "/episodio-(\\d+)", "g");
  let m;
  while ((m = re.exec(html))) nums.add(parseInt(m[1], 10));
  return [...nums].sort((a, b) => a - b);
}

export async function episodes(ref) {
  const p = trocear(ref);
  if (!p.slug) throw kino.error("not_found", "ref sin slug");
  const html = await pagina("/serie/" + p.slug);

  const temps = new Set();
  const re = /\/temporada-(\d+)/g;
  let m;
  while ((m = re.exec(html))) temps.add(parseInt(m[1], 10));
  if (!temps.size) temps.add(1);
  const lista = [...temps].sort((a, b) => a - b);
  let t = Number(p.temp) || lista[0];
  if (lista.indexOf(t) < 0) t = lista[0];

  let nums = episodiosDe(html, p.slug, t);
  if (!nums.length) nums = episodiosDe(await pagina("/serie/" + p.slug + "/temporada-" + t), p.slug, t);
  log("eps t=" + t + " n=" + nums.length + " temps=" + lista.join(","));

  const titulo = limpiar((/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html) || [])[1] || "").replace(/<[^>]+>/g, "") ||
    limpiar(metaDe(html, "og:title")).replace(/\s*-\s*SoloLatino.*$/i, "") ||
    limpiar((/^#\s+(.+)$/m.exec(html) || [])[1]);
  return {
    series: {
      title: titulo || p.slug.replace(/-/g, " "),
      overview: limpiar(metaDe(html, "og:description")) || undefined,
      poster: poster(metaDe(html, "og:image")),
    },
    episodes: nums.map((n) => ({
      id: saneado("e|" + p.slug + "|" + t + "|" + n),
      ref: "e|" + p.slug + "|" + t + "|" + n,
      season: t,
      number: n,
      title: "Episodio " + n,
    })),
    seasons: lista.map((n) => ({
      id: "s" + n,
      ref: "s|" + p.slug + "|" + n,
      title: "Temporada " + n,
      number: n,
      current: n === t,
    })),
  };
}

// ---------- servidores ----------

const FUERA = /youtube\.com|youtu\.be|googletagmanager|google-analytics|doubleclick|facebook\.com|twitter\.com|instagram\.com|disqus|histats|gstatic|googleapis|cloudflare|r\.jina\.ai|allorigins|corsproxy|image\.tmdb\.org/i;

function servidores(texto) {
  const out = [];
  const vistos = new Set();

  const agrega = (url, nombre) => {
    const u = absoluta(url);
    if (!u || !/^https?:/i.test(u) || FUERA.test(u) || vistos.has(u)) return;
    if (origen(u) === BASE) return;
    if (/\/(genero|pelicula|serie|buscar|peliculas|series)\b/.test(u)) return;
    if (/\.(css|js|png|jpe?g|webp|svg|gif|ico)(\?|$)/i.test(u)) return;
    vistos.add(u);
    out.push({ url: u, nombre: limpiar(nombre) || origen(u).replace(/^https?:\/\/(www\.)?/, "") });
  };

  for (const e of enlaces(texto)) agrega(e.href, e.texto);

  const directos = texto.match(/https?:\/\/[^\s"'<>)\]|]+\.(?:m3u8|mp4)[^\s"'<>)\]|]*/gi) || [];
  for (const u of directos) agrega(u, "");

  const embeds = texto.match(/https?:\/\/[^\s"'<>)\]|]+(?:embed|player|reproductor|video)[^\s"'<>)\]|]*/gi) || [];
  for (const u of embeds) agrega(u, "");

  return out;
}

async function listaDeServidores(url) {
  let lista = servidores(await pagina(url));
  if (!lista.length) {
    try { lista = servidores(await pagina(url.replace(/\/$/, "") + "/servidores")); } catch (e) {}
  }
  return lista;
}

const HDR_FUERA = /^(host|content-length|connection|accept-encoding|range|content-type|access-control-|sec-|upgrade-insecure|origin-agent|x-requested)/i;
const HORAS = 12 * 3600 * 1000;

async function fallos() {
  try {
    const o = JSON.parse((await get("hostsmal")) || "{}");
    const out = {};
    Object.keys(o).forEach((h) => {
      const v = (o[h] || []).filter((t) => Date.now() - t < HORAS);
      if (v.length) out[h] = v;
    });
    return out;
  } catch (e) { return {}; }
}

async function anotarFallo(host) {
  const o = await fallos();
  o[host] = (o[host] || []).concat(Date.now()).slice(-5);
  await set("hostsmal", JSON.stringify(o));
}

function juntar(base, rel) {
  if (/^https?:/i.test(rel)) return rel;
  const o = origen(base);
  if (rel.charAt(0) === "/") return o + rel;
  const q = String(base).split("?")[0];
  return q.slice(0, q.lastIndexOf("/") + 1) + rel;
}

function consulta(u) {
  const t = String(u);
  const i = t.indexOf("?");
  return i < 0 ? "" : t.slice(i);
}

function cabecerasDe(media, embed) {
  const out = {};
  const src = (media && media.headers) || {};
  for (const k in src) if (!HDR_FUERA.test(k)) out[k] = src[k];
  const bajo = Object.keys(out).map((k) => k.toLowerCase());
  if (bajo.indexOf("referer") < 0) out["Referer"] = embed;
  if (bajo.indexOf("origin") < 0) out["Origin"] = origen(embed);
  if (bajo.indexOf("accept") < 0) out["Accept"] = "*/*";
  if (bajo.indexOf("user-agent") < 0) out["User-Agent"] = UA;
  return out;
}

async function mirar(url, headers) {
  const completo = /\.m3u8|master\.txt/i.test(url);
  try {
    const h = completo ? headers : Object.assign({}, headers, { Range: "bytes=0-2047" });
    const r = await kino.fetch(url, { headers: h });
    const st = (r && r.status) || 0;
    const txt = completo && st >= 200 && st < 400 ? await cuerpo(r) : "";
    log("prueba " + origen(url).replace(/^https?:\/\//, "") + "=" + st);
    return { ok: st >= 200 && st < 400, txt };
  } catch (e) {
    log("prueba fallo " + ((e && e.code) || e));
    return { ok: true, txt: "" };
  }
}

function mejorVariante(txt, base) {
  const lineas = txt.split("\n");
  const q = consulta(base);
  let mejor = null, mejorBw = -1;
  for (let i = 0; i < lineas.length; i++) {
    if (lineas[i].indexOf("#EXT-X-STREAM-INF") !== 0) continue;
    const m = /BANDWIDTH=(\d+)/.exec(lineas[i]);
    const bw = m ? parseInt(m[1], 10) : 0;
    let j = i + 1;
    while (j < lineas.length && (!lineas[j].trim() || lineas[j].charAt(0) === "#")) j++;
    if (j >= lineas.length || bw <= mejorBw) continue;
    let hija = juntar(base, lineas[j].trim());
    if (q && hija.indexOf("?") < 0) hija += q;
    mejor = hija;
    mejorBw = bw;
  }
  return mejor;
}

async function capturar(u) {
  const ck = await galletasSitio();
  const cabeceras = { Referer: SITIO, "User-Agent": await uaActual() };
  if (ck) cabeceras.Cookie = ck;
  const opciones = {
    timeoutMs: 14000,
    headers: cabeceras,
    match: "\\.m3u8|master\\.txt|videoplayback|/hls/",
    returnCookiesOnTimeout: true,
  };
  if (kino.browser.captureAll === true) {
    opciones.captureAll = true;
    opciones.alsoMatch = ["\\.m3u8", "\\.key", "/subs/"];
  }
  const pg = await kino.browser.capture(u, opciones);
  const media = (pg.media && pg.media[0]) ||
    (pg.requests && pg.requests.filter((r) => /\.m3u8|master\.txt|videoplayback|\/hls\//i.test(r.url))[0]) ||
    (pg.requests && pg.requests[0]);
  return { pg, media };
}

function armar(url, headers, srv, pg) {
  const stream = { url, headers, label: srv };
  if (/\.m3u8(\?|$)/i.test(url)) stream.mime = HLS;
  const subs = ((pg && pg.subtitles) || []).slice(0, 6).map((s) => ({
    lang: s.lang || "es",
    url: s.url,
    format: /\.vtt(\?|$)/i.test(s.url) ? "vtt" : "srt",
  }));
  if (subs.length) stream.subtitles = subs;
  return stream;
}

export async function resolve(ref) {
  const p = trocear(ref);
  if (!p.slug) throw kino.error("not_found", "ref sin slug");
  const url = p.tipo === "e"
    ? "/serie/" + p.slug + "/temporada-" + p.temp + "/episodio-" + p.ep
    : p.tipo === "s"
      ? "/serie/" + p.slug
      : "/pelicula/" + p.slug;
  log("resolve " + url);

  const ck = await galletasSitio();
  const lista = await listaDeServidores(url);
  log("srv=" + lista.length + " " + lista.map((s) => s.nombre).join(","));
  if (!lista.length) throw kino.error("unavailable", "sin servidores", {
    userMessage: "Este título no tiene servidores disponibles ahora mismo.",
  });

  for (let i = 0; i < lista.length; i++) {
    if (/\.(m3u8|mp4)(\?|$)/i.test(lista[i].url)) {
      log("directo " + lista[i].nombre);
      const h = { "User-Agent": await uaActual(), Referer: SITIO };
      if (ck) h.Cookie = ck;
      return armar(lista[i].url, h, lista[i].nombre, null);
    }
  }

  const malos = await fallos();
  const hostDe = (x