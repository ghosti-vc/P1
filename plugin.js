const UA = "MovioTV/1.0 (+https://github.com/movio-tv)";
const LANG = "es-CO";
const IMG = "https://image.tmdb.org/t/p/";
const SOCIAL = "kinotvapp/kino-social";

function en() {
  return String(kino.lang || "").slice(0, 2) === "en";
}

function t(es, english) {
  return en() ? english : es;
}

const GENRES = {
  12: "aventura", 14: "fantasia", 16: "animacion", 18: "drama", 27: "terror",
  28: "accion", 35: "comedia", 36: "historia", 37: "western", 53: "suspenso",
  80: "crimen", 99: "documental", 878: "ciencia-ficcion", 9648: "misterio",
  10749: "romance", 10751: "familia", 10752: "guerra"
};

async function tmdb(path, params) {
  if (typeof kino.tmdb === "function") return kino.tmdb(path, params);
  const key = kino.config.get("tmdbKey");
  if (!key) {
    throw kino.error("auth_required", "falta la llave de TMDB",
      { userMessage: t("Agrega tu llave de TMDB en los ajustes del plugin.",
        "Add your TMDB key in the plugin settings.") });
  }
  const q = new URLSearchParams(params || {});
  q.set("api_key", key);
  const r = await kino.fetch("https://api.themoviedb.org/3" + path + "?" + q.toString(),
    { timeoutMs: 12000 });
  if (r.status === 404) throw kino.error("not_found", "TMDB 404");
  if (!r.ok) throw kino.error("unavailable", "TMDB " + r.status);
  return r.json();
}

function encTitle(x) {
  return encodeURIComponent(String(x || "")).slice(0, 120);
}

function decTitle(x) {
  if (!x) return "";
  try { return decodeURIComponent(x); } catch (e) { return x; }
}

function item(m, kind) {
  if (!m || !m.id) return null;
  const tv = kind === "tv";
  const title = m.title || m.name || t("Sin título", "Untitled");
  const it = {
    id: (tv ? "tmdb-tv-" : "tmdb-movie-") + m.id,
    ref: (tv ? "s|" : "m|vix|") + m.id + (tv ? "" : "|" + encTitle(title)),
    title,
    kind: tv ? "series" : "movie",
    ids: { tmdb: m.id }
  };
  if (m.poster_path) it.poster = IMG + "w342" + m.poster_path;
  if (m.backdrop_path) it.backdrop = IMG + "w780" + m.backdrop_path;
  if (m.overview) it.overview = m.overview;
  const d = m.release_date || m.first_air_date;
  if (d) it.year = String(d).slice(0, 4);
  if (typeof m.vote_average === "number" && m.vote_average > 0) {
    it.rating = Math.round(m.vote_average * 10) / 10;
  }
  if (Array.isArray(m.genre_ids)) {
    const g = [];
    for (const gid of m.genre_ids) {
      const name = GENRES[gid];
      if (name) g.push(name);
    }
    if (g.length) it.genres = g;
  }
  const orig = m.original_title || m.original_name;
  if (orig && orig !== title) it.originalTitle = orig;
  return it;
}

const DISCOVER = {
  language: LANG, sort_by: "popularity.desc", include_adult: false, "vote_count.gte": 40
};

