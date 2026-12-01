/*
 * Kinora — plugin de Kino
 * Fuente: https://kinora.com.co (API JSON abierta, sin cuenta)
 *
 * Mapa del API (verificado con curl):
 *   GET /api/home                          -> {hero:[item], ...}
 *   GET /api/search?q=&audio=all&page=1&mode=title -> {results:[], next_cursor}
 *   GET /api/browse?media=movie|tv&category=popular -> {items:[], next_cursor}
 *   GET /api/detail?id=&media=&audio=all   -> detalle con imdb_id
 *   GET /api/season?id=&season=&audio=all  -> {episodes:[{number,name,still,air_date}]}
 *   GET /api/stream?id=&media=&imdb=&lang=&season=&episode=&nocache=1
 *        (header Referer: https://kinora.com.co/watch)
 *        -> {ok, streams:[{proxy_url:"/api/hls?p=..."}], playback_ttl:60, alt_token}
 *   GET /api/tv/catalog?language=es        -> {categories:[{label, channels:[...]}]}
 *   GET /api/tv/play?channel=<id>          -> {ok, streams:[{proxy_url}]}
 *   Todo el HLS (manifest, variantes, segmentos) sale por el proxy del propio
 *   kinora.com.co (/api/hls?u=...&m=manifest|segment). Sin EXT-X-KEY, sin DRM.
 */

const BASE = "https://kinora.com.co";
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const REF_WATCH = "https://kinora.com.co/watch";
const HLS = "application/vnd.apple.mpegurl";

// genre_ids de TMDB -> categorías de Kino (ajustar si validate marca alguno)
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
  const s = ctxDe(arg).settings || {};
  const v = s.audio;
  return (typeof v === "string" && v) ? v : "es-MX";
}

// GET con UA de navegador y Referer de la web (el stream lo exige)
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
  if (!data || typeof data !== "object") throw kino.error("unavailable");
  if (data.ok === false) {
    if (data.error === "not_found") throw kino.error("not_found");
    throw kino.error("unavailable");
  }
  return data;
}

