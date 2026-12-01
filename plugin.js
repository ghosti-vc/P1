/*
 * Kinora — plugin de Kino
 * Fuente: https://kinora.com.co (API JSON abierta, sin cuenta)
 *
 * Mapa del API:
 *   GET /api/home                          -> {hero:[item], ...}
 *   GET /api/search?q=&audio=all&page=1&mode=title -> {results:[], next_cursor}
 *   GET /api/browse?media=movie|tv&category=popular -> {items:[], next_cursor}
 *   GET /api/detail?id=&media=&audio=all   -> detalle con imdb_id
 *   GET /api/season?id=&season=&audio=all  -> {episodes:[{number,name,still,air_date}]}
 *   GET /api/stream?id=&media=&imdb=&lang=&season=&episode=
 *        (header Referer: https://kinora.com.co/watch)
 *        -> {ok, streams:[{proxy_url:"/api/hls?p=...&k=0"}], playback_ttl:60, alt_token}
 *        Deja la cookie kinora_media: el manifiesto y cada segmento la exigen.
 *
 * v1.0.8: sin nocache (usaba el camino lento del servidor en cada resolve);
 * resolveAhead para resolver en segundo plano; lee set-cookie con .get() o
 * por corchetes; no se rinde si no ve la cookie; verifica #EXTM3U; parser de
 * variantes por #EXT-X-STREAM-INF; logs de diagnóstico en cada paso.
 */

const BASE = "https://kinora.com.co";
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const REF_WATCH = "https://kinora.com.co/watch";
const HLS = "application/vnd.apple.mpegurl";

const GENEROS = {
  28: "accion", 12: "aventura", 16: "anime", 35: "comedia", 80: "crimen",
  99: "documental", 18: "drama", 10751: "familiar", 14: "fantasia",
  36: "historia", 27: "terror", 9648: "misterio", 10749: "romance",
  878: "ciencia-ficcion", 53: "suspenso", 10752: "belico", 37: "western",
  10759: "accion", 10765: "ciencia-ficcion", 10768: "guerra", 10763: "noticias",
  10764: "realidad", 10766: "novela", 10767: "charlas"
};

function hoy() {
  try { return new Date().toISOString().slice(0, 10); } catch (e) { return ""; }
}

function ctxDe(arg) {
  return (arg && arg.context) ? arg.context : (arg || {});
}

function idioma(arg) {
  let v = "";
  try { v = String(kino.config.get("audio") || ""); } catch (e) {}
  if (!v) { const s = ctxDe(arg).settings || {}; v = typeof s.audio === "string" ? s.audio : ""; }
  return v || "es-MX";
}

function refDe(arg) {
  return typeof arg === "string" ? arg : (arg && arg.ref) || "";
}

function idDe(ref) {
  return String(ref).replace(/[^A-Za-z0-9._~-]/g, "-").slice(0, 128);
}

async function getJSON(ruta, params) {
  const url = new URL(BASE + ruta);
  if (params) {
    const ks = Object.keys(params);
    for (let i = 0; i < ks.length; i++) {
      const v = params[ks[i]];
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(ks[i], String(v));
      }
    }
  }
  const res = await kino.fetch(url.toString(), {
    headers: { "User-Agent": UA, "Referer": REF_WATCH, "Accept": "application/json" }
  });
  let data = null;
  if (res && typeof res.json === "function") {
    data = await res.json();
  } else {
    let txt = "";
    if (typeof res === "string") txt = res;
    else if (res && typeof res.text === "function") txt = await res.text();
    else if (res && typeof res.body === "string") txt = res.body;
    try { data = JSON.parse(txt); } catch (e) { data = null; }
  }
  if (!data || typeof data !== "object") throw kino.error("unavailable", "respuesta vacía de " + ruta, { userMessage: "Kinora no respondió bien. Inténtalo de nuevo en un momento." });
  if (data.ok === false) {
    if (data.error === "not_found") throw kino.error("not_found", "no encontrado", { userMessage: "Kinora no tiene este título." });
    throw kino.error("unavailable", "error de Kinora: " + String(data.error || "").slice(0, 40), { userMessage: "Kinora respondió con un error. Inténtalo de nuevo en un momento." });
  }
  return data;
}

function refPartes(ref) {
  const p = String(ref || "").split("|");
  return {
    media: p[1] === "tv" ? "tv" : (p[1] === "live" ? "live" : "movie"),
    id: p[2] || "",
    imdb: p[3] && p[3] !== "-" ? p[3] : "",
    season: p[4] && p[4] !== "-" ? p[4] : "",
    episode: p[5] && p[5] !== "-" ? p[5] : ""
  };
}

