const UA = "MovioTV/1.0 (+https://github.com/movio-tv)";
const LANG = "es-CO";
const IMG = "https://image.tmdb.org/t/p/";

const GENRES = {
  12: "Aventura", 14: "Fantasía", 16: "Animación", 18: "Drama", 27: "Terror",
  28: "Acción", 35: "Comedia", 36: "Historia", 37: "Western", 53: "Suspenso",
  80: "Crimen", 99: "Documental", 878: "Ciencia ficción", 9648: "Misterio",
  10749: "Romance", 10751: "Familia", 10752: "Guerra"
};

async function tmdb(path, params) {
  if (typeof kino.tmdb === "function") return kino.tmdb(path, params);
  const key = kino.config.get("tmdbKey");
  if (!key) {
    throw kino.error("auth_required", "falta la llave de TMDB",
      { userMessage: "Agrega tu llave de TMDB en los ajustes del plugin." });
  }
  const q = new URLSearchParams(params || {});
  q.set("api_key", key);
  const r = await kino.fetch("https://api.themoviedb.org/3" + path + "?" + q.toString(),
    { timeoutMs: 12000 });
  if (r.status === 404) throw kino.error("not_found", "TMDB 404");
  if (!r.ok) throw kino.error("unavailable", "TMDB " + r.status);
  return r.json();
}

function encTitle(t) {
  return encodeURIComponent(String(t || "")).slice(0, 120);
}

function decTitle(t) {
  if (!t) return "";
  try { return decodeURIComponent(t); } catch (e) { return t; }
}

function item(m, kind) {
  if (!m || !m.id) return null;
  const tv = kind === "tv";
  const title = m.title || m.name || "Sin título";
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
  { id: "tendencias", title: "Tendencias de la semana", genre: "entretenimiento", kind: "movie", path: "/trending/movie/week", params: { language: LANG } },
  { id: "populares", title: "Películas populares", genre: "peliculas", kind: "movie", path: "/movie/popular", params: { language: LANG, region: "CO" } },
  { id: "mejor-valoradas", title: "Mejor valoradas", genre: "peliculas", kind: "movie", path: "/movie/top_rated", params: { language: LANG } },
  { id: "en-cines", title: "En cines", genre: "peliculas", kind: "movie", path: "/movie/now_playing", params: { language: LANG, region: "CO" } },
  { id: "estrenos", title: "Próximos estrenos", genre: "peliculas", kind: "movie", path: "/movie/upcoming", params: { language: LANG, region: "CO" } },
  { id: "accion", title: "Acción", genre: "peliculas", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 28 } },
  { id: "comedia", title: "Comedia", genre: "peliculas", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 35 } },
  { id: "terror", title: "Terror", genre: "peliculas", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 27 } },
  { id: "ciencia-ficcion", title: "Ciencia ficción", genre: "peliculas", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 878 } },
  { id: "suspenso", title: "Suspenso", genre: "peliculas", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 53 } },
  { id: "romance", title: "Romance", genre: "peliculas", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 10749 } },
  { id: "aventura", title: "Aventura", genre: "peliculas", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 12 } },
  { id: "crimen", title: "Crimen", genre: "peliculas", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 80 } },
  { id: "documentales", title: "Documentales", genre: "documentales", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 99 } },
  { id: "familia", title: "Para toda la familia", genre: "infantil", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 10751 } },
  { id: "series-populares", title: "Series populares", genre: "series", kind: "tv", path: "/tv/popular", params: { language: LANG } },
  { id: "series-valoradas", title: "Series mejor valoradas", genre: "series", kind: "tv", path: "/tv/top_rated", params: { language: LANG } },
  { id: "series-emision", title: "Series en emisión", genre: "series", kind: "tv", path: "/tv/on_the_air", params: { language: LANG } },
  { id: "anime", title: "Anime", genre: "anime", kind: "tv", path: "/discover/tv", params: { ...DISCOVER, with_genres: 16, with_original_language: "ja" } },
  { id: "animacion", title: "Animación", genre: "infantil", kind: "movie", path: "/discover/movie", params: { ...DISCOVER, with_genres: 16 } }
];

export async function home() {
  await