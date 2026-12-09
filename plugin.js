/// <reference path="./kino.d.ts" />

const UA = "MovioTV/1.1 (+https://github.com/movio-tv)";
const LANG = "es-CO";
const IMG = "https://image.tmdb.org/t/p/";
const VIX = "https://vixsrc.to";
const VIX_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
const EMB_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36";

const GENRES = {
  12: "aventura", 14: "fantasia", 16: "animacion", 18: "drama", 27: "terror",
  28: "accion", 35: "comedia", 36: "historia", 37: "western", 53: "suspenso",
  80: "crimen", 99: "documental", 878: "ciencia-ficcion", 9648: "misterio",
  10749: "romance", 10751: "familia", 10752: "guerra", 10770: "tv", 10402: "musica",
};

const PROBE_MS = 2000;
const CAP_MS = 6000;
const BUDGET_MS = 13000;

var T0 = 0;
function left() { return BUDGET_MS - (Date.now() - T0); }

function withTimeout(p, ms) {
  return Promise.race([
    p,
    new Promise(function (res) {
      try { setTimeout(function () { res(null); }, ms); } catch (e) { res(null); }
    }),
  ]);
}

function log(s) { try { kino.log(s); } catch (e) {} }

async function tmdb(path, params) {
  if (typeof kino.tmdb === "function") {
    try {
      return await kino.tmdb(path, params);
    } catch (e) {
      log("tmdb kino fallo " + path + " " + ((e && (e.code || e.message)) || e));
    }
  }
  var key = "";
  try { key = String(kino.config.get("tmdbKey") || ""); } catch (e) {}
  if (!key) throw kino.error("auth_required", "sin llave de TMDB");
  var q = "?api_key=" + encodeURIComponent(key);
  for (var k in params) q += "&" + k + "=" + encodeURIComponent(params[k]);
  var r = await kino.fetch("https://api.themoviedb.org/3" + path + q);
  if (!r.ok) throw kino.error(r.status === 404 ? "not_found" : "unavailable", "TMDB " + r.status);
  return r.json();
}

var ACC = {
  "á": "a", "à": "a", "ä": "a", "â": "a", "ã": "a", "é": "e", "è": "e", "ë": "e", "ê": "e",
  "í": "i", "ì": "i", "ï": "i", "î": "i", "ó": "o", "ò": "o", "ö": "o", "ô": "o", "õ": "o",
  "ú": "u", "ù": "u", "ü": "u", "û": "u", "ñ": "n", "ç": "c",
};