const ROWS = [
  { id: "tendencias", es: "Tendencias de la semana", en: "Trending this week", genre: "entretenimiento", kind: "movie", path: "/trending/movie/week", params: { language: LANG } },
  { id: "populares", es: "Películas populares", en: "Popular movies", genre: "peliculas", kind: "movie", path: "/movie/popular", params: { language: LANG, region: "CO" } },
  { id: "mejor-valoradas", es: "Mejor valoradas", en: "Top rated", genre: "peliculas", kind: "movie", path: "/movie/top_rated", params: { language: LANG } },
  { id: "en-cines", es: "En cines", en: "In theaters", genre: "peliculas", kind: "movie", path: "/movie/now_playing", params: { language: LANG, region: "CO" } },
  { id: "estrenos", es: "Próximos estrenos", en: "Coming soon", genre: "peliculas", kind: "movie", path: "/movie/upcoming", params: { language: LANG, region: "CO" } },
  { id: "accion", es: "Acción", en: "Action", genre: "accion", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 28 } },
  { id: "comedia", es: "Comedia", en: "Comedy", genre: "comedia", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 35 } },
  { id: "terror", es: "Terror", en: "Horror", genre: "terror", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 27 } },
  { id: "ciencia-ficcion", es: "Ciencia ficción", en: "Science fiction", genre: "ciencia-ficcion", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 878 } },
  { id: "suspenso", es: "Suspenso", en: "Thriller", genre: "suspenso", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 53 } },
  { id: "romance", es: "Romance", en: "Romance", genre: "romance", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 10749 } },
  { id: "aventura", es: "Aventura", en: "Adventure", genre: "aventura", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 12 } },
  { id: "crimen", es: "Crimen", en: "Crime", genre: "crimen", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 80 } },
  { id: "documentales", es: "Documentales", en: "Documentaries", genre: "documentales", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 99 } },
  { id: "familia", es: "Para toda la familia", en: "For the whole family", genre: "infantil", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 10751 } },
  { id: "series-populares", es: "Series populares", en: "Popular series", genre: "series", kind: "tv", path: "/tv/popular", params: { language: LANG } },
  { id: "series-valoradas", es: "Series mejor valoradas", en: "Top rated series", genre: "series", kind: "tv", path: "/tv/top_rated", params: { language: LANG } },
  { id: "series-emision", es: "Series en emisión", en: "On the air", genre: "series", kind: "tv", path: "/tv/on_the_air", params: { language: LANG } },
  { id: "anime", es: "Anime", en: "Anime", genre: "anime", kind: "tv", path: "/discover/tv", params: { ...DISCOVER, with_genres: 16, with_original_language: "ja" } },
  { id: "animacion", es: "Animación", en: "Animation", genre: "animacion", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 16 } }
];

export async function home() {
  await null;
  const out = [];
  for (let i = 0; i < ROWS.length; i += 4) {
    const batch = await Promise.all(ROWS.slice(i, i + 4).map(async (r) => {
      try {
        const data = await tmdb(r.path, { ...r.params, page: 1 });
        const items = (data.results || []).map((m) => item(m, r.kind)).filter(Boolean);
        if (!items.length) return null;
        return {
          id: r.id, title: en() ? r.en : r.es, genre: r.genre,
          ref: "b|" + r.id, items: items.slice(0, 20)
        };
      } catch (e) {
        return null;
      }
    }));
    for (const r of batch) if (r) out.push(r);
    if (out.length >= 20) break;
  }
  return out.slice(0, 20);
}

export async function browse(ref, cursor) {
  await null;
  const id = String(ref || "").replace(/^b\|/, "");
  const row = ROWS.find((r) => r.id === id);
  if (!row) throw kino.error("not_found", "fila desconocida");
  const page = Math.min(Math.max(Number(cursor) || 1, 1), 5);
  const data = await tmdb(row.path, { ...row.params, page });
  const items = (data.results || []).map((m) => item(m, row.kind)).filter(Boolean);
  const answer = { items };
  if (items.length && page < 5) answer.next = String(page + 1);
  return answer;
}

export async function search(query) {
  await null;
  const q = String((query && query.q) || "").trim();
  if (q.length < 2) return [];
  const page = Math.min(Math.max(Number(query && query.cursor) || 1, 1), 5);
  const data = await tmdb("/search/multi", {
    query: q, language: LANG, include_adult: false, page
  });
  const wanted = query && (query.type === "movie" || query.type === "series") ? query.type : null;
  const items = (data.results || [])
    .filter((m) => m.media_type === "movie" || m.media_type === "tv")
    .map((m) => item(m, m.media_type))
    .filter(Boolean);
  if (!wanted) return items;
  const first = wanted === "series" ? "series" : "movie";
  return items.filter((x) => x.kind === first).concat(items.filter((x) => x.kind !== first));
}

