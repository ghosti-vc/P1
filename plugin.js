const BASE = "https://sololatino.net";
const SITIO = BASE + "/";
const UA = "Mozilla/5.0 (Linux; Android 13; SM-A536B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const HLS = "application/vnd.apple.mpegurl";
const CF = /just a moment|cf-chl|challenge-platform|cf-turnstile/i;
const LOGIN = /<input[^>]+name=["']password["']/i;
const enc = encodeURIComponent;

// Arranque fijo: sirve para entrar a resolve cuando Cloudflare tapa el catálogo.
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

// ---------- sesión invitada ----------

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

async function guardarPg(pg) {
  const c = galletasDe(pg);
  const h = String((pg && pg.html) || "");
  if (pg && pg.userAgent) await set("ua", pg.userAgent);
  if (c) {
    await set("galletas", c);
    const limpio = /cf_clearance=/.test(c);
    if (limpio) await set("sembrado", Date.now());
    log("galletas=" + c.length + " clearance=" + limpio);
  }
  return { cookie: c, html: h };
}

let sembrando = null;

// En home solo hay page() y no pasa el reto: se le da poco tiempo.
async function sembrar(forzar) {
  const ya = await galletasSitio();
  const ultimo = Number((await get("sembrado")) || 0);
  if (!forzar && ya && Date.now() - ultimo < 6 * 3600 * 1000) return ya;
  if (sembrando) return sembrando;

  sembrando = (async () => {
    try {
      const pg = await kino.browser.page(SITIO, {
        timeoutMs: 9000,
        waitFor: 'a[href^="/pelicula/"]',
        headers: { Referer: SITIO, "User-Agent": await uaActual() },
      });
      const r = await guardarPg(pg);
      if (r.html && !bloqueado(r.html)) {
        await set("home", r.html);
        log("siembra html=" + r.html.length);
      }
      return r.cookie || ya;
    } catch (e) {
      log("sembrar fallo " + ((e && e.code) || e));
      return ya;
    } finally {
      sembrando = null;
    }
  })();

  return sembrando;
}

// capture solo está permitido en resolve y exige URL absoluta.
async function sembrarResolve(ruta) {
  const abs = /^https?:\/\//i.test(ruta) ? ruta : BASE + ruta;
  try {
    const pg = await kino.browser.capture(abs, {
      timeoutMs: 22000,
      headers: { Referer: SITIO, "User-Agent": await uaActual() },
      waitFor: 'iframe[src], a[href^="/pelicula/"], video',
      visible: true,
      returnCookiesOnTimeout: true,
    });
    const r = await guardarPg(pg);
    log("captura html=" + r.html.length);
    return r;
  } catch (e) {
    log("captura siembra fallo " + ((e && e.code) || e));
    return { cookie: "", html: "" };
  }
}

// ---------- red ----------

async function traer(url, cookie) {
  try {
    const r = await kino.fetch(url, { headers: await cabecerasSitio(cookie) });
    return { status: r.status, html: await cuerpo(r) };
  } catch (e) {
    log("fetch fallo " + ((e && e.code) || e));
    return { status: 0, html: "" };
  }
}

async function pagina(ruta) {
  const url = /^https?:\/\//i.test(ruta) ? ruta : BASE + ruta;

  let ck = await galletasSitio();
  let x = await traer(url, ck);
  if (x.status === 404) throw kino.error("not_found", "404 " + ruta);
  if (x.status === 200 && !bloqueado(x.html)) return x.html;

  await set("galletas", "");
  ck = await sembrar(true);
  if (ck) {
    x = await traer(url, ck);
    if (x.status === 200 && !bloqueado(x.html)) {
      log("paso con sesion " + ruta);
      return x.html;
    }
  }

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
  return null;
}

const poster = (s) => {
  const u = absoluta(s);
  return u ? u.replace(/\/t\/p\/[^\/]+\//, "/t/p/w500/") : undefined;
};

function tarjetas(html) {
  const vistos = new Set();
  const out = [];
  let anclas = [];
  try { anclas = kino.html.select(html, 'a[href^="/pelicula/"], a[href^="/serie/"]'); }
  catch (e) { log("select fallo " + ((e && e.message) || e)); return out; }

  for (const a of anclas) {
    const href = String((a.attrs && a.attrs.href) || "");
    const m = /^\/(pelicula|serie)\/([^\/?#]+)\/?$/.exec(href);
    if (!m) continue;
    const tipo = m[1], slug = m[2];
    const id = tipo + ":" + slug;
    if (vistos.has(id)) continue;

    let img = imagenDe(a.html || "");
    if (!img) {
      const i = html.indexOf(href);
      if (i >= 0) img = imagenDe(html.slice(Math.max(0, i - 700), i + 900));
    }
    let titulo = limpiar(a.attrs && a.attrs.title) || limpiar(img && img.alt);
    if (!titulo) {
      const t = limpiar(String(a.text || "").replace(/\d{4}.*$/, ""));
      titulo = t.length > 1 && t.length < 120 ? t : slug.replace(/-/g, " ");
    }
    vistos.add(id);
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
    title: "Toca uno para activar la sesión",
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
  const t0 = Date.now();
  const ck = await sembrar(false);

  let portada = await get("home");
  if (bloqueado(portada)) {
    const x = await traer(SITIO, ck);
    if (x.status === 200 && !bloqueado(x.html)) {
      portada = x.html;
      await set("home", portada);
    }
  }

  const filas = [];
  const fuentes = [
    ["/", "Recién agregado", null],
    ["/peliculas", "Películas", "peliculas"],
    ["/series", "Series", "series"],
  ];

  for (let i = 0; i < fuentes.length; i++) {
    const f = fuentes[i];
    try {
      let its = [];
      if (i === 0) {
        its = tarjetas(portada || "").slice(0, 40);
      } else if (Date.now() - t0 < 12000) {
        const x = await traer(BASE + f[0], ck);
        if (x.status === 200 && !bloqueado(x.html)) its = tarjetas(x.html).slice(0, 40);
      }
      log("fila " + f[1] + " n=" + its.length + " t=" + (Date.now() - t0));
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
    const its = tarjetas(await pagina("/buscar?q=" + enc(q))).slice(0, 100);
    log("buscar q=" + q + " n=" + its.length);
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
    limpiar(metaDe(html, "og:title")).replace(/\s*-\s*SoloLatino.*$/i, "");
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

const FUERA = /youtube\.com|youtu\.be|googletagmanager|google-analytics|doubleclick|facebook\.com|twitter\.com|disqus|histats|gstatic/i;

function servidores(html) {
  const out = [];
  const vistos = new Set();
  const agrega = (url, nombre) => {
    const u = absoluta(url);
    if (!u || !/^https?:/i.test(u) || FUERA.test(u) || vistos.has(u)) return;
    vistos.add(u);
    out.push({ url: u, nombre: limpiar(nombre) || origen(u).replace(/^https?:\/\/(www\.)?/, "") });
  };
  try {
    kino.html.select(html, "iframe[src], iframe[data-src]").forEach((f) =>
      agrega(f.attrs["data-src"] || f.attrs.src, f.attrs.title));
    kino.html.select(html, "[data-url], [data-video], li[data-src], button[data-src]").forEach((n) =>
      agrega(n.attrs["data-url"] || n.attrs["data-video"] || n.attrs["data-src"], n.text));
  } catch (e) {
    log("select servidores fallo " + ((e && e.message) || e));
  }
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

  let ck = await galletasSitio();
  let lista = [];

  if (!ck) {
    const s = await sembrarResolve(url);
    if (s.cookie) ck = s.cookie;
    if (s.html && !bloqueado(s.html)) lista = servidores(s.html);
  }

  if (!lista.length) lista = await listaDeServidores(url);
  log("srv=" + lista.length);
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
  const hostDe = (x) => origen(x.url).replace(/^https?:\/\//, "");
  const orden = lista.map((x, i) => i)
    .sort((a, b) => (malos[hostDe(lista[a])] || []).length - (malos[hostDe(lista[b])] || []).length || a - b)
    .slice(0, 6);
  log("orden " + orden.map((i) => hostDe(lista[i])).join(" > "));

  const t0 = Date.now();
  let ultimo = null, respaldo = null;
  for (const i of orden) {
    if (Date.now() - t0 > 40000) break;
    const s = lista[i];
    const host = hostDe(s);
    try {
      log("captura " + s.nombre + " " + host);
      const { pg, media } = await capturar(s.url);
      if (!media || !media.url) { log("sin media"); await anotarFallo(host); continue; }

      const headers = cabecerasDe(media, s.url);
      const ckMedia = galletasDe(pg);
      if (ckMedia) headers["Cookie"] = ckMedia;
      else if (ck) headers["Cookie"] = ck;
      if (pg && pg.userAgent) headers["User-Agent"] = pg.userAgent;
      log("media " + origen(media.url).replace(/^https?:\/\//, "") + " hdr=" + Object.keys(headers).join(","));

      let u = media.url;
      if (!respaldo) respaldo = armar(u, headers, s.nombre, pg);
      if (/\.mp4(\?|$)/i.test(u)) return armar(u, headers, s.nombre, pg);

      const m1 = await mirar(u, headers);
      if (!m1.ok) { log("servidor descartado " + s.nombre); await anotarFallo(host); continue; }
      if (m1.txt.indexOf("#EXT-X-STREAM-INF") >= 0) {
        const v = mejorVariante(m1.txt, u);
        if (v) {
          const m2 = await mirar(v, headers);
          if (!m2.ok) { log("variante bloqueada, sigo"); await anotarFallo(host); continue; }
          if (consulta(u)) u = v;
        }
      }
      return armar(u, headers, s.nombre, pg);
    } catch (e) {
      ultimo = e;
      log("captura fallo " + ((e && e.code) || e));
      if (e && e.code === "busy") break;
      await anotarFallo(host);
    }
  }
  if (respaldo) return respaldo;
  throw kino.error("unavailable", (ultimo && ultimo.code) || "sin enlace", {
    userMessage: "Los servidores de este título no dieron enlace; prueba otro momento.",
  });
}