// Ref propio del plugin: k|<media>|<id tmdb>|<imdb|->|<season|->|<episode|->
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
  if (it.adult === true) return null; // +18 fuera (sin apiVersion 6)
  const title = it.title || it.name || "";
  if (!title || it.id === undefined || it.id === null) return null;
  const media = (it.media === "tv" || it.kind === "tv") ? "tv" : "movie";
  const genres = [];
  const gids = it.genre_ids || [];
  for (let i = 0; i < gids.length; i++) {
    const g = GENEROS[gids[i]];
    if (g && genres.indexOf(g) < 0) genres.push(g);
  }
  return {
    id: "k|" + media + "|" + String(it.id) + "|-|-|-",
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

// ------------------------- home -------------------------
export async function home(arg) {
  const rows = [];
  // Filas del propio home de Kinora
  try {
    const h = await getJSON("/api/home", {});
    if (Array.isArray(h.hero) && h.hero.length) {
      const its = itemsDe(h.hero);
      if (its.length) rows.push({ title: "Para ti", items: its });
    }
    if (h && typeof h === "object") {
      const ks = Object.keys(h);
      for (let i = 0; i < ks.length && rows.length < 18; i++) {
        if (ks[i] === "hero") continue;
        const v = h[ks[i]];
        if (Array.isArray(v) && v.length > 2 && v[0] &&
            typeof v[0] === "object" && ("poster" in v[0] || "backdrop" in v[0])) {
          const its = itemsDe(v);
          if (its.length >= 3) rows.push({ title: "Kinora: " + ks[i], items: its });
        }
      }
    }
  } catch (e) { /* el home no debe morir por una fila */ }
  // Populares
  try {
    const p = await getJSON("/api/browse", { media: "movie", category: "popular" });
    const its = itemsDe(p.items);
    if (its.length) rows.push({ title: "Películas populares", genre: "peliculas", items: its });
  } catch (e) {}
  try {
    const s = await getJSON("/api/browse", { media: "tv", category: "popular" });
    const its = itemsDe(s.items);
    if (its.length) rows.push({ title: "Series populares", genre: "series", items: its });
  } catch (e) {}
  return rows;
}

// ------------------------- search -------------------------
export async function search(arg) {
  const q = arg && (arg.query || arg.q) ? String(arg.query || arg.q) : "";
  const p = { q: q, audio: "all", mode: "title" };
  if (arg && arg.cursor) p.cursor = arg.cursor;
  const d = await getJSON("/api/search", p);
  const items = itemsDe(d.results, 100);
  return { items: items, cursor: d.next_cursor || "" };
}

// ------------------------- details -------------------------
export async function details(arg) {
  const r = refPartes(arg && arg.ref);
  if (r.media === "live" || !r.id) {
    await kino.sleep(0);
    throw kino.error("not_found");
  }
  const d = await getJSON("/api/detail", { id: r.id, media: r.media, audio: "all" });
  const ref = "k|" + r.media + "|" + r.id + "|" + (d.imdb_id || "-") + "|-|-";
  const seasons = [];
  if (Array.isArray(d.seasons)) {
    for (let i = 0; i < d.seasons.length; i++) {
      const s = d.seasons[i];
      if (s && s.season_number !== undefined) {
        seasons.push({ number: s.season_number, name: s.name || ("Temporada " + s.season_number) });
      } else if (s && s.number !== undefined) {
        seasons.push({ number: s.number, name: s.name || ("Temporada " + s.number) });
      }
    }
  }
  return {
    id: ref,
    ref: ref,
    title: d.title || "",
    overview: d.overview || "",
    poster: d.poster || "",
    backdrop: d.backdrop || "",
    year: d.year || "",
    rating: typeof d.rating === "number" ? d.rating : undefined,
    runtime: d.runtime || undefined,
    certification: d.certification || undefined,
    genres: d.genres || [],
    seasons: seasons,
    ids: { tmdb: String(d.id || r.id), imdb: d.imdb_id || undefined },
    trailer: d.trailer && d.trailer.key ? "https://www.youtube.com/watch?v=" + d.trailer.key : undefined
  };
}

// ------------------------- episodes -------------------------
export async function episodes(arg) {
  const r = refPartes(arg && arg.ref);
  if (r.media !== "tv" || !r.id) {
    await kino.sleep(0);
    throw kino.error("not_found");
  }
  let imdb = r.imdb;
  let season = (arg && arg.season) ? String(arg.season) : r.season;
  if (!imdb || !season) {
    const d = await getJSON("/api/detail", { id: r.id, media: "tv", audio: "all" });
    if (!imdb) imdb = d.imdb_id || "";
    if (!season) {
      let first = 1;
      if (Array.isArray(d.seasons) && d.seasons.length && d.seasons[0]) {
        first = d.seasons[0].season_number !== undefined ? d.seasons[0].season_number
              : (d.seasons[0].number !== undefined ? d.seasons[0].number : 1);
      }
      season = String(first);
    }
  }
  const s = await getJSON("/api/season", { id: r.id, season: season, audio: "all" });
  const hoyStr = hoy();
  const out = [];
  if (Array.isArray(s.episodes)) {
    for (let i = 0; i < s.episodes.length; i++) {
      const e = s.episodes[i];
      if (!e || e.number === undefined || e.number === null) continue;
      if (e.air_date && hoyStr && e.air_date > hoyStr) continue; // no estrenado
      out.push({
        id: "k|tv|" + r.id + "|" + (imdb || "-") + "|" + season + "|" + e.number,
        ref: "k|tv|" + r.id + "|" + (imdb || "-") + "|" + season + "|" + e.number,
        title: e.name || ("Episodio " + e.number),
        number: e.number,
        season: Number(season),
        overview: e.overview || "",
        image: e.still || "",
        still: e.still || "",
        runtime: e.runtime || undefined
      });
    }
  }
  return { items: out, season: Number(season) };
}

// ------------------------- resolve -------------------------
async function streamDe(params) {
  const d = await getJSON("/api/stream", params);
  if (!d.streams || !d.streams.length || !d.streams[0].proxy_url) {
    throw kino.error("unavailable");
  }
  const pu = d.streams[0].proxy_url;
  return pu.charAt(0) === "/" ? BASE + pu : pu;
}

export async function resolve(arg) {
  const r = refPartes(arg && arg.ref);
  const lang = idioma(arg);
  if (r.media === "live") {
    if (!r.id) { await kino.sleep(0); throw kino.error("not_found"); }
    const url = await streamDe({ channel: r.id });
    return { url: url, mime: HLS };
  }
  if (!r.id) { await kino.sleep(0); throw kino.error("not_found"); }
  let imdb = r.imdb;
  if (!imdb) {
    const d = await getJSON("/api/detail", { id: r.id, media: r.media, audio: "all" });
    imdb = d.imdb_id || "";
  }
  const params = { id: r.id, media: r.media, imdb: imdb, lang: lang, nocache: 1 };
  if (r.media === "tv" && r.season) {
    params.season = r.season;
    if (r.episode) params.episode = r.episode;
  }
  const url = await streamDe(params);
  console.info("[kinora] resolve ok:", r.media, r.id, r.season || "", r.episode || "");
  return { url: url, mime: HLS };
}

// ------------------------- channels (TV en vivo) -------------------------
export async function channels() {
  const d = await getJSON("/api/tv/catalog", { language: "es" });
  const groups = [];
  if (Array.isArray(d.categories)) {
    for (let i = 0; i < d.categories.length; i++) {
      const cat = d.categories[i];
      if (!cat || !Array.isArray(cat.channels)) continue;
      const chans = [];
      for (let j = 0; j < cat.channels.length && chans.length < 60; j++) {
        const c = cat.channels[j];
        if (!c || !c.id || !c.name) continue;
        if (c.playable === false) continue;
        chans.push({
          id: "k|live|" + String(c.id) + "|-|-|-",
          name: c.name,
          logo: c.logo || ""
        });
      }
      if (chans.length) groups.push({ title: cat.label || cat.id, channels: chans });
    }
  }
  return groups;
}