export async function episodes(ref) {
  await null;
  const id = String(ref || "").replace(/^s\|/, "");
  if (!id) throw kino.error("not_found", "serie sin id");
  const show = await tmdb("/tv/" + id, { language: LANG });
  const seasons = (show.seasons || []).filter((s) => s.season_number > 0).slice(0, 12);
  if (!seasons.length) throw kino.error("not_found", "la serie no tiene temporadas");
  const eps = [];
  for (let i = 0; i < seasons.length; i += 4) {
    const chunks = await Promise.all(seasons.slice(i, i + 4).map(async (s) => {
      try {
        const data = await tmdb("/tv/" + id + "/season/" + s.season_number, { language: LANG });
        return data.episodes || [];
      } catch (e) {
        return [];
      }
    }));
    for (const list of chunks) {
      for (const e of list) {
        if (!e.episode_number) continue;
        const season = e.season_number || 1;
        const ep = {
          season,
          number: e.episode_number,
          ref: "e|vix|" + id + "|" + season + "|" + e.episode_number + "|" + encTitle(show.name),
          title: e.name || t("Capítulo ", "Episode ") + e.episode_number
        };
        if (e.still_path) ep.still = IMG + "w300" + e.still_path;
        if (e.overview) ep.overview = e.overview;
        if (e.air_date) ep.airDate = e.air_date;
        if (e.runtime) ep.runtimeMinutes = e.runtime;
        eps.push(ep);
      }
    }
  }
  return {
    series: {
      title: show.name,
      overview: show.overview,
      year: String(show.first_air_date || "").slice(0, 4),
      genres: (show.genres || []).map((g) => g.name),
      rating: show.vote_average
    },
    episodes: eps
  };
}

const VIX = {
  Referer: "https://vixsrc.to/",
  "User-Agent": UA,
  Accept: "application/json, text/plain, */*"
};

