/// <reference path="./kino.d.ts" />

const UA = "MovioTV/1.1 (+https://github.com/movio-tv)";
const LANG = "es-CO";
const IMG = "https://image.tmdb.org/t/p/";
const VIX = "https://vixsrc.to";
const VIX_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const GENRES = {
  12: "aventura", 14: "fantasia", 16: "animacion", 18: "drama", 27: "terror",
  28: "accion", 35: "comedia", 36: "historia", 37: "western", 53: "suspenso",
  80: "crimen", 99: "documental", 878: "ciencia-ficcion", 9648: "misterio",
  10749: "romance", 10751: "familia", 10752: "guerra", 10770: "tv", 10402: "musica",
};

function withTimeout(p, ms) {
  return Promise.race([
    p,
    new Promise(function (res) {
      try {
        setTimeout(function () { res(null); }, ms);
      } catch (e) {
        res(null);
      }
    }),
  ]);
}

async function tmdb(path, params) {
  if (typeof kino.tmdb === "function") return kino.tmdb(path, params);
  var key = "";
  try { key = String(kino.config.get("tmdbKey") || ""); } catch (e) {}
  if (!key) throw kino.error("auth_required", "falta la llave de TMDB");
  var p = params || {};
  var q = "api_key=" + encodeURIComponent(key);
  for (var k in p) q += "&" + k + "=" + encodeURIComponent(p[k]);
  var r = await kino.fetch("https://api.themoviedb.org/3" + path + "?" + q, { timeoutMs: 12000 });
  if (!r.ok) throw kino.error(r.status === 404 ? "not_found" : "unavailable", "tmdb " + r.status);
  return r.json();
}

function genresOf(ids) {
  var out = [];
  var arr = ids || [];
  for (var i = 0; i < arr.length; i++) {
    var g = GENRES[arr[i]];
    if (g && out.indexOf(g) < 0) out.push(g);
  }
  return out;
}

function mapItem(d, kind) {
  var title = kind === "movie" ? d.title : d.name;
  if (!title) title = d.title || d.name || d.original_title || d.original_name;
  if (!title) return null;
  var year = String((kind === "movie" ? d.release_date : d.first_air_date) || "").slice(0, 4);
  return {
    id: (kind === "movie" ? "m-" : "s-") + d.id,
    ref: (kind === "movie" ? "m-" : "s-") + d.id,
    title: title,
    kind: kind === "movie" ? "movie" : "series",
    year: year || undefined,
    poster: d.poster_path ? IMG + "w500" + d.poster_path : undefined,
    backdrop: d.backdrop_path ? IMG + "w780" + d.backdrop_path : undefined,
    overview: d.overview || undefined,
    rating: d.vote_average || undefined,
    genres: genresOf(d.genre_ids),
  };
}

function mapDetails(d, kind) {
  var base = mapItem(d, kind) || {};
  base.genres = genresOf((d.genres || []).map(function (g) { return g.id; }));
  base.overview = d.overview || undefined;
  if (kind === "tv") base.kind = "series";
  return base;
}

function rowsFrom(json, kind, genre) {
  var out = [];
  var list = (json && json.results) || [];
  for (var i = 0; i < list.length && out.length < 20; i++) {
    var it = mapItem(list[i], kind);
    if (it) out.push(it);
  }
  return out;
}

// ---------------- vixsrc ----------------

function vixHeaders(extra) {
  var h = {
    "User-Agent": VIX_UA,
    Referer: VIX + "/",
    Origin: VIX,
    Accept: "*/*",
    "Accept-Language": "es-CO,es;q=0.9,en;q=0.8",
  };
  if (extra) for (var k in extra) h[k] = extra[k];
  return h;
}