function itemDe(it) {
  if (!it || typeof it !== "object") return null;
  if (it.adult === true) return null;
  const title = it.title || it.name || "";
  if (!title || it.id === undefined || it.id === null) return null;
  const media = (it.media === "tv" || it.kind === "tv") ? "tv" : "movie";
  const genres = [];
  const gids = it.genre_ids || [];
  for (let i = 0; i < gids.length; i++) {
    const g = GENEROS[gids[i]];
    if (g && genres.indexOf(g) < 0) genres.push(g);
  }
  const ref = "k|" + media + "|" + String(it.id) + "|-|-|-";
  return {
    id: idDe(ref),
    ref: ref,
    title: title,
    kind: media === "tv" ? "series" : "movie",
    poster: it.poster || "",
    backdrop: it.backdrop || "",
    overview: it.overview || "",
    year: it.year || "",
    rating: typeof it.rating === "number" ? it.rating : undefined,
    genres: genres,
    ids: { tmdb: String(it.id) }
  };
}

function itemsDe(lista, max) {
  const out = [];
  if (!Array.isArray(lista)) return out;
  const tope = max || 60;
  for (let i = 0; i < lista.length && out.length < tope; i++) {
    const it = itemDe(lista[i]);
    if (it) out.push(it);
  }
  return out;
}

export async function home(arg) {
  await kino.sleep(0);
  const rows = [];
  try {
    const h = await getJSON("/api/home", {});
    if (Array.isArray(h.hero) && h.hero.length) {
      const its = itemsDe(h.hero);
      if (its.length) rows.push({ id: "row-" + rows.length, title: "Para ti", items: its });
    }
    if (h && typeof h === "object") {
      const ks = Object.keys(h);
      for (let i = 0; i < ks.length && rows.length < 18; i++) {
        if (ks[i] === "hero") continue;
        const v = h[ks[i]];
        if (Array.isArray(v) && v.length > 2 && v[0] &&
            typeof v[0] === "object" && ("poster" in v[0] || "backdrop" in v[0])) {
          const its = itemsDe(v);
          if (its.length >= 3) rows.push({ id: "row-" + rows.length, title: "Kinora: " + ks[i], items: its });
        }
      }
    }
  } catch (e) {}
  try {
    const p = await getJSON("/api/browse", { media: "movie", category: "popular" });
    const its = itemsDe(p.items);
    if (its.length) rows.push({ id: "row-" + rows.length, title: "Películas populares", genre: "peliculas", items: its });
  } catch (e) {}
  try {
    const s = await getJSON("/api/browse", { media: "tv", category: "popular" });
    const its = itemsDe(s.items);
    if (its.length) rows.push({ id: "row-" + rows.length, title: "Series populares", genre: "series", items: its });
  } catch (e) {}
  return rows;
}

export async function search(arg) {
  await kino.sleep(0);
  const q = arg && (arg.query || arg.q) ? String(arg.query || arg.q) : "";
  const p = { q: q, audio: "all", mode: "title" };
  if (arg && arg.cursor) p.cursor = arg.cursor;
  const d = await getJSON("/api/search", p);
  const items = itemsDe(d.results, 100);
  const out = { items: items };
  if (d.next_cursor) out.next = String(d.next_cursor);
  return out;
}

export async function episodes(arg) {
  await kino.sleep(0);
  const r = refPartes(refDe(arg));
  if (r.media !== "tv" || !r.id) throw kino.error("not_found");
  const d = await getJSON("/api/detail", { id: r.id, media: "tv", audio: "all" });
  const imdb = r.imdb || d.imdb_id || "";
  const nums = [];
  if (Array.isArray(d.seasons)) {
    for (let i = 0; i < d.seasons.length && nums.length < 30; i++) {
      const x = d.seasons[i] || {};
      const n = x.season_number !== undefined ? x.season_number : x.number;
      if (n !== undefined && n !== null && Number(n) > 0) nums.push(Number(n));
    }
  }
  if (!nums.length) nums.push(1);
  const hoyStr = hoy();
  const out = [];
  for (let k = 0; k < nums.length; k++) {
    let s;
    try { s = await getJSON("/api/season", { id: r.id, season: nums[k], audio: "all" }); } catch (e) { continue; }
    const eps = Array.isArray(s.episodes) ? s.episodes : [];
    for (let i = 0; i < eps.length; i++) {
      const e = eps[i];
      if (!e || e.number === undefined || e.number === null) continue;
      if (e.air_date && hoyStr && e.air_date > hoyStr) continue;
      const item = {
        season: nums[k],
        number: Number(e.number),
        ref: "k|tv|" + r.id + "|" + (imdb || "-") + "|" + nums[k] + "|" + e.number,
        title: e.name || ("Episodio " + e.number)
      };
      if (e.overview) item.overview = String(e.overview).slice(0, 500);
      if (e.still) item.still = e.still;
      out.push(item);
      if (out.length >= 3000) break;
    }
    if (out.length >= 3000) break;
  }
  if (!out.length) throw kino.error("not_found");
  return { episodes: out };
}

// Lee un header de la respuesta sin importar cómo lo exponga el sandbox:
// objeto tipo Headers (con .get) o objeto plano por corchetes.
function headerCrudo(res, nombre) {
  const h = (res && res.headers) || null;
  if (!h) return "";
  try {
    if (typeof h.get === "function") {
      const v = h.get(nombre) || h.get(nombre.toLowerCase());
      if (v) return String(v);
    }
  } catch (e) {}
  try {
    let v = h[nombre] || h[nombre.toLowerCase()] || h[nombre.toUpperCase()];
    if (Array.isArray(v)) v = v.join("\n");
    return v ? String(v) : "";
  } catch (e) {}
  return "";
}