function slugify(s) {
  var t = String(s == null ? "" : s).toLowerCase();
  var o = "";
  for (var i = 0; i < t.length; i++) {
    var c = t.charAt(i);
    o += ACC[c] || c;
  }
  return o.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

var DEAD = {};
function isDead(k, base) { var v = DEAD[k + "|" + base]; return !!v && v > Date.now(); }
function markDead(k, base) { DEAD[k + "|" + base] = Date.now() + 600000; }

// ---------------- fuentes ----------------

const ID_SOURCES = [
  { base: "https://unlimplay.com", movie: "/f/embed/movie/{id}", tv: "/f/embed/tv/{id}/{s}/{e}" },
  { base: "https://web.nxsha.app", movie: "/embed/movie/{id}", tv: "/embed/tv/{id}/{s}/{e}" },
  { base: "https://embed69.org", movie: "/f/{id}", tv: "/f/{id}/{s}/{e}" },
  { base: "https://movish.to", movie: "/player/movie/{id}", tv: "/player/tv/{id}/{s}/{e}" },
  { base: "https://vimeus.com", movie: "/e/{id}", tv: "/e/{id}/{s}/{e}" },
  { base: "https://vidfast.vc", movie: "/movie/{id}", tv: "/tv/{id}/{s}/{e}" },
  { base: "https://vaplayer.ru", movie: "/embed/va_src.php?path={id}", tv: "/embed/va_src.php?path={id}" },
];

const TITLE_SOURCES = [
  { base: "https://tokianime.tv", search: "/api/catalog?pageSize=20&q={q}", prefix: "/watch/" },
  { base: "https://animeav1.com", search: "/catalogo?search={q}", prefix: "/media/" },
  { base: "https://www.anime-jl.net", search: "/animes?q={q}", prefix: "/anime/" },
  { base: "https://lacartoons.com", search: "/?Titulo={q}", prefix: "/" },
  { base: "https://www.doramasyt.com", search: "/buscar?q={q}", prefix: "/" },
  { base: "https://manglarpelis.manglar.fun", search: "/?s={q}", prefix: "/" },
  { base: "https://anime.vitaminagg.vip", search: "/?s={q}", prefix: "/" },
  { base: "https://pelispanda.org", search: "/?s={q}", prefix: "/" },
  { base: "https://lamovie.online", search: "/?s={q}", prefix: "/" },
  { base: "https://allpeliculas.la", search: "/?s={q}", prefix: "/" },
  { base: "https://moviedays.lat", search: "/?s={q}", prefix: "/" },
];

const ORDER = [
  "https://unlimplay.com",
  "https://vidfast.vc",
  "https://web.nxsha.app",
  "https://embed69.org",
  "https://movish.to",
  "https://vimeus.com",
  "https://vaplayer.ru",
];

function embHeaders(ref) {
  return {
    Referer: ref,
    Origin: ref.replace(/\/$/, ""),
    "User-Agent": EMB_UA,
    Accept: "*/*",
  };
}

function vixHeaders() {
  return {
    Referer: VIX + "/",
    Origin: VIX,
    "User-Agent": VIX_UA,
    Accept: "application/json, text/plain, */*",
  };
}

async function alive(base) {
  try {
    var r = await kino.fetch(base + "/", { headers: embHeaders(base + "/"), timeoutMs: PROBE_MS });
    return !!r && r.status < 500;
  } catch (e) {
    return false;
  }
}

// ---------------- panel ----------------

function panelHost() {
  var h = "";
  try { h = String(kino.config.get("panel") || ""); } catch (e) {}
  h = h.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return h || "panel-ggort.themovio.app";
}

function panelBase() { return "https://" + panelHost(); }

function panelHeaders(extra) {
  var h = {
    Referer: panelBase() + "/",
    Origin: panelBase(),
    "User-Agent": UA,
    Accept: "application/json, text/plain, */*",
  };
  if (extra) for (var k in extra) h[k] = extra[k];
  return h;
}

function cookieStr(raw) {
  if (!raw) return "";
  if (typeof raw === "string") return raw;
  if (raw.length) {
    var parts = [];
    for (var i = 0; i < raw.length; i++) {
      var c = raw[i];
      if (c && c.name) parts.push(c.name + "=" + c.value);
    }
    return parts.join("; ");
  }
  return "";
}

function panelSaved() {
  var v = "";
  try { v = String(kino.storage.get("panel.ck") || ""); } catch (e) {}
  return v;
}

function panelDrop() {
  try { kino.storage.delete("panel.ck"); } catch (e) {}
}

async function panelLogin() {
  var link = "";
  try { link = String(kino.config.get("enlace") || ""); } catch (e) {}
  if (!link || link.indexOf("http") !== 0) return "";
  var u = link;
  var th = u.match(/[?&]token_hash=([^&]+)/);
  if (th && u.indexOf("/auth/callback") < 0) {
    u = panelBase() + "/auth/callback?token_hash=" + th[1] + "&type=email";
  }
  log("panel: login");
  try {
    await kino.browser.capture(u, { match: "auth/callback", timeoutMs: 9000 });
  } catch (e) {}
  var raw = null;
  try { raw = await kino.cookies.get(panelBase() + "/"); } catch (e) {}
  var ck = cookieStr(raw);
  if (!ck) return "";
  try { kino.storage.set("panel.ck", ck, { ttlMs: 604800000 }); } catch (e) {}
  log("panel: sesion guardada");
  return ck;
}

function panelPick(obj) {
  var urls = [];
  var ids = [];
  (function walk(o, d) {
    if (!o || d > 6) return;
    if (typeof o === "string") {
      if (/^https?:\/\/[^\s"']+\.(m3u8|mp4)/i.test(o)) urls.push(o);
      return;
    }
    if (typeof o !== "object") return;
    if (Array.isArray(o)) { for (var i = 0; i < o.length; i++) walk(o[i], d + 1); return; }
    for (var k in o) {
      if (k === "mediaId" || k === "media_id" || k === "seed") {
        if (o[k] != null && typeof o[k] !== "object") ids.push(String(o[k]));
      }
      walk(o[k], d + 1);
    }
  })(obj, 0);
  var u = "";
  for (var i = 0; i < urls.length; i++) if (/\.m3u8/i.test(urls[i])) { u = urls[i]; break; }
  if (!u && urls.length) u = urls[0];
  return { url: u, mediaId: ids.length ? ids[0] : "" };
}

function panelStream(url) {
  return {
    url: url,
    mime: /\.m3u8/i.test(url) ? "application/vnd.apple.mpegurl" : "video/mp4",
    headers: panelHeaders(),
  };
}

async function panelResolve(kind, id, season, episode) {
  var ck = panelSaved();
  var link = "";
  try { link = String(kino.config.get("enlace") || ""); } catch (e) {}
  if (!ck && !link) return null;

  var q = "?tmdbId=" + encodeURIComponent(id) + "&mediaType=" + (kind === "movie" ? "movie" : "tv");
  if (kind !== "movie") {
    q += "&seasonId=" + encodeURIComponent(season) + "&episodeId=" + encodeURIComponent(episode);
  }

  for (var attempt = 0; attempt < 2; attempt++) {
    if (!ck) {
      ck = await panelLogin();
      if (!ck) return null;
    }
    var r = null;
    try {
      r = await kino.fetch(panelBase() + "/cdn/sources-with-title" + q, {
        headers: panelHeaders({ Cookie: ck }),
        timeoutMs: 6000,
      });
    } catch (e) {
      log("panel: fallo red");
      return null;
    }
    if (r.status === 307 || r.status === 401 || r.status === 403) {
      log("panel: sesion vencida");
      panelDrop();
      ck = "";
      continue;
    }
    if (!r.ok) { log("panel: http=" + r.status); return null; }
    log("panel: 200");

    var body = "";
    try { body = await r.text(); } catch (e) { return null; }
    var json = null;
    try { json = JSON.parse(body); } catch (e) {}
    var pick = panelPick(json || body);
    if (pick.url) return panelStream(pick.url);

    if (pick.mediaId) {
      try {
        var sr = await kino.fetch(panelBase() + "/seed?mediaId=" + encodeURIComponent(pick.mediaId), {
          headers: panelHeaders({ Cookie: ck }),
          timeoutMs: 6000,
        });
        if (sr.ok) {
          var sb = await sr.text();
          var sj = null;
          try { sj = JSON.parse(sb); } catch (e) {}
          var sp = panelPick(sj || sb);
          if (sp && sp.url) return panelStream(sp.url);
        }
      } catch (e) {}
    }
    return null;
  }
  return null;
}

// ---------------- vixsrc ----------------

function fromHtml(html) {
  if (!html) return "";
  var m = html.match(/["'](https?:\/\/[^"']*?(?:\.m3u8|playlist)[^"']*)["']/i);
  return m ? m[1].replace(/\\\//g, "/") : "";
}

async function vixResolve(kind, id, season, episode) {
  var api = kind === "movie"
    ? VIX + "/api/movie/" + id
    : VIX + "/api/tv/" + id + "/" + season + "/" + episode;
  var r = await kino.fetch(api, { headers: vixHeaders(), timeoutMs: 9000 });
  if (!r.ok) throw kino.error("unavailable", "vixsrc api " + r.status, { userMessage: "VixSrc no respondió; prueba otro servidor." });
  var json = await r.json();
  var src = json && json.src;
  if (!src) throw kino.error("not_found", "vixsrc sin src", { userMessage: "VixSrc no tiene ese título." });
  var embed = src.indexOf("http") === 0 ? src : VIX + src;

  var html = "";
  try {
    var hr = await kino.fetch(embed, { headers: vixHeaders(), timeoutMs: 9000 });
    if (hr.ok) html = await hr.text();
  } catch (e) {}
  var direct = fromHtml(html);
  if (direct) return { url: direct, mime: "application/vnd.apple.mpegurl", headers: vixHeaders() };

  var cap = await kino.browser.capture(embed, { match: ".m3u8", timeoutMs: 15000 });
  var media = pickMedia(cap && cap.media);
  if (!media) throw kino.error("not_found", "vixsrc sin media", { userMessage: "No encontré el video en VixSrc." });
  return { url: media.url, mime: media.mime || "application/vnd.apple.mpegurl", headers: vixHeaders() };
}

// ---------------- embeds ----------------

function pickMedia(media) {
  if (!media || !media.length) return null;
  var best = null;
  for (var i = 0; i < media.length; i++) {
    var m = media[i];
    if (!m || !m.url) continue;
    if (/\.m3u8/i.test(m.url)) return { url: m.url, mime: "application/vnd.apple.mpegurl" };
    if (!best && /\.mp4/i.test(m.url)) best = { url: m.url, mime: "video/mp4" };
  }
  return best;
}

async function embedResolve(cfg, id, season, episode, key) {
  if (isDead(key, cfg.base)) return null;
  if (!(await alive(cfg.base))) { markDead(key, cfg.base); return null; }

  var path = season ? cfg.tv : cfg.movie;
  var url = cfg.base + path
    .replace("{id}", encodeURIComponent(id))
    .replace("{s}", encodeURIComponent(season))
    .replace("{e}", encodeURIComponent(episode));

  log("browser: capture requested: " + cfg.base.replace(/^https?:\/\//, "") + " timeout=" + CAP_MS + "ms");
  var cap = null;
  try {
    cap = await kino.browser.capture(url, { match: ".m3u8", timeoutMs: CAP_MS });
  } catch (e) {
    cap = null;
  }
  var media = pickMedia(cap && cap.media);
  if (!media) { markDead(key, cfg.base); return null; }
  return { url: media.url, mime: media.mime || "application/vnd.apple.mpegurl", headers: embHeaders(cfg.base + "/") };
}

// ---------------- refs ----------------

function parseRef(ref) {
  var r = String(ref || "");
  if (r.indexOf("m:") === 0) return { kind: "movie", id: r.slice(2) };
  if (r.indexOf("s:") === 0) {
    var p = r.slice(2).split(":");
    return { kind: "tv", id: p[0], season: p[1] || "1", episode: p[2] || "1" };
  }
  if (r.indexOf("tx|") === 0) {
    var t = r.split("|");
    return { kind: "tx", base: t[1], href: t[2] };
  }
  return { kind: "movie", id: r };
}

// ---------------- búsqueda multi-fuente ----------------

var STOP = { el: 1, la: 1, los: 1, las: 1, de: 1, del: 1, un: 1, una: 1, y: 1, the: 1, of: 1, a: 1 };

var NUM = {
  "1": "uno", "2": "dos", "3": "tres", "4": "cuatro", "5": "cinco", "6": "seis",
  "7": "siete", "8": "ocho", "9": "nueve", "10": "diez", "11": "once", "12": "doce",
  "13": "trece", "14": "catorce", "15": "quince", "16": "dieciseis", "17": "diecisiete",
  "18": "dieciocho", "19": "diecinueve", "20": "veinte",
};
var NUMR = {};
for (var nk in NUM) NUMR[NUM[nk]] = nk;

function alts(w) {
  if (NUM[w]) return [w, NUM[w]];
  if (NUMR[w]) return [w, NUMR[w]];
  return [w];
}

function qwords(s) {
  return slugify(s).split("-").filter(function (w) { return w && !STOP[w]; });
}

function hasAll(qw, text) {
  var t = "-" + slugify(text) + "-";
  for (var i = 0; i < qw.length; i++) {
    var a = alts(qw[i]);
    var ok = false;
    for (var j = 0; j < a.length; j++) {
      if (t.indexOf("-" + a[j]) >= 0) { ok = true; break; }
    }
    if (!ok) return false;
  }
  return qw.length > 0;
}

async function searchOne(cfg, q, slug) {
  var ref = cfg.base + "/";
  var qw = qwords(q);
  if (!qw.length) qw = [slug];
  var label = cfg.base.replace(/^https?:\/\/(www\.)?/, "").replace(/\..*$/, "");

  var body = "";
  try {
    var r = await kino.fetch(cfg.base + cfg.search.replace("{q}", encodeURIComponent(q)), {
      headers: embHeaders(ref),
      timeoutMs: 4500,
    });
    if (!r.ok) { log("src " + label + " http=" + r.status); return []; }
    body = await r.text();
  } catch (e) {
    log("src " + label + " fallo " + ((e && e.message) || e));
    return [];
  }
  log("src " + label + " bytes=" + body.length);

  var out = [];
  var seen = {};

  if (/^\s*[\[{]/.test(body)) {
    var data = null;
    try { data = JSON.parse(body); } catch (e) {}
    var walk = function (o, d) {
      if (!o || d > 4 || out.length >= 8) return;
      if (Array.isArray(o)) { o.forEach(function (v) { walk(v, d + 1); }); return; }
      if (typeof o !== "object") return;
      var name = o.title || o.name || o.nombre;
      var key = o.slug || o.id;
      if (name && key && hasAll(qw, name)) {
        var href = cfg.base + cfg.prefix + key;
        if (!seen[href]) {
          seen[href] = true;
          out.push({
            id: "tx-" + label + "-" + slugify(String(key)).slice(-40),
            ref: "tx|" + cfg.base + "|" + href,
            title: String(name).slice(0, 110) + " · " + label,
            kind: "series",
            poster: o.poster || o.image || o.cover || undefined,
            genres: ["anime"],
          });
        }
        return;
      }
      Object.keys(o).forEach(function (k) { walk(o[k], d + 1); });
    };
    walk(data, 0);
    return out;
  }

  var re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,500}?)<\/a>/gi;
  var m;
  while ((m = re.exec(body)) !== null && out.length < 8) {
    var href2 = m[1];
    if (href2.indexOf("http") !== 0) {
      if (href2.charAt(0) !== "/") continue;
      href2 = cfg.base + href2;
    }
    if (href2.indexOf(cfg.base) !== 0 || seen[href2]) continue;
    var tail = href2.slice(cfg.base.length);
    if (tail.length < 3 || /[?&](s|q|search|page|paged)=|\/(page|category|categoria|genero|tag|author)\//i.test(tail)) continue;

    var chunk = m[2] || "";
    var altM = chunk.match(/alt=["']([^"']+)["']/i);
    var txt = (altM ? altM[1] : chunk.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

    if (!hasAll(qw, tail + " " + txt)) continue;
    seen[href2] = true;

    var imgM = chunk.match(/(?:src|data-src|data-setbg)=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/i);
    out.push({
      id: "tx-" + label + "-" + slugify(tail).slice(-40),
      ref: "tx|" + cfg.base + "|" + href2,
      title: ((txt && txt.length > 1 ? txt : tail.replace(/[-\/]+/g, " ").trim()).slice(0, 110)) + " · " + label,
      kind: /\/anime\/|\/watch\/|\/media\/|\/serie|\/temporada/i.test(tail) ? "series" : "movie",
      poster: imgM ? (imgM[1].indexOf("http") === 0 ? imgM[1] : cfg.base + imgM[1]) : undefined,
      genres: ["anime"],
    });
  }
  return out;
}

async function searchSources(q, out, seen) {
  var slug = slugify(q);
  if (!slug) return;
  await Promise.all(TITLE_SOURCES.map(function (cfg) {
    return searchOne(cfg, q, slug).then(function (list) {
      for (var j = 0; j < list.length && out.length < 40; j++) {
        if (seen[list[j].ref]) continue;
        seen[list[j].ref] = true;
        out.push(list[j]);
      }
    }, function () {});
  }));
}

// ---------------- catálogo ----------------

function item(m, kind) {
  var t = kind === "tv" ? m.name : m.title;
  if (!t) return null;
  var d = (kind === "tv" ? m.first_air_date : m.release_date) || "";
  var g = [];
  for (var i = 0; i < (m.genre_ids || []).length; i++) {
    var s = GENRES[m.genre_ids[i]];
    if (s) g.push(s);
  }
  return {
    id: (kind === "tv" ? "s:" : "m:") + m.id,
    ref: (kind === "tv" ? "s:" : "m:") + m.id,
    title: String(t),
    kind: kind === "tv" ? "series" : "movie",
    year: d.slice(0, 4),
    poster: m.poster_path ? IMG + "w500" + m.poster_path : undefined,
    overview: m.overview || undefined,
    genres: g,
    ids: { tmdb: m.id },
  };
}

function items(list, kind) {
  var out = [];
  for (var i = 0; i < (list || []).length; i++) {
    var it = item(list[i], kind);
    if (it) out.push(it);
  }
  return out;
}

export async function home() {
  await null;
  var rows = [
    { title: "Tendencias", path: "/trending/movie/week", kind: "movie", genre: "peliculas", ref: "b-trending" },
    { title: "Películas populares", path: "/movie/popular", kind: "movie", genre: "peliculas", ref: "b-popular-movie" },
    { title: "Series populares", path: "/tv/popular", kind: "tv", genre: "series", ref: "b-popular-tv" },
    { title: "Mejor puntuadas", path: "/movie/top_rated", kind: "movie", genre: "peliculas", ref: "b-top" },
    { title: "Animación", path: "/discover/movie", kind: "movie", genre: "animacion", extra: { with_genres: 16 } },
    { title: "Anime", path: "/discover/tv", kind: "tv", genre: "anime", extra: { with_genres: 16, with_origin_country: "JP" } },
    { title: "Terror", path: "/discover/movie", kind: "movie", genre: "terror", extra: { with_genres: 27 } },
    { title: "Comedia", path: "/discover/movie", kind: "movie", genre: "comedia", extra: { with_genres: 35 } },
  ];
  var jobs = [];
  for (var i = 0; i < rows.length; i++) {
    var p = { language: LANG, page: 1 };
    if (rows[i].extra) for (var k in rows[i].extra) p[k] = rows[i].extra[k];
    jobs.push(tmdb(rows[i].path, p).catch(function (e) {
      log("home fallo " + ((e && (e.code || e.message)) || e));
      return null;
    }));
  }
  var res = await Promise.all(jobs);
  var out = [];
  for (var r = 0; r < rows.length; r++) {
    if (!res[r] || !res[r].results) continue;
    var list = items(res[r].results.slice(0, 30), rows[r].kind);
    if (!list.length) { log("home fila vacia " + r); continue; }
    out.push({ id: "h-" + r, title: rows[r].title, genre: rows[r].genre, ref: rows[r].ref, items: list });
  }
  log("home filas=" + out.length);
  return out;
}

export async function search(query) {
  await null;
  var q = String((query && query.q) || "").trim();
  if (q.length < 2) return [];

  T0 = Date.now();
  var out = [];
  var seen = {};

  try {
    var r = await tmdb("/search/multi", { query: q, language: LANG, include_adult: false });
    for (var k = 0; k < (r.results || []).length && out.length < 20; k++) {
      var m = r.results[k];
      if (m.media_type !== "movie" && m.media_type !== "tv") continue;
      var it = item(m, m.media_type === "tv" ? "tv" : "movie");
      if (it && !seen[it.ref]) { seen[it.ref] = true; out.push(it); }
    }
  } catch (e) {
    log("search tmdb fallo " + ((e && (e.code || e.message)) || e));
  }

  try { await searchSources(q, out, seen); } catch (e) {}
  return out.slice(0, 60);
}

export async function browse(ref, cursor) {
  await null;
  var map = {
    "b-trending": { path: "/trending/movie/week", kind: "movie" },
    "b-popular-movie": { path: "/movie/popular", kind: "movie" },
    "b-popular-tv": { path: "/tv/popular", kind: "tv" },
    "b-top": { path: "/movie/top_rated", kind: "movie" },
  };
  var cfg = map[String(ref)];
  if (!cfg) return { items: [] };
  var page = parseInt(cursor, 10) || 1;
  var r = await tmdb(cfg.path, { language: LANG, page: page });
  var list = items(r.results || [], cfg.kind);
  return { items: list, next: list.length ? String(page + 1) : undefined };
}

export async function episodes(ref) {
  await null;
  var p = parseRef(ref);
  if (p.kind === "tx") return { episodes: [] };
  var show = await tmdb("/tv/" + p.id, { language: LANG });
  var out = [];
  var seasons = (show.seasons || []).filter(function (s) { return s.season_number > 0; }).slice(0, 12);
  for (var i = 0; i < seasons.length; i++) {
    var sn = seasons[i].season_number;
    var s = null;
    try { s = await tmdb("/tv/" + p.id + "/season/" + sn, { language: LANG }); } catch (e) {}
    if (!s) continue;
    for (var j = 0; j < (s.episodes || []).length; j++) {
      var e = s.episodes[j];
      out.push({
        season: e.season_number,
        number: e.episode_number,
        title: e.name,
        ref: "s:" + p.id + ":" + e.season_number + ":" + e.episode_number,
      });
    }
  }
  return { episodes: out, series: { title: show.name, overview: show.overview || undefined } };
}

export async function resolve(ref) {
  await null;
  var p = parseRef(ref);

  if (p.kind === "tx") {
    for (var t = 0; t < ORDER.length; t++) {
      var cfgT = null;
      for (var q = 0; q < ID_SOURCES.length; q++) if (ID_SOURCES[q].base === ORDER[t]) cfgT = ID_SOURCES[q];
      if (!cfgT) continue;
      var rT = await embedResolve(cfgT, p.href, 0, 0, p.href);
      if (rT) return rT;
    }
    throw kino.error("not_found", "sin servidor", { userMessage: "Esa fuente no dio video; prueba otro título." });
  }

  T0 = Date.now();

  var ph = null;
  try { ph = await panelResolve(p.kind, p.id, p.season, p.episode); } catch (e) { ph = null; }
  if (ph) return ph;

  var tried = 0;
  for (var i = 0; i < ORDER.length; i++) {
    if (left() < 2500 && tried > 0) break;
    var cfg = null;
    for (var j = 0; j < ID_SOURCES.length; j++) if (ID_SOURCES[j].base === ORDER[i]) cfg = ID_SOURCES[j];
    if (!cfg) continue;
    tried++;
    var rs = await embedResolve(cfg, p.id, p.season, p.episode, p.id + ":" + (p.season || ""));
    if (rs) return rs;
  }

  try {
    return await vixResolve(p.kind === "movie" ? "movie" : "tv", p.id, p.season, p.episode);
  } catch (e) {
    throw kino.error("unavailable", "sin servidores", { userMessage: "No encontré servidor para ese título." });
  }
}