function vixFromHtml(html) {
  if (!html) return null;
  var tok = html.match(/token'\s*:\s*'([^']+)'/);
  var exp = html.match(/expires'\s*:\s*'?(\d{6,})'?/);
  var urlM = html.match(/url'\s*:\s*'([^']+)'/) || html.match(/https:\/\/vixsrc\.to\/playlist\/\d+/);
  if (urlM) {
    var u = urlM[1] || urlM[0];
    if (tok) {
      u += "?token=" + encodeURIComponent(tok[1]) +
        "&expires=" + (exp ? exp[1] : "") + "&h=1&lang=en";
    }
    return u;
  }
  var m3 = html.match(/https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*/);
  return m3 ? m3[0].replace(/\\\//g, "/") : null;
}

async function vixResolve(kind, id, season, episode) {
  var api = kind === "movie"
    ? VIX + "/api/movie/" + id
    : VIX + "/api/tv/" + id + "/" + season + "/" + episode;

  var r = await kino.fetch(api, { headers: vixHeaders(), timeoutMs: 12000 });
  if (!r.ok) {
    throw kino.error(r.status === 404 ? "not_found" : "unavailable", "vixsrc api " + r.status, {
      userMessage: r.status === 404
        ? "Ese título no está en el servidor. Prueba con otro."
        : "El servidor no responde. Reintenta en un momento.",
    });
  }
  var json = await r.json();
  var src = json && json.src;
  if (!src) throw kino.error("unavailable", "vixsrc sin src", {
    userMessage: "El servidor no entregó el video. Prueba otro título.",
  });

  var embed = src.indexOf("http") === 0 ? src : VIX + src;

  var html = "";
  try {
    var hr = await kino.fetch(embed, { headers: vixHeaders(), timeoutMs: 12000 });
    if (hr.ok) html = await hr.text();
  } catch (e) {}

  var direct = vixFromHtml(html);
  if (direct) {
    return {
      url: direct,
      mime: "application/vnd.apple.mpegurl",
      headers: vixHeaders(),
    };
  }

  var cap = null;
  try {
    cap = await kino.browser.capture(embed, {
      match: "playlist",
      timeoutMs: 25000,
      headers: vixHeaders(),
    });
  } catch (e) {
    throw kino.error("unavailable", "captura: " + ((e && e.message) || "sin media"), {
      userMessage: "No pude sacar el video. Reintenta o cambia de título.",
    });
  }

  var media = (cap && cap.media) || [];
  var best = null;
  for (var i = 0; i < media.length; i++) {
    var u = media[i].url || "";
    if (/\/playlist\/|\.m3u8(\?|$)/i.test(u)) { best = media[i]; break; }
  }
  if (!best && media.length) best = media[0];
  if (!best || !best.url) throw kino.error("unavailable", "captura sin media util", {
    userMessage: "El servidor no entregó video utilizable. Prueba otro título.",
  });

  var headers = vixHeaders(best.headers || {});
  return { url: best.url, mime: "application/vnd.apple.mpegurl", headers: headers };
}

// ---------------- fuentes ----------------

const EMB_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36";

const ID_SOURCES = [
  { base: "https://unlimplay.com", movie: "/f/embed/movie/{id}", tv: "/f/embed/tv/{id}/{s}/{e}" },
  { base: "https://vidfast.vc", movie: "/movie/{id}", tv: "/tv/{id}/{s}/{e}" },
  { base: "https://web.nxsha.app", movie: "/embed/movie/{id}", tv: "/embed/tv/{id}/{s}/{e}" },
  { base: "https://embed69.org", movie: "/f/{id}", tv: "/f/{id}/{s}/{e}" },
  { base: "https://movish.to", movie: "/player/movie/{id}", tv: "/player/tv/{id}/{s}/{e}" },
  { base: "https://vimeus.com", movie: "/e/{id}", tv: "/e/{id}/{s}/{e}" },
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

const ORDER = ["https://vidfast.vc", "https://unlimplay.com"];
const PROBE_MS = 2200;
const STEP_MS = 4500;
const CAP_MS_FRAME = 12000;
const CAP_MS_REST = 9000;
const BUDGET_MS = 34000;

var NEG = {};
var PRE = {};

function nowMs() {
  try { return Date.now(); } catch (e) { return new Date().getTime(); }
}

function negKey(kind, id, season, episode) {
  return kind + ":" + id + (season ? ":" + season + "x" + episode : "");
}

function isDead(k, base) {
  var m = NEG[k];
  return !!(m && m[base]);
}

function markDead(k, base) {
  var m = NEG[k] || (NEG[k] = {});
  m[base] = 1;
  var keys = Object.keys(NEG);
  if (keys.length > 150) delete NEG[keys[0]];
}

function rankOf(base) {
  var i = ORDER.indexOf(base);
  return i < 0 ? 99 : i;
}

// marcador por fuente: sube cuando entrega, baja cuando falla
var SCORE = null;

function scores() {
  if (SCORE) return SCORE;
  SCORE = {};
  try {
    var j = kino.storage.get("rank");
    if (j) SCORE = JSON.parse(String(j)) || {};
  } catch (e) { SCORE = {}; }
  return SCORE;
}

function bump(base, d) {
  var s = scores();
  var v = (s[base] || 0) + d;
  if (v > 20) v = 20;
  if (v < -20) v = -20;
  s[base] = v;
  try { kino.storage.set("rank", JSON.stringify(s), { ttlMs: 2592000000 }); } catch (e) {}
}

function ordered() {
  var s = scores();
  return ID_SOURCES.slice().sort(function (a, b) {
    var d = (s[b.base] || 0) - (s[a.base] || 0);
    if (d) return d;
    return rankOf(a.base) - rankOf(b.base);
  });
}

function embHeaders(ref) {
  return {
    Referer: ref,
    Origin: ref.replace(/\/$/, ""),
    "User-Agent": EMB_UA,
    Accept: "*/*",
    "Accept-Language": "es-CO,es;q=0.9",
  };
}

function pickMedia(cap) {
  var media = (cap && cap.media) || [];
  var i;
  for (i = 0; i < media.length; i++) {
    var u = media[i].url || "";
    if (/(master|playlist)[^/]*\.m3u8|\/playlist\//i.test(u)) return media[i];
  }
  for (i = media.length - 1; i >= 0; i--) {
    var v = media[i].url || "";
    if (/\.m3u8(\?|$)/i.test(v)) return media[i];
  }
  for (i = media.length - 1; i >= 0; i--) {
    var w = media[i].url || "";
    if (/\.mp4(\?|$)/i.test(w)) return media[i];
  }
  return null;
}

function streamOf(best, ref) {
  var headers = embHeaders(ref);
  if (best.headers) {
    for (var k in best.headers) if (best.headers[k]) headers[k] = best.headers[k];
  }
  return {
    url: best.url,
    mime: /\.m3u8/i.test(best.url) ? "application/vnd.apple.mpegurl" : "video/mp4",
    headers: headers,
  };
}

function urlOf(cfg, kind, id, season, episode) {
  return cfg.base + (kind === "movie"
    ? cfg.movie.replace("{id}", id)
    : cfg.tv.replace("{id}", id).replace("{s}", season).replace("{e}", episode));
}

async function byId(cfg, kind, id, season, episode, ms) {
  var ref = cfg.base + "/";
  var cap = null;
  try {
    cap = await kino.browser.capture(urlOf(cfg, kind, id, season, episode), {
      match: "m3u8",
      timeoutMs: ms || STEP_MS,
      headers: embHeaders(ref),
    });
  } catch (e) {
    return null;
  }
  var best = pickMedia(cap);
  if (!best) return null;
  return streamOf(best, ref);
}

function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[áàâä]/g, "a")
    .replace(/[éèëê]/g, "e")
    .replace(/[íìïî]/g, "i")
    .replace(/[óòöô]/g, "o")
    .replace(/[úùûü]/g, "u")
    .replace(/ñ/g, "n")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

// reproductores incrustados que trae la ficha
function iframes(html) {
  var out = [];
  var seen = {};
  var re = /<(?:iframe|embed|source)[^>]+src=["']([^"']+)["']/gi;
  var m;
  while ((m = re.exec(html)) !== null && out.length < 3) {
    var u = m[1];
    if (u.indexOf("//") === 0) u = "https:" + u;
    if (u.indexOf("http") !== 0) continue;
    if (/\.(js|css|png|jpe?g|webp|gif|svg|ico)(\?|$)/i.test(u)) continue;
    if (seen[u]) continue;
    seen[u] = true;
    out.push(u);
  }
  return out;
}

async function titleHit(cfg, title) {
  var slug = slugify(title);
  if (!slug) return null;

  var searchUrl = cfg.base + cfg.search.replace("{q}", encodeURIComponent(title));
  var ref = cfg.base + "/";
  var html = "";
  try {
    var r = await kino.fetch(searchUrl, { headers: embHeaders(ref), timeoutMs: 7000 });
    if (!r.ok) return null;
    html = await r.text();
  } catch (e) {
    return null;
  }

  var links = html.match(/href=["'][^"']+["']/gi) || [];
  var target = null;
  var loose = null;
  for (var i = 0; i < links.length; i++) {
    var href = links[i].replace(/^href=["']|["']$/g, "");
    if (href.indexOf("http") !== 0) {
      if (href.charAt(0) !== "/") continue;
      href = cfg.base + href;
    }
    if (href.indexOf(cfg.base) !== 0) continue;
    if (href.indexOf("?") > 0 && href.indexOf(cfg.search.split("?")[0]) === 0) {
      if (!loose) loose = href;
      continue;
    }
    var tail = href.slice(cfg.base.length).toLowerCase();
    if (tail.indexOf(slug) >= 0) { target = href; break; }
  }
  if (!target) target = loose;
  return target || null;
}

async function byTitle(cfg, target) {
  var ref = cfg.base + "/";

  var html = "";
  try {
    var r = await kino.fetch(target, { headers: embHeaders(ref), timeoutMs: 8000 });
    if (r.ok) html = await r.text();
  } catch (e) {}

  var frames = iframes(html);
  for (var f = 0; f < frames.length; f++) {
    try { kino.log("frame: " + frames[f].replace(/^https?:\/\//, "").slice(0, 60)); } catch (e) {}
    var cf = null;
    try {
      cf = await kino.browser.capture(frames[f], { match: "m3u8", timeoutMs: CAP_MS_FRAME });
    } catch (e) {
      cf = null;
    }
    var bf = pickMedia(cf);
    if (bf) return streamOf(bf, frames[f]);
  }

  var cap = null;
  try {
    cap = await kino.browser.capture(target, { match: "m3u8", timeoutMs: CAP_MS_REST });
  } catch (e) {
    return null;
  }
  var best = pickMedia(cap);
  if (!best) return null;
  return streamOf(best, target);
}

// ---------------- panel de Movio ----------------

const PANEL_DEF = "panel-ggort.themovio.app";
const PANEL_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

function panelHost() {
  var h = "";
  try { h = String(kino.config.get("panel") || ""); } catch (e) {}
  h = h.replace(/^https?:\/\//, "").replace(/\/.*$/, "").trim();
  return h || PANEL_DEF;
}

function panelBase() {
  return "https://" + panelHost();
}

function panelHeaders(extra) {
  var b = panelBase();
  var h = {
    "User-Agent": PANEL_UA,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "es-CO,es;q=0.9",
    Referer: b + "/",
    Origin: b,
  };
  if (extra) for (var k in extra) h[k] = extra[k];
  return h;
}

function cookieStr(v) {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) {
    var a = [];
    for (var i = 0; i < v.length; i++) {
      if (v[i] && v[i].name) a.push(v[i].name + "=" + v[i].value);
    }
    return a.join("; ");
  }
  if (typeof v === "object") {
    var b = [];
    for (var k in v) if (v[k]) b.push(k + "=" + v[k]);
    return b.join("; ");
  }
  return "";
}

function panelSaved() {
  var c = "";
  try { c = String(kino.storage.get("panel.ck") || ""); } catch (e) {}
  return c;
}

function panelDrop() {
  try { kino.storage.delete("panel.ck"); } catch (e) {
    try { kino.storage.set("panel.ck", "", { ttlMs: 1000 }); } catch (e2) {}
  }
}

async function panelLogin() {
  var link = "";
  try { link = String(kino.config.get("enlace") || ""); } catch (e) {}
  var t = (link.match(/token=([^&]+)/) || [])[1];
  if (!t) return "";

  var host = panelHost();
  var cb = "https://" + host + "/auth/callback?token_hash=" +
    encodeURIComponent(t) + "&type=signup";

  try {
    await kino.browser.capture(cb, {
      match: "auth/callback",
      timeoutMs: 9000,
      headers: panelHeaders(),
    });
  } catch (e) {}

  var raw = null;
  try { raw = await kino.cookies.get("https://" + host + "/"); } catch (e) {}
  var ck = cookieStr(raw);
  if (!ck) return "";
  try { kino.storage.set("panel.ck", ck, { ttlMs: 604800000 }); } catch (e) {}
  try { kino.log("panel: sesion guardada"); } catch (e) {}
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
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) walk(o[i], d + 1);
      return;
    }
    for (var k in o) {
      if (k === "mediaId" || k === "media_id" || k === "seed") {
        if (o[k] != null && typeof o[k] !== "object") ids.push(String(o[k]));
      }
      walk(o[k], d + 1);
    }
  })(obj, 0);

  var u = "";
  for (var i = 0; i < urls.length; i++) {
    if (/\.m3u8/i.test(urls[i])) { u = urls[i]; break; }
  }
  if (!u && urls.length) u = urls[0];
  return { url: u, mediaId: ids.length ? ids[0] : "" };
}

function panelStream(url<｜begin▁of▁sentence｜># ) {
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

  var q = "?tmdbId=" + encodeURIComponent(id) +
    "&mediaType=" + (kind === "movie" ? "movie" : "tv");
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
      return null;
    }

    if (r.status === 307 || r.status === 401 || r.status === 403) {
      panelDrop();
      ck = "";
      continue;
    }
    if (!r.ok) return null;

    var body = await r.text();
    var json = null;
    try { json = JSON.parse(body); } catch (e) {}
    if (!json) return null;

    var pick = panelPick(json);
    if (pick.url) return panelStream(pick.url);

    if (pick.mediaId) {
      try {
        var sr = await kino.fetch(
          panelBase() + "/seed?mediaId=" + encodeURIComponent(pick.mediaId),
          { headers: panelHeaders({ Cookie: ck }), timeoutMs: 6000 }
        );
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

// busca el título en las fuentes y devuelve el primer video que salga
async function titleResolve(kind, id) {
  var title = "";
  try {
    var d = await tmdb(kind === "movie" ? "/movie/" + id : "/tv/" + id, { language: LANG });
    title = kind === "movie" ? d.title : d.name;
  } catch (e) {
    return null;
  }
  if (!title) return null;

  var tk = "t:" + slugify(title);
  var srcs = [];
  for (var i = 0; i < TITLE_SOURCES.length; i++) {
    if (!isDead(tk, TITLE_SOURCES[i].base)) srcs.push(TITLE_SOURCES[i]);
  }
  if (!srcs.length) return null;

  var targets = await Promise.all(srcs.map(function (cfg) {
    return titleHit(cfg, title).then(function (v) { return v; }, function () { return null; });
  }));

  for (var j = 0; j < srcs.length; j++) {
    if (!targets[j]) { markDead(tk, srcs[j].base); continue; }
    try { kino.log("titulo: " + srcs[j].base.replace(/^https?:\/\//, "")); } catch (e) {}
    var st = await byTitle(srcs[j], targets[j]);
    if (st) return st;
    markDead(tk, srcs[j].base);
  }
  return null;
}

// una por una, en el orden que el propio historial deja arriba, y para en la primera
async function sourceResolve(kind, id, season, episode) {
  var k = negKey(kind, id, season, episode);
  var t0 = nowMs();
  var left = function () { return BUDGET_MS - (nowMs() - t0); };

  var ph = null;
  try { ph = await panelResolve(kind, id, season, episode); } catch (e) { ph = null; }
  if (ph) return ph;

  var list = ordered();
  for (var i = 0; i < list.length; i++) {
    if (left() < 4000) break;
    var cfg = list[i];
    if (isDead(k, cfg.base)) continue;
    var ms = Math.min(STEP_MS, left());
    var st = await byId(cfg, kind, id, season, episode, ms);
    if (st) {
      bump(cfg.base, 1);
      try { kino.log("ok: " + cfg.base.replace(/^https?:\/\//, "")); } catch (e) {}
      return st;
    }
    bump(cfg.base, -1);
    markDead(k, cfg.base);
  }

  var tt = null;
  try { tt = await titleResolve(kind, id); } catch (e) { tt = null; }
  if (tt) return tt;

  return null;
}

// deja listo el capítulo siguiente mientras se ve el actual
export async function prepare(ref) {
  await null;
  var r = String(ref || "");
  var sm = r.match(/^s-(\d+)-(\d+)x(\d+)$/);
  if (!sm) return;
  var id = sm[1];
  var se = sm[2];
  var ep = parseInt(sm[3], 10) + 1;
  var next = "s-" + id + "-" + se + "x" + ep;
  if (PRE[next]) return;

  var st = null;
  try { st = await sourceResolve("tv", id, se, String(ep)); } catch (e) { st = null; }
  if (!st) return;
  PRE[next] = st;
  try { kino.storage.set("pre:" + next, JSON.stringify(st), { ttlMs: 1800000 }); } catch (e) {}
  try { kino.log("preparado: " + next); } catch (e) {}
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
  var missNum = 0;
  for (var i = 0; i < qw.length; i++) {
    var a = alts(qw[i]);
    var ok = false;
    for (var j = 0; j < a.length; j++) {
      if (t.indexOf("-" + a[j]) >= 0) { ok = true; break; }
    }
    if (ok) continue;
    if (NUM[qw[i]] || NUMR[qw[i]]) { missNum++; continue; }
    return false;
  }
  return qw.length > 0 && missNum <= 1;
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
    if (!r.ok) {
      try { kino.log("src " + label + " http=" + r.status); } catch (e) {}
      return [];
    }
    body = await r.text();
  } catch (e) {
    try { kino.log("src " + label + " fallo " + ((e && e.message) || e)); } catch (e2) {}
    return [];
  }
  try { kino.log("src " + label + " bytes=" + body.length); } catch (e) {}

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
            genres: [],
          });
        }
        return;
      }
      Object.keys(o).forEach(function (k) { walk(o[k], d + 1); });
    };
    walk(data, 0);
    try { kino.log("src " + label + " json items=" + out.length); } catch (e) {}
    return out;
  }

  var re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,500}?)<\/a>/gi;
  var m;
  var links = 0;
  var cand = 0;
  while ((m = re.exec(body)) !== null && out.length < 8) {
    links++;
    var href2 = m[1];
    if (href2.indexOf("http") !== 0) {
      if (href2.charAt(0) === "#" || href2.indexOf("mailto:") === 0) continue;
      href2 = cfg.base + "/" + href2.replace(/^\.?\//, "");
    }
    if (href2.indexOf(cfg.base) !== 0 || seen[href2]) continue;
    var tail = href2.slice(cfg.base.length);
    if (tail.length < 3 || /[?&](s|q|search|page|paged)=|\/(page|category|categoria|genero|tag|author)\//i.test(tail)) continue;
    cand++;

    var chunk = m[2] || "";
    var altM = chunk.match(/alt=["']([^"']+)["']/i) || chunk.match(/title=["']([^"']+)["']/i);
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
      genres: [],
    });
  }
  try { kino.log("src " + label + " links=" + links + " cand=" + cand + " items=" + out.length); } catch (e) {}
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

// ---------------- exports de catálogo ----------------

export async function home() {
  var jobs = [
    { title: "Tendencias", path: "/trending/movie/week", kind: "movie", genre: "peliculas", ref: "b-trending" },
    { title: "Películas populares", path: "/movie/popular", kind: "movie", genre: "peliculas", ref: "b-popular-movie" },
    { title: "Series populares", path: "/tv/popular", kind: "tv", genre: "series", ref: "b-popular-tv" },
    { title: "Mejor valoradas", path: "/movie/top_rated", kind: "movie", genre: "peliculas", ref: "b-top-movie" },
    { title: "Estrenos en cartelera", path: "/movie/now_playing", kind: "movie", genre: "peliculas", ref: "b-now", extra: { region: "CO" } },
  ];

  var rows = [];

  var results = await Promise.all(jobs.map(function (j) {
    var params = { language: LANG, page: 1 };
    if (j.extra) for (var k in j.extra) params[k] = j.extra[k];
    return tmdb(j.path, params).then(function (json) { return json; }, function () { return null; });
  }));

  for (var i = 0; i < jobs.length; i++) {
    var items = rowsFrom(results[i], jobs[i].kind, jobs[i].genre);
    if (items.length) {
      rows.push({
        id: "row-" + i,
        title: jobs[i].title,
        items: items,
        ref: jobs[i].ref,
        genre: jobs[i].genre,
      });
    }
  }

  try {
    var jkRows = await withTimeout(jkHome(), 9000);
    if (jkRows && jkRows.length) {
      for (var r = 0; r < jkRows.length && rows.length < 20; r++) {
        var row = jkRows[r];
        row.id = "jk-" + row.id;
        row.ref = "jk-" + row.ref;
        row.genre = "anime";
        jkTag(row.items);
        rows.push(row);
      }
    }
  } catch (e) {}

  return rows;
}

var SCACHE = {};

export async function search(query) {
  var q = "";
  if (typeof query === "string") q = query;
  else if (query && query.q) q = String(query.q);
  q = q.trim();
  if (!q) return [];

  var key = q.toLowerCase();
  var c = SCACHE[key];
  if (c && nowMs() - c.t < 120000) return c.v;

  var tmdbOut = [];
  var jkOut = [];
  var srcOut = [];

  var tmdbJob = (async function () {
    try {
      var json = await tmdb("/search/multi", { language: LANG, query: q, page: 1, include_adult: "false" });
      var list = (json && json.results) || [];
      try { kino.log("search tmdb raw=" + list.length); } catch (e0) {}
      for (var i = 0; i < list.length && tmdbOut.length < 30; i++) {
        var d = list[i];
        var mt = d.media_type || (d.first_air_date || d.name ? "tv" : "movie");
        if (mt !== "movie" && mt !== "tv") continue;
        var it = mapItem(d, mt === "movie" ? "movie" : "tv");
        if (it) tmdbOut.push(it);
      }
    } catch (e) {
      try { kino.log("search tmdb fallo " + ((e && (e.code || e.message)) || e)); } catch (e2) {}
    }
  })();

  var jobs = [
    tmdbJob,
    withTimeout(jkSearch(q).then(function (v) { jkOut = jkTag(v || []); }), 5500),
    withTimeout(searchSources(q, srcOut, {}), 5500),
  ];
  await Promise.all(jobs.map(function (p) { return p.then(function () {}, function () {}); }));

  var out = [];
  var seen = {};
  [tmdbOut, jkOut, srcOut].forEach(function (arr) {
    for (var i = 0; i < arr.length && out.length < 80; i++) {
      if (seen[arr[i].ref]) continue;
      seen[arr[i].ref] = true;
      out.push(arr[i]);
    }
  });

  try { kino.log("search q=" + key + " tmdb=" + tmdbOut.length + " jk=" + jkOut.length + " src=" + srcOut.length + " out=" + out.length); } catch (e) {}

  if (out.length) {
    SCACHE[key] = { t: nowMs(), v: out };
    var ks = Object.keys(SCACHE);
    if (ks.length > 30) delete SCACHE[ks[0]];
  }
  return out;
}

export async function browse(ref, cursor) {
  var r = String(ref || "");
  if (r.indexOf("jk-") === 0) return jkBrowse(r.slice(3), cursor);

  var page = parseInt(cursor || "1", 10);
  if (!(page > 0)) page = 1;

  var path = "";
  var kind = "movie";
  var params = { language: LANG, page: page };

  if (r === "b-trending") {
    path = "/trending/movie/week";
  } else if (r === "b-popular-movie") {
    path = "/movie/popular";
  } else if (r === "b-popular-tv") {
    path = "/tv/popular";
    kind = "tv";
  } else if (r === "b-top-movie") {
    path = "/movie/top_rated";
  } else if (r === "b-now") {
    path = "/movie/now_playing";
    params.region = "CO";
  } else {
    var m = r.match(/^g-(\d+)-(movie|tv)$/);
    if (!m) throw kino.error("invalid_request", "ref " + r);
    kind = m[2];
    path = "/discover/" + kind;
    params.with_genres = m[1];
    params.sort_by = "popularity.desc";
    params["vote_count.gte"] = "50";
  }

  var json = await tmdb(path, params);
  var items = rowsFrom(json, kind === "tv" ? "tv" : "movie", "");
  for (var i = 0; i < items.length; i++) {
    if (kind === "tv") items[i].kind = "series";
  }

  var total = (json && json.total_pages) || 0;
  var next = page < total && page < 20 ? String(page + 1) : undefined;
  return { items: items, next: next };
}

export async function episodes(ref) {
  var r = String(ref || "");
  if (r.indexOf("jk-") === 0) return jkEpisodes(r.slice(3));

  var mm = r.match(/^m-(\d+)/);
  if (mm) {
    var md = await tmdb("/movie/" + mm[1], { language: LANG });
    return {
      series: mapDetails(md, "movie"),
      episodes: [{ season: 1, number: 1, ref: "m-" + mm[1], title: md.title || "Película" }],
    };
  }

  var sm = r.match(/^s-(\d+)/);
  if (!sm) throw kino.error("invalid_request", "ref " + r);
  var id = sm[1];

  var d = await tmdb("/tv/" + id, { language: LANG });
  var series = mapDetails(d, "tv");

  var seasons = (d.seasons || []).filter(function (s) {
    return s.season_number > 0 && s.episode_count > 0;
  }).slice(0, 6);

  var parts = await Promise.all(seasons.map(function (s) {
    return tmdb("/tv/" + id + "/season/" + s.season_number, { language: LANG })
      .then(function (json) { return { s: s, json: json }; }, function () { return null; });
  }));

  var eps = [];
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    if (!p || !p.json) continue;
    var list = p.json.episodes || [];
    for (var e = 0; e < list.length; e++) {
      var ep = list[e];
      eps.push({
        season: p.s.season_number,
        number: ep.episode_number,
        ref: "s-" + id + "-" + p.s.season_number + "x" + ep.episode_number,
        title: ep.name || "Episodio " + ep.episode_number,
        overview: ep.overview || undefined,
        still: ep.still_path ? IMG + "w300" + ep.still_path : undefined,
      });
    }
  }

  return {
    series: series,
    episodes: eps,
    seasons: seasons.map(function (s) {
      return { number: s.season_number, title: s.name || "Temporada " + s.season_number };
    }),
  };
}

export async function resolve(ref) {
  var r = String(ref || "");

  if (r.indexOf("jk-") === 0) {
    var rest = r.slice(3);
    var p = rest.split("~");
    var slug = p[0];
    var num = p[1] || "1";
    var force = p[2] ? parseInt(p[2].slice(1), 10) : -1;
    if (isNaN(force)) force = -1;
    return jkResolve(slug + "/" + num, force);
  }

  // capítulo ya preparado: entra de una
  var pre = PRE[r] || null;
  if (!pre) {
    try {
      var pj = kino.storage.get("pre:" + r);
      if (pj) pre = JSON.parse(String(pj));
    } catch (e) {}
  }
  if (pre) {
    delete PRE[r];
    try { kino.storage.delete("pre:" + r); } catch (e) {}
    try { kino.log("pre: " + r); } catch (e) {}
    return pre;
  }

  if (r.indexOf("tx|") === 0) {
    var tx = r.split("|");
    var tcfg = null;
    for (var t = 0; t < TITLE_SOURCES.length; t++) {
      if (TITLE_SOURCES[t].base === tx[1]) { tcfg = TITLE_SOURCES[t]; break; }
    }
    if (tcfg) {
      var th = await byTitle(tcfg, tx[2]);
      if (th) return th;
    }
    throw kino.error("unavailable", "fuente sin media", {
      userMessage: "Esa fuente no soltó el video. Prueba con otro resultado.",
    });
  }

  var mm = r.match(/^m-(\d+)$/);
  if (mm) {
    var hit = await sourceResolve("movie", mm[1]);
    if (hit) return hit;
    return vixResolve("movie", mm[1]);
  }

  var sm = r.match(/^s-(\d+)-(\d+)x(\d+)$/);
  if (sm) {
    var hit2 = await sourceResolve("tv", sm[1], sm[2], sm[3]);
    if (hit2) return hit2;
    return vixResolve("tv", sm[1], sm[2], sm[3]);
  }

  throw kino.error("invalid_request", "ref " + r);
}

// ================= JKAnime (portado, prefijo jk) =================

const JK_BASE = "https://jkanime.bz";
const JK_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36";

function jkHdr(extra) {
  var h = {
    "User-Agent": JK_UA,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "es-ES,es;q=0.9",
    Referer: JK_BASE + "/",
  };
  if (extra) for (var k in extra) h[k] = extra[k];
  return h;
}

async function jkGet(path, referer, opts) {
  opts = opts || {};
  var retries = opts.retries != null ? opts.retries : 1;
  var timeoutMs = opts.timeoutMs != null ? opts.timeoutMs : 10000;
  var soft = !!opts.soft;
  var url = path.indexOf("http") === 0 ? path : JK_BASE + path;
  var lastStatus = 0;
  var lastErr = null;
  for (var attempt = 0; attempt <= retries; attempt++) {
    try {
      if (attempt > 0 && typeof setTimeout !== "undefined") {
        await new Promise(function (res) { setTimeout(res, 250 * attempt); });
      }
      var r = await kino.fetch(url, {
        headers: jkHdr(referer ? { Referer: referer } : null),
        timeoutMs: timeoutMs,
      });
      lastStatus = r.status;
      if (r.ok) return await r.text();
      if (r.status < 500 || r.status >= 600) break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (soft) return "";
  if (lastStatus) {
    throw kino.error("unavailable", "jk http " + lastStatus, {
      userMessage: "No se pudo cargar la página de anime. Reintenta en un momento.",
    });
  }
  throw lastErr || kino.error("unavailable", "jk network", {
    userMessage: "Error de red al cargar el anime. Reintenta.",
  });
}

function jkStrip(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function jkB64(s) {
  try {
    var t = String(s).replace(/\s/g, "");
    while (t.length % 4) t += "=";
    return atob(t);
  } catch (e) {
    return "";
  }
}

function jkAbs(u) {
  if (!u) return "";
  if (u.indexOf("//") === 0) return "https:" + u;
  if (u.indexOf("http") === 0) return u;
  if (u.charAt(0) === "/") return JK_BASE + u;
  return JK_BASE + "/" + u;
}

function jkMakeId(slug) {
  return String(slug || "x").replace(/[^A-Za-z0-9._~-]/g, "-").slice(0, 120);
}

function jkNorm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[áàâä]/g, "a")
    .replace(/[éèëê]/g, "e")
    .replace(/[íìïî]/g, "i")
    .replace(/[óòöô]/g, "o")
    .replace(/[úùûü]/g, "u")
    .replace(/ñ/g, "n")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function jkRank(items, q) {
  var nq = jkNorm(q);
  if (!nq) return items;
  var words = nq.split(" ").filter(function (w) { return w.length > 1; });
  var scored = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var nt = jkNorm(it.title);
    var ns = jkNorm(it.ref || "");
    var score = 0;
    if (nt === nq || ns === nq.replace(/\s+/g, "-")) score = 1000;
    else if (nt.indexOf(nq) === 0) score = 850;
    else if (nt.indexOf(nq) >= 0) score = 700;
    else if (ns.indexOf(nq.replace(/\s+/g, "-")) >= 0) score = 650;
    else {
      var hit = 0;
      var ordered = 0;
      var last = -1;
      for (var w = 0; w < words.length; w++) {
        var pos = nt.indexOf(words[w]);
        if (pos < 0) pos = ns.indexOf(words[w]);
        if (pos >= 0) {
          hit++;
          if (pos >= last) { ordered++; last = pos; }
        }
      }
      if (words.length) {
        score = Math.round((hit / words.length) * 500) + ordered * 40;
        if (hit < Math.ceil(words.length * 0.5) && hit < 2) score = 0;
      }
    }
    if (score > 0) scored.push({ it: it, score: score, len: nt.length });
  }
  scored.sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return a.len - b.len;
  });
  var out = [];
  for (var j = 0; j < scored.length; j++) out.push(scored[j].it);
  return out;
}

function jkPosterFor(slug) {
  if (!slug) return undefined;
  return "https://cdn.jkdesa.com/assets/images/animes/image/" + slug + ".jpg";
}

function jkTag(items) {
  if (!items) return items;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (it.ref && it.ref.indexOf("jk-") !== 0) it.ref = "jk-" + it.ref;
    if (it.id && it.id.indexOf("jk-") !== 0) it.id = "jk-" + it.id;
    it.kind = "series";
    it.genres = ["anime"];
  }
  return items;
}

function jkParseAnimeItems(html) {
  var items = [];
  var seen = {};
  var parts = html.split(/anime__item/);
  for (var i = 1; i < parts.length; i++) {
    var block = parts[i].slice(0, 2500);
    var hrefM = block.match(/href=["']https?:\/\/[^"']+\/([a-z0-9-]+)\/?["']/i);
    if (!hrefM) continue;
    var slug = hrefM[1];
    if (!slug || seen[slug]) continue;
    if (/^(buscar|directorio|dash|genero|horario|peliculas|ovas|comunidad)$/.test(slug)) continue;
    seen[slug] = true;

    var title = "";
    var h5 = block.match(/<h5[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
    if (h5) title = jkStrip(h5[1]);
    if (!title) {
      var h5b = block.match(/<h5[^>]*>([\s\S]*?)<\/h5>/i);
      if (h5b) title = jkStrip(h5b[1]);
    }
    if (!title) title = slug.replace(/-/g, " ");

    var poster = "";
    var bg = block.match(/data-setbg=["']([^"']+)["']/i);
    if (bg) poster = jkAbs(bg[1]);

    items.push({
      id: jkMakeId(slug),
      ref: slug,
      title: title,
      kind: /pelicula|movie/i.test(block) ? "movie" : "series",
      poster: poster || jkPosterFor(slug),
      genres: ["anime"],
    });
    if (items.length >= 60) break;
  }
  return items;
}

function jkParseHomeCards(html) {
  var items = [];
  var seen = {};
  var re = /custom_thumb_home">\s*<a href="https?:\/\/[^"]+\/([a-z0-9-]+)\/?"[^>]*>\s*<img\b([^>]+)>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    if (seen[slug] || /^(buscar|directorio|dash)$/.test(slug)) continue;
    seen[slug] = true;
    var imgTag = m[2] || "";
    var srcM = imgTag.match(/src=["']([^"']+)["']/i);
    var altM = imgTag.match(/alt=["']([^"']*)["']/i);
    items.push({
      id: jkMakeId(slug),
      ref: slug,
      title: altM && altM[1] ? jkStrip(altM[1]) : slug.replace(/-/g, " "),
      kind: "series",
      poster: (srcM && srcM[1]) || jkPosterFor(slug),
      genres: ["anime"],
    });
  }
  return items;
}

function jkParseLatestEpisodes(html) {
  var items = [];
  var seen = {};
  var re = /href="https?:\/\/jkanime\.bz\/([a-z0-9-]+)\/(\d+)\/?"[\s\S]{0,600}?src="(https:\/\/cdn\.jkdesa\.com[^"]+)"/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    var ep = m[2];
    var key = slug + "/" + ep;
    if (seen[key] || /^(buscar|directorio)$/.test(slug)) continue;
    seen[key] = true;
    var chunk = html.slice(Math.max(0, m.index - 150), m.index + 650);
    var title = "";
    var t = chunk.match(/<(?:h5|h6)[^>]*>([\s\S]*?)<\/(?:h5|h6)>/i);
    if (t) title = jkStrip(t[1]);
    if (!title || title.length < 2) title = slug.replace(/-/g, " ");
    if (!/\bep(isodio)?\s*\d+/i.test(title)) title = title + " — Ep " + ep;
    items.push({
      id: jkMakeId(slug + "-ep" + ep),
      ref: slug,
      title: title,
      kind: "series",
      poster: jkPosterFor(slug),
      backdrop: m[3] || jkPosterFor(slug),
      quality: "Ep " + ep,
      genres: ["anime"],
    });
    if (items.length >= 36) break;
  }
  return items;
}

async function jkHome() {
  var rows = [];
  var html = await jkGet("/");

  var latest = jkParseLatestEpisodes(html);
  if (latest.length) {
    rows.push({
      id: "episodios-recientes",
      title: "Episodios recientes",
      items: latest.slice(0, 30),
      ref: "dir-ultimos",
      genre: "anime",
    });
  }

  var aire = [];
  try {
    var html2 = await jkGet("/directorio/?filtro=fecha&tipo=TV&estado=1&fecha=none&temporada=none&orden=desc");
    aire = jkParseAnimeItems(html2);
    if (aire.length === 0) aire = jkParseHomeCards(html2);
  } catch (e) {}
  for (var k = 0; k < aire.length; k++) {
    if (!aire[k].poster) aire[k].poster = jkPosterFor(aire[k].ref);
  }
  if (aire.length) {
    rows.push({
      id: "en-emision",
      title: "En emisión",
      items: aire.slice(0, 30),
      ref: "dir-emision",
      genre: "anime",
    });
  }

  return rows;
}

async function jkSearch(q) {
  var variants = [q];
  var parts = q.split(/\s+/).filter(function (w) { return w.length > 2; });
  if (parts.length > 2) variants.push(parts.slice(0, 3).join(" "));
  if (parts.length > 1) variants.push(parts[0]);

  var uniq = [];
  var dup = {};
  for (var v = 0; v < variants.length; v++) {
    var term = variants[v];
    if (!term || dup[term.toLowerCase()]) continue;
    dup[term.toLowerCase()] = true;
    uniq.push(term);
  }

  var batches = await Promise.all(uniq.map(function (term) {
    return jkGet("/buscar/?q=" + encodeURIComponent(term), null, { retries: 0, timeoutMs: 5000 }).then(function (html) {
      var b = jkParseAnimeItems(html);
      return b.length ? b : jkParseHomeCards(html);
    }, function () { return []; });
  }));

  var seen = {};
  var all = [];
  for (var b = 0; b < batches.length; b++) {
    for (var i = 0; i < batches[b].length; i++) {
      var it = batches[b][i];
      if (seen[it.ref]) continue;
      seen[it.ref] = true;
      all.push(it);
    }
  }
  all = jkRank(all, q);
  if (all.length > 60) all = all.slice(0, 60);
  return all;
}

async function jkBrowse(ref, cursor) {
  var page = parseInt(cursor || "1", 10);
  if (!(page > 0)) page = 1;

  var path = "";
  if (ref === "dir-ultimos") path = "/directorio/?filtro=fecha&orden=desc";
  else if (ref === "dir-emision") path = "/directorio/?tipo=TV&estado=1&orden=desc";
  else if (ref.indexOf("g-") === 0) path = "/directorio/?genero=" + ref.slice(2);
  else path = "/directorio/";

  if (page > 1) path += (path.indexOf("?") >= 0 ? "&" : "?") + "p=" + page;

  var html = await jkGet(path);
  var items = jkParseAnimeItems(html);
  if (items.length === 0) items = jkParseHomeCards(html);

  return { items: jkTag(items), next: items.length >= 20 && page < 10 ? String(page + 1) : undefined };
}

async function jkEpisodes(slug) {
  var clean = String(slug || "").replace(/^jk-/, "").replace(/\/.*$/, "");
  var html = await jkGet("/" + clean + "/");

  var titleM = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<title>([\s\S]*?)<\/title>/i);
  var title = titleM ? jkStrip(titleM[1]).replace(/\s*\|\s*JKAnime.*$/i, "") : clean.replace(/-/g, " ");

  var eps = [];
  var seen = {};
  var re = new RegExp("/" + clean.replace(/[-]/g, "\\-") + "/(\\d+)/?[\"']", "gi");
  var m;
  while ((m = re.exec(html)) !== null) {
    var n = parseInt(m[1], 10);
    if (!n || seen[n]) continue;
    seen[n] = true;
    eps.push({
      season: 1,
      number: n,
      ref: "jk-" + clean + "~" + n,
      title: "Episodio " + n,
    });
  }
  eps.sort(function (a, b) { return a.number - b.number; });

  var posterM = html.match(/data-setbg=["']([^"']+)["']/i) || html.match(/og:image["']\s+content=["']([^"']+)["']/i);

  return {
    series: {
      title: title,
      kind: "series",
      poster: posterM ? jkAbs(posterM[1]) : jkPosterFor(clean),
      genres: ["anime"],
    },
    episodes: eps,
    seasons: [{ number: 1, title: "Temporada 1" }],
  };
}

function jkLabelOf(name) {
  if (/mp4upload/.test(name)) return "Mp4Upload";
  if (/streamwish|sfastwish/.test(name)) return "StreamWish";
  if (/voe/.test(name)) return "VOE";
  if (/mixdrop|mxdrop/.test(name)) return "MixDrop";
  if (/filemoon|bysekoze/.test(name)) return "Filemoon";
  if (/streamtape/.test(name)) return "Streamtape";
  if (/vidhide/.test(name)) return "Vidhide";
  if (/dood/.test(name)) return "Doodstream";
  if (/jkplayer|jkanime/.test(name)) return "JKPlayer";
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : "Servidor";
}

function jkCleanMediaUrl(u) {
  if (!u) return "";
  u = u.replace(/\\\//g, "/").replace(/\\u0026/g, "&").replace(/&amp;/g, "&").replace(/\\/g, "").trim();
  return u.replace(/^["']|["']$/g, "");
}

function jkIsVideoUrl(u) {
  if (!u || u.indexOf("http") !== 0) return false;
  if (/\.(js|css|woff2?|ttf|svg|png|jpe?g|gif|webp|ico)(\?|$)/i.test(u)) return false;
  if (/google|facebook|adservice|doubleclick|gtag|yandex/i.test(u)) return false;
  if (/\.m3u8([?#]|$)/i.test(u)) return true;
  if (/\.mp4([?#]|$)/i.test(u)) return true;
  if (/\/get_video\?/i.test(u)) return true;
  if (/\/hls[23]?\//i.test(u) && /master\.(m3u8|txt)/i.test(u)) return true;
  return false;
}

function jkFindMediaInBody(body) {
  if (!body) return null;
  var re = /(https?:\/\/[^"'\s\\]+?\.(?:m3u8|mp4)[^"'\s\\]*)/gi;
  var m;
  while ((m = re.exec(body)) !== null) {
    var u = jkCleanMediaUrl(m[1]);
    if (jkIsVideoUrl(u)) return u;
  }
  var jk = body.match(/jkplayer\/[^"'\s]*\?[^"'\s]*/i);
  if (jk) return jkAbs(jk[0]);
  return null;
}

async function jkServers(path) {
  var html = await jkGet(path);
  var servers = [];
  var seen = {};

  var re = /<a\b[^>]*data-player=["']([^"']+)["'][^>]*>([\s\S]{0,80}?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var url = jkAbs(jkCleanMediaUrl(m[1]));
    if (!url || seen[url]) continue;
    seen[url] = true;
    var name = jkStrip(m[2]) || "Servidor";
    servers.push({ url: url, name: name, label: jkLabelOf(name.toLowerCase()), priority: /jkplayer|jkanime/i.test(url) ? 1 : 5 });
  }

  if (!servers.length) {
    var re2 = /data-video=["']([^"']+)["']/gi;
    while ((m = re2.exec(html)) !== null) {
      var u2 = jkAbs(jkCleanMediaUrl(m[1]));
      if (!u2 || seen[u2]) continue;
      seen[u2] = true;
      servers.push({ url: u2, name: "JKPlayer", label: "JKPlayer", priority: 1 });
    }
  }

  servers.sort(function (a, b) { return (a.priority || 99) - (b.priority || 99); });
  return servers;
}

async function jkResolveServer(server, pageReferer) {
  var url = server.url;

  if (/\.(m3u8|mp4)(\?|$)/i.test(url) || /\/get_video\?/i.test(url)) {
    return {
      url: url,
      mime: /\.m3u8/i.test(url) ? "application/vnd.apple.mpegurl" : "video/mp4",
      label: server.label,
      headers: { Referer: pageReferer || JK_BASE + "/", "User-Agent": JK_UA },
    };
  }

  var body = await jkGet(url, pageReferer, {
    retries: /jkanime|jkplayer/i.test(url) ? 1 : 0,
    timeoutMs: 8000,
    soft: true,
  });
  if (!body) return null;

  var media = jkFindMediaInBody(body);
  if (!media) return null;

  return {
    url: media,
    mime: /\.m3u8/i.test(media) ? "application/vnd.apple.mpegurl" : "video/mp4",
    label: server.label,
    headers: { Referer: url, "User-Agent": JK_UA },
  };
}

async function jkResolve(path, force) {
  var servers = [];
  try {
    servers = await jkServers(path);
  } catch (e) {
    throw kino.error("unavailable", "jk pagina: " + ((e && e.message) || "error"), {
      userMessage: "No pude abrir el capítulo. Reintenta.",
    });
  }

  if (!servers.length) {
    throw kino.error("not_found", "jk sin servidores", {
      userMessage: "Ese capítulo no tiene servidores. Prueba otro.",
    });
  }

  var pageReferer = JK_BASE + "/" + path;
  var order = servers.slice();
  if (force >= 0 && force < servers.length) {
    var pref = servers[force];
    order = [pref].concat(servers.filter(function (s) { return s !== pref; }));
  }

  for (var i = 0; i < order.length; i++) {
    var s = null;
    try {
      s = await jkResolveServer(order[i], pageReferer);
    } catch (e) {
      s = null;
    }
    if (s && s.url) return s;
  }

  throw kino.error("unavailable", "jk sin media", {
    userMessage: "Ningún servidor soltó el video. Prueba otro capítulo.",
  });
}