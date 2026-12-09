/// <reference path="./kino.d.ts" />

const IMG = "https://image.tmdb.org/t/p/";
const VIX = "https://vixsrc.to";
const VIX_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";

const GENRES = {
  28: "accion", 12: "aventura", 16: "animacion", 35: "comedia", 80: "crimen",
  99: "documental", 18: "drama", 10751: "familia", 14: "fantasia", 36: "historia",
  27: "terror", 10402: "musica", 9648: "misterio", 10749: "romance",
  878: "ciencia-ficcion", 10770: "tv", 53: "suspenso", 10752: "guerra", 37: "western",
};

async function tmdb(path, params) {
  if (typeof kino.tmdb !== "function") {
    throw kino.error("unavailable", "kino sin kino.tmdb", {
      userMessage: "Tu versión de Kino no trae el catálogo. Actualiza la app.",
    });
  }
  return kino.tmdb(path, params);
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
  if (!title) return null;
  var year = String((kind === "movie" ? d.release_date : d.first_air_date) || "").slice(0, 4);
  return {
    id: (kind === "movie" ? "m-" : "s-") + d.id,
    ref: (kind === "movie" ? "m-" : "s-") + d.id,
    title: title,
    kind: kind,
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

function rowsFrom(json, kind) {
  var out = [];
  var list = (json && json.results) || [];
  for (var i = 0; i < list.length && out.length < 20; i++) {
    var it = mapItem(list[i], kind);
    if (it) out.push(it);
  }
  return out;
}

// ---------------- vixsrc ----------------

function vixRef() {
  return {
    Referer: VIX + "/",
    "User-Agent": VIX_UA,
    Accept: "*/*",
    "Accept-Language": "es-CO,es;q=0.9,en;q=0.8",
  };
}

function vixPlay() {
  return { "User-Agent": VIX_UA, Referer: VIX + "/" };
}

function vixPath(kind, id, season, episode) {
  return kind === "movie"
    ? "/embed/movie/" + id
    : "/embed/tv/" + id + "/" + season + "/" + episode;
}

async function vixApi(kind, id, season, episode) {
  var url = kind === "movie"
    ? VIX + "/api/movie/" + id
    : VIX + "/api/tv/" + id + "/" + season + "/" + episode;

  var status = 0;
  for (var i = 0; i < 3; i++) {
    try {
      var r = await kino.fetch(url, { headers: vixRef(), timeoutMs: 12000 });
      status = r.status;
      if (r.ok) {
        var json = await r.json();
        var src = json && json.src;
        if (src) return { src: src, status: 200 };
      }
      if (status === 403) return { src: null, status: 403 };
    } catch (e) {}
  }
  return { src: null, status: status };
}

async function vixResolve(kind, id, season, episode) {
  var api = await vixApi(kind, id, season, episode);

  var embed = null;
  if (api.src) embed = api.src.indexOf("http") === 0 ? api.src : VIX + api.src;

  var target = embed;
  if (!target) {
    var probe = VIX + vixPath(kind, id, season, episode);
    var pr = 0;
    try {
      var r2 = await kino.fetch(probe, { headers: vixRef(), timeoutMs: 12000 });
      pr = r2.status;
    } catch (e) {}
    if (pr === 404 && api.status === 404) {
      throw kino.error("not_found", "vixsrc 404 api+embed", {
        userMessage: "Ese título no está en el servidor. Prueba con otro.",
      });
    }
    target = probe;
  }

  var cap = null;
  try {
    cap = await kino.browser.capture(target, {
      match: "playlist",
      timeoutMs: 25000,
      headers: vixRef(),
    });
  } catch (e) {
    throw kino.error("unavailable", "captura: " + ((e && e.message) || "sin media"), {
      userMessage: api.status === 403
        ? "El servidor bloqueó la petición. Apaga la VPN y reintenta."
        : "No pude sacar el video. Reintenta en un momento.",
    });
  }

  var media = (cap && cap.media) || [];
  var best = null;
  for (var i = 0; i < media.length; i++) {
    var u = media[i].url || "";
    if (/\/playlist\/|\.m3u8(\?|$)/i.test(u)) { best = media[i]; break; }
  }
  if (!best && media.length) best = media[0];
  if (!best || !best.url) {
    throw kino.error("unavailable", "captura sin media util", {
      userMessage: "El servidor no entregó video utilizable. Prueba otro título.",
    });
  }

  var headers = vixPlay();
  if (best.headers) {
    for (var k in best.headers) if (best.headers[k]) headers[k] = best.headers[k];
  }

  return {
    url: best.url,
    mime: "application/vnd.apple.mpegurl",
    headers: headers,
  };
}

// ---------------- fuentes ----------------

const EMB_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36";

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
  var best = null;
  for (var i = 0; i < media.length; i++) {
    var u = media[i].url || "";
    if (/\.m3u8(\?|$)/i.test(u)) { best = media[i]; break; }
  }
  if (!best) {
    for (var j = 0; j < media.length; j++) {
      var v = media[j].url || "";
      if (/\.mp4(\?|$)/i.test(v)) { best = media[j]; break; }
    }
  }
  if (!best || !best.url) return null;
  return best;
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

async function byId(cfg, kind, id, season, episode) {
  var path = kind === "movie"
    ? cfg.movie.replace("{id}", id)
    : cfg.tv.replace("{id}", id).replace("{s}", season).replace("{e}", episode);
  var ref = cfg.base + "/";
  var cap = null;
  try {
    cap = await kino.browser.capture(cfg.base + path, {
      match: "m3u8",
      timeoutMs: 11000,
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
    .replace(/[áàäâ]/g, "a")
    .replace(/[éèëê]/g, "e")
    .replace(/[íìïî]/g, "i")
    .replace(/[óòöô]/g, "o")
    .replace(/[úùüû]/g, "u")
    .replace(/ñ/g, "n")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

async function byTitle(cfg, title) {
  var slug = slugify(title);
  if (!slug) return null;

  var searchUrl = cfg.base + cfg.search.replace("{q}", encodeURIComponent(title));
  var ref = cfg.base + "/";
  var html = "";
  try {
    var r = await kino.fetch(searchUrl, { headers: embHeaders(ref), timeoutMs: 9000 });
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
  if (!target) return null;

  var cap = null;
  try {
    cap = await kino.browser.capture(target, {
      match: "m3u8",
      timeoutMs: 11000,
      headers: embHeaders(ref),
    });
  } catch (e) {
    return null;
  }
  var best = pickMedia(cap);
  if (!best) return null;
  return streamOf(best, target);
}

function firstOf(tasks) {
  return new Promise(function (resolve) {
    var done = 0;
    var settled = false;
    if (!tasks.length) { resolve(null); return; }
    for (var i = 0; i < tasks.length; i++) {
      tasks[i].then(function (s) {
        if (!settled && s && s.url) {
          settled = true;
          resolve(s);
          return;
        }
        done++;
        if (done === tasks.length && !settled) {
          settled = true;
          resolve(null);
        }
      }, function () {
        done++;
        if (done === tasks.length && !settled) {
          settled = true;
          resolve(null);
        }
      });
    }
  });
}

async function waveResolve(list, fn) {
  var waves = [list.slice(0, 4), list.slice(4, 8), list.slice(8)];
  for (var w = 0; w < waves.length; w++) {
    if (!waves[w].length) continue;
    var hit = await firstOf(waves[w].map(fn));
    if (hit) return hit;
  }
  return null;
}

async function sourceResolve(kind, id, season, episode) {
  var byIdHit = await waveResolve(ID_SOURCES, function (cfg) {
    return byId(cfg, kind, id, season, episode);
  });
  if (byIdHit) return byIdHit;

  var title = "";
  try {
    var d = await tmdb(kind === "movie" ? "/movie/" + id : "/tv/" + id, { language: "es-CO" });
    title = kind === "movie" ? d.title : d.name;
  } catch (e) {}

  if (title) {
    var byTitleHit = await waveResolve(TITLE_SOURCES, function (cfg) {
      return byTitle(cfg, title);
    });
    if (byTitleHit) return byTitleHit;
  }

  return null;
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
    var params = { language: "es-CO", page: 1 };
    if (j.extra) for (var k in j.extra) params[k] = j.extra[k];
    return tmdb(j.path, params).then(function (json) { return json; }, function () { return null; });
  }));

  for (var i = 0; i < jobs.length; i++) {
    var items = rowsFrom(results[i], jobs[i].kind);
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
    var jkRows = await jkHome();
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

export async function search(query) {
  var q = "";
  if (typeof query === "string") q = query;
  else if (query && query.q) q = String(query.q);
  q = q.trim();
  if (!q) return [];

  var out = [];
  var seen = {};

  try {
    var json = await tmdb("/search/multi", { language: "es-CO", query: q, page: 1, include_adult: "false" });
    var list = (json && json.results) || [];
    for (var i = 0; i < list.length && out.length < 30; i++) {
      var d = list[i];
      if (d.media_type !== "movie" && d.media_type !== "tv") continue;
      var it = mapItem(d, d.media_type === "movie" ? "movie" : "tv");
      if (!it || seen[it.ref]) continue;
      seen[it.ref] = true;
      out.push(it);
    }
  } catch (e) {}

  try {
    var jk = await jkSearch(q);
    if (jk && jk.length) {
      jkTag(jk);
      for (var j = 0; j < jk.length && out.length < 45; j++) {
        if (seen[jk[j].ref]) continue;
        seen[jk[j].ref] = true;
        out.push(jk[j]);
      }
    }
  } catch (e) {}

  return out;
}

export async function browse(ref, cursor) {
  var r = String(ref || "");
  if (r.indexOf("jk-") === 0) return jkBrowse(r.slice(3));

  var page = parseInt(cursor || "1", 10);
  if (!(page > 0)) page = 1;

  var path = "";
  var kind = "movie";
  var params = { language: "es-CO", page: page };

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
  var items = rowsFrom(json, kind === "tv" ? "tv" : "movie");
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
    var md = await tmdb("/movie/" + mm[1], { language: "es-CO" });
    return {
      series: mapDetails(md, "movie"),
      episodes: [{ season: 1, number: 1, ref: "m-" + mm[1], title: md.title || "Película" }],
    };
  }

  var sm = r.match(/^s-(\d+)/);
  if (!sm) throw kino.error("invalid_request", "ref " + r);
  var id = sm[1];

  var d = await tmdb("/tv/" + id, { language: "es-CO" });
  var series = mapDetails(d, "tv");

  var seasons = (d.seasons || []).filter(function (s) {
    return s.season_number > 0 && s.episode_count > 0;
  }).slice(0, 6);

  var parts = await Promise.all(seasons.map(function (s) {
    return tmdb("/tv/" + id + "/season/" + s.season_number, { language: "es-CO" })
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
    .replace(/[áàäâ]/g, "a")
    .replace(/[éèëê]/g, "e")
    .replace(/[íìïî]/g, "i")
    .replace(/[óòöô]/g, "o")
    .replace(/[úùüû]/g, "u")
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
      kind: "series",
      poster: poster || jkPosterFor(slug),
      genres: ["anime"],
    });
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
    var poster = (srcM && srcM[1]) || jkPosterFor(slug);
    var title = altM ? jkStrip(altM[1]) : "";
    if (!title) {
      var after = html.slice(m.index, m.index + 800);
      var t = after.match(/card-title[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i);
      if (t) title = jkStrip(t[1]);
    }
    if (!title) title = slug.replace(/-/g, " ");
    items.push({
      id: jkMakeId(slug),
      ref: slug,
      title: title,
      kind: "series",
      poster: poster,
      genres: ["anime"],
    });
  }
  if (items.length === 0) {
    var re2 = /<h5[^>]*class="[^"]*card-title[^"]*"[^>]*>\s*<a[^>]+href=["']https?:\/\/[^"']+\/([a-z0-9-]+)\/?"[^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = re2.exec(html)) !== null) {
      var slug2 = m[1];
      if (seen[slug2]) continue;
      seen[slug2] = true;
      items.push({
        id: jkMakeId(slug2),
        ref: slug2,
        title: jkStrip(m[2]),
        kind: "series",
        poster: jkPosterFor(slug2),
        genres: ["anime"],
      });
    }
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
    var thumb = m[3];
    var chunk = html.slice(Math.max(0, m.index - 150), m.index + 650);
    var title = "";
    var t = chunk.match(/<(?:h5|h6)[^>]*>([\s\S]*?)<\/(?:h5|h6)>/i);
    if (t) title = jkStrip(t[1]);
    if (!title || title.length < 2) {
      var t2 = chunk.match(/alt=["']([^"']+)["']/i);
      if (t2) title = jkStrip(t2[1]);
    }
    if (!title || title.length < 2) title = slug.replace(/-/g, " ");
    if (!/\bep(isodio)?\s*\d+/i.test(title) && !new RegExp("\\b" + ep + "\\b").test(title)) {
      title = title + " — Ep " + ep;
    }
    items.push({
      id: jkMakeId(slug + "-ep" + ep),
      ref: slug,
      title: title,
      kind: "series",
      poster: jkPosterFor(slug),
      backdrop: thumb || jkPosterFor(slug),
      quality: "Ep " + ep,
      genres: ["anime"],
    });
    if (items.length >= 36) break;
  }
  return items;
}

function jkParseHero(html) {
  var items = [];
  var seen = {};
  var re = /data-setbg="(https:\/\/cdn\.jkdesa\.com[^"]+)"[\s\S]{0,1200}?href="https?:\/\/jkanime\.bz\/([a-z0-9-]+)\/?"/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var poster = m[1];
    var slug = m[2];
    if (seen[slug] || /^(buscar|directorio|dash)$/.test(slug)) continue;
    seen[slug] = true;
    var chunk = html.slice(m.index, m.index + 1200);
    var title = "";
    var t = chunk.match(/<h2[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i);
    if (!t) t = chunk.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    if (t) title = jkStrip(t[1]);
    if (!title) title = slug.replace(/-/g, " ");
    items.push({
      id: jkMakeId(slug),
      ref: slug,
      title: title,
      kind: "series",
      poster: poster,
      genres: ["anime"],
    });
    if (items.length >= 12) break;
  }
  return items;
}

function jkParseServers(html) {
  var servers = [];

  var ums = html.match(/https?:\/\/[^"'\s]*jkplayer\/um\?[^"'\s]+/gi) || [];
  var umvs = html.match(/https?:\/\/[^"'\s]*jkplayer\/umv\?[^"'\s]+/gi) || [];
  for (var i = 0; i < ums.length; i++) {
    servers.push({ name: "desu", url: ums[i].replace(/&amp;/g, "&"), label: "Desu", priority: 8 });
  }
  for (var j = 0; j < umvs.length; j++) {
    servers.push({ name: "nozomi", url: umvs[j].replace(/&amp;/g, "&"), label: "Nozomi", priority: 7 });
  }

  var jks = html.match(/https?:\/\/[^"'\s]*jkplayer\/jk\?[^"'\s]+/gi) || [];
  for (var fi = 0; fi < jks.length; fi++) {
    servers.push({ name: "fenix", url: jks[fi].replace(/&amp;/g, "&"), label: "Fenix", priority: 9 });
  }

  var m = html.match(/var\s+servers\s*=\s*(\[[\s\S]*?\]);/);
  if (m) {
    try {
      var arr = JSON.parse(m[1]);
      for (var k = 0; k < arr.length; k++) {
        var s = arr[k];
        var url = s.remote || "";
        if (url && url.indexOf("http") !== 0) url = jkB64(url).replace(/\n/g, "").trim();
        if (!url || url.indexOf("http") !== 0) continue;
        var name = String(s.server || "server").toLowerCase();
        if (/mega|mediafire/.test(name)) continue;
        var priority = 50;
        if (/mp4upload/.test(name)) priority = 1;
        else if (/vidhide/.test(name)) priority = 2;
        else if (/mixdrop|mxdrop/.test(name)) priority = 3;
        else if (/streamtape/.test(name)) priority = 4;
        else if (/streamwish|sfastwish|hgcloud/.test(name)) priority = 12;
        else if (/voe/.test(name)) priority = 15;
        else if (/filemoon|bysekoze/.test(name)) priority = 18;
        else if (/dood/.test(name)) priority = 10;
        if (/dood|dsvplay/.test(name) || /dsvplay\.com|d-s\.io|dood\./i.test(url)) {
          url = url
            .replace(/https?:\/\/dsvplay\.com/i, "https://d-s.io")
            .replace(/https?:\/\/doodstream\.com/i, "https://d-s.io")
            .replace(/https?:\/\/dood\.watch/i, "https://d-s.io");
        }
        servers.push({ name: name, url: url, label: jkLabelOf(name), priority: priority });
      }
    } catch (e) {}
  }

  servers.sort(function (a, b) { return (a.priority || 99) - (b.priority || 99); });

  var seen = {};
  var out = [];
  for (var n = 0; n < servers.length; n++) {
    if (seen[servers[n].url]) continue;
    seen[servers[n].url] = true;
    out.push(servers[n]);
  }
  return out;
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
  if (/desu/.test(name)) return "Desu";
  if (/nozomi/.test(name)) return "Nozomi";
  if (/fenix/.test(name)) return "Fenix";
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

function jkUnpackPacker(text) {
  if (!text) return "";
  var m = text.match(/}\('(.*)',(\d+),(\d+),'(.*)'\.split\('\|'\)/s);
  if (!m) m = text.match(/}\("(.*)",(\d+),(\d+),"(.*)"\.split\("\|"\)/s);
  if (!m) return "";
  var payload = m[1];
  var radix = parseInt(m[2], 10);
  var keywords = m[4].split("|");
  var alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  function toIdx(token) {
    if (radix <= 36) {
      var n = parseInt(token, radix);
      return isNaN(n) ? -1 : n;
    }
    var idx = 0;
    for (var i = 0; i < token.length; i++) {
      var p = alphabet.indexOf(token.charAt(i));
      if (p < 0) return -1;
      idx = idx * radix + p;
    }
    return idx;
  }
  return payload.replace(/\b\w+\b/g, function (tok) {
    var i = toIdx(tok);
    if (i >= 0 && i < keywords.length && keywords[i]) return keywords[i];
    return tok;
  });
}

function jkFindMediaInBody(body) {
  if (!body) return null;
  var patterns = [
    /(https?:\/\/[^"'\s\\<>]+\.m3u8[^"'\s\\<>]*)/i,
    /(https?:\/\/[^"'\s\\<>]+:[0-9]+\/[^"'\s\\<>]+\.mp4[^"'\s\\<>]*)/i,
    /(https?:\/\/[^"'\s\\<>]+\.mp4[^"'\s\\<>]*)/i,
    /src:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i,
    /file:\s*["'](https?:\/\/[^"']+\.(?:mp4|m3u8)[^"']*)["']/i,
    /url:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i,
    /url:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i,
    /video:\s*\{\s*url:\s*["'](https?:\/\/[^"']+)["']/i,
    /["']src["']\s*:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i,
    /player\.src\(\s*\{\s*type:\s*["'][^"']+["']\s*,\s*src:\s*["'](https?:\/\/[^"']+)["']/i,
    /<source[^>]+src=["'](https?:\/\/[^"']+)["']/i,
  ];
  for (var i = 0; i < patterns.length; i++) {
    var mm = body.match(patterns[i]);
    if (mm) {
      var u = jkCleanMediaUrl(mm[1]);
      if (jkIsVideoUrl(u)) return u;
    }
  }
  var atobs = body.match(/atob\s*\(\s*['"]([A-Za-z0-9+/=\s]+)['"]\s*\)/g) || [];
  for (var j = 0; j < atobs.length; j++) {
    var m64 = atobs[j].match(/atob\s*\(\s*['"]([A-Za-z0-9+/=\s]+)['"]\s*\)/);
    if (!m64) continue;
    var decoded = jkB64(m64[1]);
    if (!decoded) continue;
    var mu = decoded.match(/(https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4)[^\s"'<>]*)/i);
    if (mu) {
      var u2 = jkCleanMediaUrl(mu[1]);
      if (jkIsVideoUrl(u2)) return u2;
    }
  }
  return null;
}

function jkExtractFromPackedLinks(body) {
  if (!body || body.indexOf("eval(function") < 0) return null;
  var scripts = body.match(/<script[^>]*>([\s\S]*?)<\/script>/gi) || [];
  var chunks = scripts.length ? scripts : [body];
  for (var i = 0; i < chunks.length; i++) {
    if (chunks[i].indexOf("eval(function") < 0) continue;
    var un = jkUnpackPacker(chunks[i]);
    if (!un) continue;
    var lm = un.match(/"hls[0-9]"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i);
    if (!lm) lm = un.match(/hls[0-9]\s*:\s*["'](https?:[^"']+)["']/i);
    if (lm) {
      var u = jkCleanMediaUrl(lm[1]);
      if (jkIsVideoUrl(u) || /\.txt([?#]|$)/i.test(u)) return u.replace(/master\.txt/i, "master.m3u8");
    }
    var direct = jkFindMediaInBody(un);
    if (direct) return direct;
  }
  return null;
}

function jkExtractMixdrop(body) {
  if (!body) return null;
  var scripts = body.match(/<script[^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (var i = 0; i < scripts.length; i++) {
    var s = scripts[i];
    if (s.indexOf("MDCore") < 0 && s.indexOf("eval(function") < 0) continue;
    var un = s.indexOf("eval(function") >= 0 ? jkUnpackPacker(s) : s;
    if (!un) un = s;
    var m = un.match(/MDCore\.wurl\s*=\s*["']([^"']+)["']/i) || un.match(/wurl\s*=\s*["']([^"']+\.mp4[^"']*)["']/i);
    if (m) {
      var u = m[1].replace(/&amp;/g, "&").trim();
      if (u.indexOf("//") === 0) u = "https:" + u;
      if (jkIsVideoUrl(u)) return u;
    }
  }
  return jkExtractFromPackedLinks(body);
}

function jkExtractStreamtape(body) {
  if (!body) return null;
  var candidates = [];
  var re = /getElementById\(['"](robotlink|botlink|ideoolink)['"]\)\.innerHTML\s*=\s*['"]([^'"]*)['"]\s*\+\s*(?:''\s*\+\s*)?\(?['"]([^"']+)['"]\)?\.substring\((\d+)\)(?:\.substring\((\d+)\))?/gi;
  var m;
  while ((m = re.exec(body)) !== null) {
    var which = (m[1] || "").toLowerCase();
    var prefix = m[2] || "";
    var payload = m[3] || "";
    var a = parseInt(m[4], 10) || 0;
    var rest = payload.substring(a);
    if (m[5] != null) rest = rest.substring(parseInt(m[5], 10));
    var path = (prefix + rest).replace(/&amp;/g, "&");
    if (path.indexOf("//") === 0) path = "https:" + path;
    else if (path.indexOf("http") !== 0) {
      if (path.indexOf("/streamtape.com") === 0) path = "https://" + path.slice(1);
      else if (path.charAt(0) === "/") path = "https://streamtape.com" + path;
      else path = "https://streamtape.com/" + path;
    }
    path = path.replace(/^https:\/streamtape\.com/, "https://streamtape.com");
    if (!/get_video\?/i.test(path)) continue;
    if (path.indexOf("stream=") < 0) path += (path.indexOf("?") >= 0 ? "&" : "?") + "stream=1";
    var score = 0;
    if (which === "robotlink") score += 10;
    else if (which === "botlink") score += 5;
    if (/get_video\?id=/i.test(path)) score += 10;
    if (/get_video\?idb=/i.test(path)) score -= 20;
    candidates.push({ path: path, score: score });
  }
  candidates.sort(function (a, b) { return b.score - a.score; });
  if (candidates.length && candidates[0].score > 0) return candidates[0].path;

  var g = body.match(/\/get_video\?id=([a-zA-Z0-9]+)&expires=(\d+)&ip=([^&"'<>\s]+)&token=([a-zA-Z0-9]+)/);
  if (g) {
    return "https://streamtape.com/get_video?id=" + g[1] + "&expires=" + g[2] +
      "&ip=" + g[3] + "&token=" + g[4] + "&stream=1";
  }
  return null;
}

function jkExtractMp4upload(body) {
  if (!body) return null;
  var m = body.match(/player\.src\(\s*\{[\s\S]*?src:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i) ||
    body.match(/src:\s*["'](https?:\/\/[^"']*mp4upload\.com[^"']+\.mp4[^"']*)["']/i) ||
    body.match(/src:\s*["'](https?:\/\/a\d*\.mp4upload\.com[^"']+)["']/i);
  if (m) {
    var u = jkCleanMediaUrl(m[1]);
    if (jkIsVideoUrl(u)) return u;
  }
  return jkFindMediaInBody(body);
}

function jkExtractDoodstream(body, pageUrl) {
  if (!body) return null;
  var m = body.match(/(\/pass_md5\/[^"'\s]+)/i);
  if (m) {
    var base = "https://d-s.io";
    try {
      if (pageUrl && pageUrl.indexOf("http") === 0) {
        var u = pageUrl.match(/^(https?:\/\/[^\/]+)/);
        if (u) base = u[1];
      }
    } catch (e) {}
    return { pass: base + m[1], base: base };
  }
  var direct = body.match(/(https?:\/\/[^"'\s]+\/[^"'\s]*\.mp4[^"'\s]*)/i);
  if (direct && jkIsVideoUrl(direct[1])) return direct[1];
  return null;
}

async function jkResolveServer(server, pageReferer) {
  var url = server.url;
  var name = String(server.name || "").toLowerCase();

  if (/\.(m3u8|mp4)(\?|$)/i.test(url) || /\/get_video\?/i.test(url)) {
    return {
      url: url,
      mime: /\.m3u8/i.test(url) ? "application/vnd.apple.mpegurl" : "video/mp4",
      label: server.label,
      headers: { Referer: pageReferer || JK_BASE + "/", "User-Agent": JK_UA },
    };
  }

  var isJk = /jkanime\.|jkplayer\//i.test(url);
  var isDood = /dood|dsvplay|d-s\.io/i.test(name + url);
  var body = await jkGet(url, pageReferer, {
    retries: isJk ? 1 : 0,
    timeoutMs: isJk ? 7000 : 8000,
    soft: true,
  });
  if (!body) return null;

  var media = null;
  if (/mp4upload/.test(name) || /mp4upload\.com/i.test(url)) {
    media = jkExtractMp4upload(body);
  } else if (/mixdrop|mxdrop/.test(name) || /mixdrop\.|mxcontent\.|mdbek/i.test(url)) {
    media = jkExtractMixdrop(body);
  } else if (/streamtape/.test(name) || /streamtape\.com/i.test(url)) {
    media = jkExtractStreamtape(body);
  } else if (/vidhide/.test(name) || /vidhide/i.test(url)) {
    media = jkExtractFromPackedLinks(body) || jkFindMediaInBody(body);
  } else if (isDood) {
    var dood = jkExtractDoodstream(body, url);
    if (dood && typeof dood === "object" && dood.pass) {
      var tokenBody = await jkGet(dood.pass, url, { retries: 0, timeoutMs: 6000, soft: true });
      if (tokenBody && tokenBody.indexOf("http") === 0) {
        media = tokenBody.trim().split("\n")[0].trim();
      } else if (tokenBody && tokenBody.length > 10 && tokenBody.indexOf("<") < 0) {
        var rnd = Math.random().toString(36).slice(2);
        media = tokenBody.trim() + rnd + "?token=" + (dood.pass.split("/").pop() || "") + "&expiry=" + Date.now();
      }
    } else if (typeof dood === "string") {
      media = dood;
    }
  } else {
    media = jkFindMediaInBody(body);
    if (!media) media = jkExtractFromPackedLinks(body);
    if (!media && /MDCore/.test(body)) media = jkExtractMixdrop(body);
    if (!media && /get_video|robotlink|streamtape/i.test(body)) media = jkExtractStreamtape(body);
  }

  if (!media || typeof media !== "string") return null;

  var refererHdr = isJk ? JK_BASE + "/" : url;
  if (/mp4upload/i.test(media)) refererHdr = "https://www.mp4upload.com/";
  if (/streamtape|tapecontent/i.test(media)) refererHdr = "https://streamtape.com/";
  if (/mixdrop|mxcontent/i.test(media)) refererHdr = url;
  if (/vidhide|dramiyos|willowgrove/i.test(media)) refererHdr = url;
  if (isDood) refererHdr = url;

  return {
    url: media,
    mime: /\.m3u8|master\.txt/i.test(media) ? "application/vnd.apple.mpegurl" : "video/mp4",
    label: server.label,
    headers: { Referer: refererHdr, "User-Agent": JK_UA },
  };
}

async function jkSearch(q) {
  var variants = [q];
  var parts = q.split(/\s+/).filter(Boolean);
  if (parts.length > 2) {
    variants.push(parts.slice(0, 3).join(" "));
    variants.push(parts.slice(0, 2).join(" "));
  }
  if (parts.length > 1) variants.push(parts[0]);
  var clean = q.replace(/[!?¡¿.:,;'"()\[\]]+/g, " ").replace(/\s+/g, " ").trim();
  if (clean && clean !== q) variants.push(clean);

  var seen = {};
  var all = [];
  for (var v = 0; v < variants.length; v++) {
    var term = variants[v];
    if (!term || seen["q:" + term.toLowerCase()]) continue;
    seen["q:" + term.toLowerCase()] = true;
    try {
      var html = await jkGet("/buscar/?q=" + encodeURIComponent(term));
      var batch = jkParseAnimeItems(html);
      if (batch.length === 0) batch = jkParseHomeCards(html);
      for (var i = 0; i < batch.length; i++) {
        if (seen[batch[i].ref]) continue;
        seen[batch[i].ref] = true;
        all.push(batch[i]);
      }
      if (v === 0 && all.length >= 8) break;
    } catch (e) {}
  }
  all = jkRank(all, q);
  if (all.length > 60) all = all.slice(0, 60);
  return all;
}

async function jkHome() {
  var rows = [];
  var html = await jkGet("/");

  var latest = jkParseLatestEpisodes(html);
  if (latest.length === 0) {
    var seen = {};
    var reEp = /href=["']https?:\/\/jkanime\.bz\/([a-z0-9-]+)\/(\d+)\/?["']/gi;
    var m;
    while ((m = reEp.exec(html)) !== null) {
      var slug = m[1];
      var ep = m[2];
      if (seen[slug] || /^(buscar|directorio)$/.test(slug)) continue;
      seen[slug] = true;
      latest.push({
        id: jkMakeId(slug + "-ep" + ep),
        ref: slug,
        title: slug.replace(/-/g, " ") + " — Ep " + ep,
        kind: "series",
        poster: jkPosterFor(slug),
        backdrop: jkPosterFor(slug),
        quality: "Ep " + ep,
        genres: ["anime"],
      });
      if (latest.length >= 24) break;
    }
  }
  if (latest.length) {
    rows.push({ id: "episodios-recientes", title: "Episodios recientes", items: latest.slice(0, 30), ref: "dir-ultimos" });
  }

  var aire = [];
  try {
    var html2 = await jkGet("/directorio/?filtro=fecha&tipo=TV&estado=1&fecha=none&temporada=none&orden=desc");
    aire = jkParseAnimeItems(html2);
    if (aire.length === 0) aire = jkParseHomeCards(html2);
  } catch (e) {}
  if (aire.length === 0) aire = jkParseHero(html);
  if (aire.length === 0 && latest.length) {
    var seenA = {};
    for (var a = 0; a < latest.length; a++) {
      if (seenA[latest[a].ref]) continue;
      seenA[latest[a].ref] = true;
      aire.push({
        id: jkMakeId(latest[a].ref),
        ref: latest[a].ref,
        title: latest[a].title.replace(/\s*[—-]\s*Ep\s*\d+\s*$/i, ""),
        kind: "series",
        poster: jkPosterFor(latest[a].ref),
        backdrop: jkPosterFor(latest[a].ref),
        genres: ["anime"],
      });
    }
  }
  for (var k = 0; k < aire.length; k++) {
    if (!aire[k].poster) aire[k].poster = jkPosterFor(aire[k].ref);
    if (!aire[k].backdrop) aire[k].backdrop = aire[k].poster;
  }
  if (aire.length) {
    rows.push({ id: "en-emision", title: "Anime en emisión", items: aire.slice(0, 24), ref: "dir-aire" });
  }

  var cards = jkParseHomeCards(html);
  for (var j = 0; j < cards.length; j++) {
    if (!cards[j].poster) cards[j].poster = jkPosterFor(cards[j].ref);
    if (!cards[j].backdrop) cards[j].backdrop = cards[j].poster;
  }
  if (cards.length) {
    rows.push({ id: "animes-recientes", title: "Anime reciente", items: cards.slice(0, 30), ref: "dir-recientes" });
  }

  var hero = jkParseHero(html);
  for (var h = 0; h < hero.length; h++) {
    if (!hero[h].poster) hero[h].poster = jkPosterFor(hero[h].ref);
    if (!hero[h].backdrop) hero[h].backdrop = hero[h].poster;
  }
  if (hero.length === 0 && aire.length) hero = aire.slice(0, 12);
  if (hero.length) {
    rows.push({ id: "destacados", title: "Anime destacado", items: hero.slice(0, 16), ref: "dir-destacados" });
  }

  return rows;
}

async function jkBrowse(ref) {
  var path = "/";
  if (ref === "dir-aire") {
    path = "/directorio/?filtro=fecha&tipo=TV&estado=1&fecha=none&temporada=none&orden=desc";
  } else if (ref === "dir-pelis") {
    path = "/directorio/peliculas/";
  } else if (ref === "dir-latino") {
    path = "/buscar/?q=" + encodeURIComponent("Latino");
  }

  var html = await jkGet(path);
  var items = [];

  if (ref === "dir-ultimos") {
    items = jkParseLatestEpisodes(html);
    if (items.length === 0) {
      var seen = {};
      var reEp = /href=["']https?:\/\/jkanime\.bz\/([a-z0-9-]+)\/(\d+)\/?["']/gi;
      var m;
      while ((m = reEp.exec(html)) !== null) {
        var slug = m[1];
        if (seen[slug] || /^(buscar|directorio)$/.test(slug)) continue;
        seen[slug] = true;
        items.push({
          id: jkMakeId(slug),
          ref: slug,
          title: slug.replace(/-/g, " "),
          kind: "series",
          poster: jkPosterFor(slug),
          backdrop: jkPosterFor(slug),
          genres: ["anime"],
        });
        if (items.length >= 40) break;
      }
    }
  } else if (ref === "dir-destacados") {
    items = jkParseHero(html);
    if (items.length === 0) items = jkParseHomeCards(html);
  } else if (ref === "dir-recientes") {
    items = jkParseHomeCards(html);
    if (items.length === 0) items = jkParseAnimeItems(html);
  } else if (ref === "dir-aire") {
    items = jkParseAnimeItems(html);
    if (items.length === 0) items = jkParseHomeCards(html);
    if (items.length === 0) {
      var homeHtml = await jkGet("/");
      items = jkParseHero(homeHtml);
      if (items.length === 0) items = jkParseLatestEpisodes(homeHtml);
    }
  } else {
    items = jkParseAnimeItems(html);
    if (items.length === 0) items = jkParseHomeCards(html);
  }

  if (ref === "dir-pelis") {
    for (var i = 0; i < items.length; i++) items[i].kind = "movie";
  }

  for (var k = 0; k < items.length; k++) {
    if (!items[k].poster) items[k].poster = jkPosterFor(items[k].ref);
    if (!items[k].backdrop) items[k].backdrop = items[k].poster;
  }

  var map = {};
  var out = [];
  for (var n = 0; n < items.length; n++) {
    if (!map[items[n].ref]) {
      map[items[n].ref] = true;
      out.push(items[n]);
    }
  }
  return { items: jkTag(out) };
}

async function jkEpisodes(ref) {
  var slug = String(ref).replace(/\/+$/, "").split("/").filter(Boolean).pop();
  var parts = String(ref).replace(/^\/+|\/+$/g, "").split("/");
  if (parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1])) {
    slug = parts[parts.length - 2];
  }

  var html = await jkGet("/" + slug + "/");

  var title = slug.replace(/-/g, " ");
  var h3s = html.match(/<h3[^>]*>([\s\S]*?)<\/h3>/gi) || [];
  for (var i = 0; i < h3s.length; i++) {
    var t = jkStrip(h3s[i].replace(/<\/?h3[^>]*>/gi, ""));
    if (t && t.length > 1 && !/buscado|temporada|relacionado/i.test(t)) {
      title = t;
      break;
    }
  }

  var overview = "";
  var p = html.match(/<p class="scroll">([\s\S]*?)<\/p>/i);
  if (p) overview = jkStrip(p[1]).slice(0, 800);

  var poster = "";
  var og = html.match(/property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  if (!og) og = html.match(/content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (og) poster = jkAbs(og[1]);
  if (!poster) poster = jkPosterFor(slug);

  var isFinished = /enemision\s+finished/i.test(html) ||
    />(?:Concluido|Finalizado)</i.test(html) ||
    /Estado:[\s\S]{0,120}?(?:Concluido|Finalizado)/i.test(html);
  var isAiring = !isFinished && (/enemision(?!\s+finished)/i.test(html) || /En\s+emisi[oó]n/i.test(html) || /id=["']uep["']/i.test(html));

  var animeId = "";
  var idM = html.match(/data-anime=["'](\d+)["']/i) ||
    html.match(/ajax\/episodes\/(\d+)\//i) ||
    html.match(/ajax\/search_episode\/(\d+)\//i);
  if (idM) animeId = idM[1];

  var csrf = "";
  var csrfM = html.match(/name=["']csrf-token["']\s+content=["']([^"']+)["']/i);
  if (!csrfM) csrfM = html.match(/content=["']([^"']+)["']\s+name=["']csrf-token["']/i);
  if (csrfM) csrf = csrfM[1];

  var episodes = [];
  var THUMB_BASE = "https://cdn.jkdesa.com/assets/images/animes/video/image_thumb/";

  if (animeId) {
    try {
      for (var page = 1; page <= 40; page++) {
        var opts = {
          method: "POST",
          headers: jkHdr({
            Referer: JK_BASE + "/" + slug + "/",
            "X-Requested-With": "XMLHttpRequest",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            Accept: "application/json, text/javascript, */*; q=0.01",
          }),
          timeoutMs: 15000,
        };
        if (csrf) {
          opts.headers["X-CSRF-TOKEN"] = csrf;
          opts.body = "_token=" + encodeURIComponent(csrf);
          opts.form = { _token: csrf };
        } else {
          opts.body = "";
        }
        var r = await kino.fetch(JK_BASE + "/ajax/episodes/" + animeId + "/" + page, opts);
        if (!r.ok) break;
        var json = null;
        try {
          json = await r.json();
        } catch (je) {
          var raw = await r.text();
          try { json = JSON.parse(raw); } catch (je2) { break; }
        }
        var list = (json && json.data) || [];
        if (!list.length) break;
        for (var e = 0; e < list.length; e++) {
          var item = list[e];
          var num = parseInt(item.number, 10);
          if (!(num > 0)) continue;
          var still = undefined;
          if (item.image && String(item.image).length > 5) {
            still = THUMB_BASE + String(item.image).replace(/^.*\//, "");
          }
          episodes.push({
            season: 1,
            number: num,
            ref: "jk-" + slug + "~" + num,
            title: item.title ? jkStrip(item.title) : "Episodio " + num,
            still: still,
          });
        }
        var lastPage = parseInt((json && json.last_page) || page, 10);
        if (page >= lastPage) break;
        if (!json.next_page_url) break;
      }
    } catch (err) {
      episodes = [];
    }
  }

  if (episodes.length === 0) {
    var available = 0;
    var uep = html.match(/id=["']uep["'][^>]*href=["'][^"']*\/([a-z0-9-]+)\/(\d+)\/?["']/i) ||
      html.match(/href=["'][^"']*\/([a-z0-9-]+)\/(\d+)\/?["'][^>]*id=["']uep["']/i);
    if (uep) available = parseInt(uep[2], 10) || 0;
    if (available <= 0) {
      var uep2 = html.match(/[UÚ]ltimo episodio[\s\S]{0,250}?\/([a-z0-9-]+)\/(\d+)\/?/i);
      if (uep2) available = parseInt(uep2[2], 10) || 0;
    }

    var planned = 0;
    var epCount = html.match(/Episodios:<\/span>\s*(\d+)/i);
    if (epCount) planned = parseInt(epCount[1], 10) || 0;

    var maxLink = 0;
    var re = new RegExp("/" + slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "/(\\d+)/?", "gi");
    var mm;
    while ((mm = re.exec(html)) !== null) {
      var nn = parseInt(mm[1], 10);
      if (nn > maxLink && nn < 100000) maxLink = nn;
    }

    var total = 0;
    if (isFinished) total = planned || available || maxLink;
    else if (isAiring || available > 0) {
      total = available || maxLink;
      if (planned > 0 && total > planned) total = planned;
    } else {
      total = available || maxLink || planned;
    }

    if (total <= 0) total = 1;
    if (total > 5000) total = 5000;

    for (var n = 1; n <= total; n++) {
      episodes.push({
        season: 1,
        number: n,
        ref: "jk-" + slug + "~" + n,
        title: "Episodio " + n,
        still: poster || undefined,
      });
    }
  }

  var byNum = {};
  var uniq = [];
  for (var u = 0; u < episodes.length; u++) {
    if (byNum[episodes[u].number]) continue;
    byNum[episodes[u].number] = true;
    uniq.push(episodes[u]);
  }
  uniq.sort(function (a, b) { return a.number - b.number; });

  return {
    series: { title: title, poster: poster || undefined, overview: overview || undefined, genres: ["anime"] },
    episodes: uniq,
  };
}

async function jkResolve(slugEp, forceIndex) {
  slugEp = String(slugEp || "").replace(/^\/+|\/+$/g, "");
  var path = "/" + slugEp + "/";
  var pageUrl = JK_BASE + path;
  var html = await jkGet(path, null, { retries: 0, timeoutMs: 8000 });
  var servers = jkParseServers(html);

  if (servers.length === 0) {
    throw kino.error("not_found", "sin servidores", {
      userMessage: "No hay servidores para este capítulo.",
    });
  }

  function altRefOf(idx) {
    return "jk-" + slugEp + "~s" + idx;
  }

  if (forceIndex >= 0 && forceIndex < servers.length) {
    var forced = servers[forceIndex];
    var stream = await jkResolveServer(forced, pageUrl);
    if (stream && stream.url) {
      var alts = [];
      for (var a = 0; a < servers.length && alts.length < 8; a++) {
        if (a === forceIndex) continue;
        alts.push({ label: servers[a].label.slice(0, 48), ref: altRefOf(a) });
      }
      if (alts.length) stream.alternatives = alts;
      return stream;
    }
  }

  var extractable = /mp4upload|vidhide|mixdrop|mxdrop|streamtape|desu|nozomi|fenix|dood/;
  var batch = [];
  var batchIdx = [];
  for (var bi = 0; bi < servers.length && batch.length < 5; bi++) {
    if (extractable.test(servers[bi].name) || /jkplayer\//i.test(servers[bi].url)) {
      batch.push(servers[bi]);
      batchIdx.push(bi);
    }
  }
  if (batch.length === 0) {
    batch = servers.slice(0, Math.min(3, servers.length));
    batchIdx = batch.map(function (_, i) { return i; });
  }

  var results = await Promise.all(batch.map(function (s) {
    return jkResolveServer(s, pageUrl).then(function (st) { return st; }, function () { return null; });
  }));

  var primary = null;
  var primaryIdx = -1;
  var seenAlt = {};
  var alternatives = [];

  function pushAlt(idx, label) {
    if (idx === primaryIdx || seenAlt[idx]) return;
    seenAlt[idx] = true;
    if (alternatives.length < 8) {
      alternatives.push({ label: String(label || "Servidor").slice(0, 48), ref: altRefOf(idx) });
    }
  }

  for (var ri = 0; ri < results.length; ri++) {
    var st = results[ri];
    var sIdx = batchIdx[ri];
    if (st && st.url &&
      (/\.(m3u8|mp4)(\?|$)/i.test(st.url) || /\/get_video\?/i.test(st.url) || /token=/i.test(st.url))) {
      if (!primary) {
        primary = st;
        primaryIdx = sIdx;
      } else {
        pushAlt(sIdx, batch[ri].label);
      }
    } else {
      pushAlt(sIdx, batch[ri].label);
    }
  }
  for (var j = 0; j < servers.length; j++) pushAlt(j, servers[j].label);

  if (!primary) {
    throw kino.error("unavailable", "sin stream directo", {
      userMessage: "No pude sacar el video. Prueba otro capítulo.",
    });
  }

  if (alternatives.length) primary.alternatives = alternatives.slice(0, 8);
  return primary;
}