function cookieDe(res) {
  const raw = headerCrudo(res, "Set-Cookie");
  const partes = String(raw).split("\n");
  const out = [];
  for (let i = 0; i < partes.length; i++) {
    const trozo = partes[i].split(";")[0].trim();
    if (trozo && trozo.indexOf("=") > 0) out.push(trozo);
  }
  return out.join("; ");
}

async function getRaw(url, headers) {
  const res = await kino.fetch(url, { headers: headers });
  const cookie = cookieDe(res);
  let txt = "";
  try { txt = await res.text(); } catch (e) {}
  return { status: res.status, cookie: cookie, text: txt, headers: res.headers };
}

// Pide el stream, deja la cookie y devuelve la variante de más calidad.
async function abrir(params) {
  const url = new URL(BASE + "/api/stream");
  const ks = Object.keys(params);
  for (let i = 0; i < ks.length; i++) {
    const v = params[ks[i]];
    if (v !== "" && v !== null && v !== undefined) url.searchParams.set(ks[i], String(v));
  }
  const base = { "User-Agent": UA, "Referer": REF_WATCH, "Accept": "application/json" };
  const primera = await getRaw(url.toString(), base);
  kino.log("stream status=" + primera.status + " bytes=" + primera.text.length);
  try {
    const h = primera.headers || {};
    kino.log("headers respuesta: " + (typeof h.get === "function" ? "Headers con .get()" : JSON.stringify(Object.keys(h)).slice(0, 200)));
  } catch (e) {}
  if (primera.status !== 200) {
    throw kino.error(primera.status === 404 ? "not_found" : "unavailable", "stream " + primera.status,
      { userMessage: "Kinora no tiene video para este título ahora mismo." });
  }
  let d = null;
  try { d = JSON.parse(primera.text); } catch (e) {}
  if (!d || !d.ok || !Array.isArray(d.streams) || !d.streams.length || !d.streams[0].proxy_url) {
    kino.log("stream body: " + primera.text.slice(0, 300));
    throw kino.error("unavailable", "sin stream",
      { userMessage: "Kinora no tiene video para este título ahora mismo." });
  }
  const cookie = primera.cookie;
  kino.log("cookie visible: " + (cookie ? "sí" : "no"));

  const pu = String(d.streams[0].proxy_url);
  const masterUrl = pu.charAt(0) === "/" ? BASE + pu : pu;
  const cab = { "User-Agent": UA, "Referer": REF_WATCH };
  if (cookie) cab["Cookie"] = cookie;
  const man = await getRaw(masterUrl, cab);
  kino.log("manifiesto status=" + man.status + " m3u8=" + (man.text.indexOf("#EXTM3U") >= 0 ? "sí" : "no"));
  if (man.status !== 200 || man.text.indexOf("#EXTM3U") < 0) {
    throw kino.error("unavailable", "manifiesto " + man.status,
      { userMessage: "Kinora no dejó abrir el video. Inténtalo otra vez." });
  }

  const lineas = man.text.split("\n");
  let mejor = "";
  let mejorPeso = -1;
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i].trim();
    if (l.indexOf("#EXT-X-STREAM-INF") !== 0) continue;
    const m = /BANDWIDTH=(\d+)/.exec(l);
    const peso = m ? Number(m[1]) : 0;
    let uri = "";
    for (let j = i + 1; j < lineas.length; j++) {
      const t = lineas[j].trim();
      if (!t || t.charAt(0) === "#") continue;
      uri = t; break;
    }
    if (uri && peso > mejorPeso) { mejorPeso = peso; mejor = uri; }
  }
  if (!mejor) throw kino.error("unavailable", "sin variantes",
    { userMessage: "Kinora no dio ninguna calidad. Inténtalo otra vez." });
  return { url: new URL(mejor, masterUrl).toString(), headers: cab };
}

export async function resolve(arg) {
  await kino.sleep(0);
  const r = refPartes(String(refDe(arg)).split("#")[0]);
  const lang = idioma(arg);
  if (!r.id) throw kino.error("not_found", "ref sin id", { userMessage: "Kinora no tiene este título." });

  let params;
  if (r.media === "live") {
    params = { channel: r.id };
  } else {
    let imdb = r.imdb;
    if (!imdb) {
      const d = await getJSON("/api/detail", { id: r.id, media: r.media, audio: "all" });
      imdb = d.imdb_id || "";
    }
    params = { id: r.id, media: r.media, imdb: imdb, lang: lang };
    if (r.media === "tv" && r.season) {
      params.season = r.season;
      if (r.episode) params.episode = r.episode;
    }
  }
  const s = await abrir(params);
  kino.log("kinora ok: " + r.media + " " + r.id + " " + (r.season || "") + " " + (r.episode || ""));
  return { url: s.url, mime: HLS, headers: s.headers };
}