function playlist(html) {
  const at = html.indexOf("masterPlaylist");
  if (at >= 0) {
    const block = html.slice(at, at + 1500);
    const u = block.match(/url\s*:\s*["']([^"']+)["']/);
    const tk = block.match(/token\s*:\s*["']([^"']+)["']/);
    const x = block.match(/expires\s*:\s*["']?(\d+)/);
    if (u && tk && x) {
      const sep = u[1].indexOf("?") >= 0 ? "&" : "?";
      return u[1] + sep + "token=" + tk[1] + "&expires=" + x[1] + "&h=1&lang=" + (en() ? "en" : "es");
    }
  }
  const d = html.match(/https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*/);
  return d ? d[0].replace(/\\\//g, "/") : null;
}

async function vixsrc(id, season, episode) {
  const api = season
    ? "https://vixsrc.to/api/tv/" + id + "/" + season + "/" + episode
    : "https://vixsrc.to/api/movie/" + id;
  let r = await kino.fetch(api, { headers: VIX, timeoutMs: 12000 });
  if (r.status === 410) {
    await kino.sleep(400);
    r = await kino.fetch(api, { headers: VIX, timeoutMs: 12000 });
  }
  if (r.status === 404) {
    throw kino.error("not_found", "vixsrc 404",
      { userMessage: t("VixSrc no tiene este título; prueba otro servidor.",
        "VixSrc does not have this title; try another server.") });
  }
  if (!r.ok) {
    throw kino.error("unavailable", "vixsrc " + r.status,
      { userMessage: t("VixSrc no respondió; intenta de nuevo en un momento.",
        "VixSrc did not answer; try again in a moment.") });
  }
  const body = await r.text();
  let src = null;
  try {
    const j = JSON.parse(body);
    src = j.src || (j.data && j.data.src) || null;
  } catch (e) {
    src = null;
  }
  let url = null;
  if (src) {
    const full = src.indexOf("http") === 0
      ? src
      : "https://vixsrc.to" + (src.charAt(0) === "/" ? src : "/" + src);
    let e = await kino.fetch(full, { headers: VIX, timeoutMs: 12000 });
    if (e.status === 410) {
      await kino.sleep(400);
      e = await kino.fetch(full, { headers: VIX, timeoutMs: 12000 });
    }
    if (e.ok) url = playlist(await e.text());
  } else {
    url = playlist(body);
  }
  if (!url) {
    throw kino.error("not_found", "vixsrc sin lista",
      { userMessage: t("VixSrc no entregó el video; prueba otro servidor.",
        "VixSrc did not hand over the video; try another server.") });
  }
  return { url, headers: { Referer: "https://vixsrc.to/", "User-Agent": UA } };
}

const JK = {
  "User-Agent": UA,
  Referer: "https://jkanime.net/",
  Accept: "text/html,*/*"
};

function norm(s) {
  return String(s || "").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

async function jkSlug(title) {
  const words = norm(title).split(" ").filter((w) => w.length > 2);
  if (!words.length) return null;
  const r = await kino.fetch("https://jkanime.net/buscar/" + encodeURIComponent(title) + "/",
    { headers: JK, timeoutMs: 12000 });
  if (!r.ok) return null;
  const html = await r.text();
  let best = null;
  let bestScore = 0;
  for (const chunk of html.split("anime__item").slice(1, 21)) {
    const m = chunk.match(/jkanime\.net\/([a-z0-9-]+)\/?/i);
    if (!m) continue;
    const text = norm((chunk.match(/>([^<>]{2,120})</) || [])[1] || m[1]);
    const score = words.filter((w) => text.indexOf(w) >= 0).length / words.length;
    if (score > bestScore) {
      bestScore = score;
      best = m[1];
    }
  }
  return bestScore >= 0.5 ? best : null;
}

async function jkanime(title, episode) {
  const slug = await jkSlug(title);
  if (!slug) {
    throw kino.error("not_found", "sin coincidencia",
      { userMessage: t("JKAnime no encontró este título; prueba otro servidor.",
        "JKAnime did not find this title; try another server.") });
  }
  const base = "https://jkanime.net/" + slug + "/";
  let r = await kino.fetch(base + (episode || 1) + "/", { headers: JK, timeoutMs: 12000 });
  if (r.status === 404) r = await kino.fetch(base, { headers: JK, timeoutMs: 12000 });
  if (!r.ok) {
    throw kino.error("not_found", "jkanime " + r.status,
      { userMessage: t("JKAnime no tiene este capítulo; prueba otro servidor.",
        "JKAnime does not have this episode; try another server.") });
  }
  const html = await r.text();
  const p = html.match(/(?:https?:\/\/[^"'\s<>]*)?\/jkplayer\/(?:jk|umv|um|c1)[^"'\s<>]*/i);
  if (!p) {
    throw kino.error("not_found", "sin reproductor",
      { userMessage: t("JKAnime no publicó el video; prueba otro servidor.",
        "JKAnime did not publish the video; try another server.") });
  }
  const playerUrl = p[0].indexOf("http") === 0 ? p[0] : "https://jkanime.net" + p[0];
  const player = await kino.fetch(playerUrl, { headers: JK, timeoutMs: 12000 });
  if (!player.ok) {
    throw kino.error("unavailable", "player " + player.status,
      { userMessage: t("JKAnime no respondió; intenta de nuevo.",
        "JKAnime did not answer; try again.") });
  }
  const final = String(player.url || "");
  if (/\.(?:mp4|mkv|webm|m3u8)(?:\?|$)/i.test(final) && final !== playerUrl) {
    return { url: final, headers: { Referer: "https://jkanime.net/", "User-Agent": UA } };
  }
  const ph = await player.text();
  const d = ph.match(/url\s*:\s*["']([^"']+)["']\s*,\s*type\s*:\s*["'](?:mp4|mkv|webm)["']/i)
    || ph.match(/https?:\/\/[^"'\s<>]+\.(?:mp4|mkv|webm)[^"'\s<>]*/i)
    || ph.match(/https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*/i);
  if (!d) {
    throw kino.error("not_found", "sin archivo",
      { userMessage: t("JKAnime no entregó el video; prueba otro servidor.",
        "JKAnime did not hand over the video; try another server.") });
  }
  const url = (d[1] || d[0]).replace(/\\\//g, "/");
  return { url, headers: { Referer: "https://jkanime.net/", "User-Agent": UA } };
}

export async function resolve(ref) {
  await null;
  const p = String(ref || "").split("|");
  const src = p[1];
  const id = p[2];
  if (!id) throw kino.error("not_found", "ref sin id");

  if (p[0] === "m") {
    const title = decTitle(p[3]);
    if (src === "jk") return jkanime(title, null);
    const st = await vixsrc(id, null, null);
    if (title) st.alternatives = [{ label: "JKAnime", ref: "m|jk|" + id + "|" + encTitle(title) }];
    return st;
  }

  if (p[0] === "e") {
    const season = p[3];
    const episode = p[4];
    const title = decTitle(p[5]);
    if (src === "jk") return jkanime(title, episode);
    const st = await vixsrc(id, season, episode);
    if (title) {
      st.alternatives = [{
        label: "JKAnime",
        ref: "e|jk|" + id + "|" + season + "|" + episode + "|" + encTitle(title)
      }];
    }
    return st;
  }

  throw kino.error("not_found", "ref desconocido",
    { userMessage: t("No pude reconocer ese título; vuelve a abrirlo.",
      "I could not recognise that title; open it again.") });
}

export async function screen(ctx) {
  await null;
  const hasKey = !!kino.config.get("tmdbKey");
  const route = ctx && ctx.route ? ctx.route.name : "main";
  if (route !== "main") {
    return {
      type: "Scaffold",
      appBar: {
        type: "AppBar", mergeWithKinoBar: true, dense: true,
        title: t("Movio", "Movio"),
        leading: {
          type: "IconButton", icon: "back",
          labelText: t("Volver", "Back"), labelTextEn: "Back",
          onPressed: { go: { route: { name: "main" } } }
        }
      },
      body: { type: "SingleChildScrollView", children: [] }
    };
  }
  return {
    type: "Scaffold",
    appBar: {
      type: "AppBar", mergeWithKinoBar: true, dense: true,
      title: "Movio",
      leading: {
        type: "IconButton", icon: "close",
        labelText: t("Cerrar", "Close"), labelTextEn: "Close",
        onPressed: { close: true }
      }
    },
    body: {
      type: "SingleChildScrollView",
      children: [
        {
          type: "Card",
          child: {
            type: "Column",
            children: [
              {
                type: "Text",
                text: t("Movio enlaza películas, series y anime de terceros. No aloja nada.",
                  "Movio links movies, series and anime from third parties. It hosts nothing."),
                textEn: "Movio links movies, series and anime from third parties. It hosts nothing."
              },
              {
                type: "Text",
                text: hasKey
                  ? t("Llave de TMDB: configurada.", "TMDB key: set.")
                  : t("Llave de TMDB: la de Kino. Puedes poner la tuya en Ajustes.",
                    "TMDB key: Kino's own. You can set yours in Settings."),
                textEn: hasKey ? "TMDB key: set." : "TMDB key: Kino's own. You can set yours in Settings."
              },
              {
                type: "ElevatedButton",
                labelText: "Compartir",
                labelTextEn: "Share",
                onPressed: "share"
              }
            ]
          }
        }
      ]
    }
  };
}

export async function screenEvent(ev) {
  await null;
  const name = ev && (ev.event || ev.type);
  if (name !== "share") return null;
  if (typeof kino.plugins !== "object") {
    return {
      toast: t("Actualiza Kino para compartir en Kino Social.",
        "Update Kino to share on Kino Social."),
      toastEn: "Update Kino to share on Kino Social."
    };
  }
  const text = t("Estoy usando Movio para ver películas y series.",
    "I am using Movio to watch movies and series.");
  try {
    await kino.plugins.call("social", "share", { text, from: "Movio" });
    return {
      toast: t("Listo: tienes el borrador en Kino Social para revisarlo y publicarlo.",
        "Done: the draft waits in Kino Social for you to review and post."),
      toastEn: "Done: the draft waits in Kino Social for you to review and post."
    };
  } catch (e) {
    const code = e && e.code;
    if (code === "provider_missing") {
      return {
        go: { installPlugin: { repo: SOCIAL } },
        toast: t("Instala Kino Social para compartir.", "Install Kino Social to share."),
        toastEn: "Install Kino Social to share."
      };
    }
    if (code === "not_declared") {
      return {
        toast: t("Actualiza Kino Social para compartir.", "Update Kino Social to share."),
        toastEn: "Update Kino Social to share."
      };
    }
    return {
      toast: t("No se pudo enviar a Kino Social. Inténtalo de nuevo.",
        "Could not send to Kino Social. Try again."),
      toastEn: "Could not send to Kino Social. Try again."
    };
  }
}