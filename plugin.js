// Cambia esto por tu repo real
const REPO = "https://raw.githubusercontent.com/ghosti-vc/P1/main/lists/";

const UA = "Mozilla/5.0 (Linux; Android 13; SM-A536B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const HLS = "application/vnd.apple.mpegurl";

const LISTAS = [
  ["mx", "México premium", "1_mexico_premium.m3u"],
  ["dep", "Deportes", "2_deportes.m3u"],
  ["pel", "Películas y series", "3_peliculas_series.m3u"],
  ["car", "Caricaturas", "4_caricaturas.m3u"],
  ["mus", "Música", "5_musica.m3u"],
  ["coc", "Cocina y hogar", "6_cocina_hogar.m3u"],
  ["plu", "Pluto TV", "7_pluto_tv.m3u"],
];

const log = (m) => { try { kino.log(m); } catch (e) {} };
const limpiar = (s) => String(s || "").replace(/\s+/g, " ").trim();
const origen = (u) => (/^(https?:\/\/[^\/?#]+)/i.exec(String(u || "")) || [])[1] || "";

const cache = {};

async function cuerpo(r) {
  try { if (r && typeof r.text === "function") return await r.text(); } catch (e) {}
  return String((r && (r.text || r.body)) || "");
}

async function lista(archivo) {
  if (cache[archivo]) return cache[archivo];
  const r = await kino.fetch(REPO + archivo, { headers: { "User-Agent": UA } });
  if (r.status !== 200) throw kino.error("unavailable", "lista " + r.status);
  const texto = await cuerpo(r);
  const salida = [];
  const lineas = texto.split("\n");

  let pendiente = null;
  for (const linea of lineas) {
    const l = linea.trim();
    if (l.indexOf("#EXTINF") === 0) {
      const coma = l.lastIndexOf(",");
      const attrs = l.slice(0, coma < 0 ? l.length : coma);
      const nombre = coma < 0 ? "" : limpiar(l.slice(coma + 1));
      const logo = (/tvg-logo="([^"]*)"/i.exec(attrs) || [])[1] || "";
      const grupo = (/group-title="([^"]*)"/i.exec(attrs) || [])[1] || "";
      pendiente = { nombre, logo, grupo };
      continue;
    }
    if (!l || l.charAt(0) === "#" || !pendiente) continue;
    if (!/^https?:\/\//i.test(l)) { pendiente = null; continue; }
    salida.push({ ...pendiente, url: l });
    pendiente = null;
  }

  cache[archivo] = salida;
  log("lista " + archivo + " n=" + salida.length);
  return salida;
}

function item(listaId, idx, e) {
  return {
    id: listaId + "-" + idx,
    ref: "L|" + listaId + "|" + idx,
    title: e.nombre || "Canal " + (idx + 1),
    poster: e.logo || undefined,
    kind: "live",
    subtitle: e.grupo || undefined,
  };
}

export async function home() {
  const filas = [];
  for (const [id, nombre, archivo] of LISTAS) {
    try {
      const l = await lista(archivo);
      if (!l.length) continue;
      filas.push({
        id,
        title: nombre,
        genre: "live",
        items: l.slice(0, 60).map((e, i) => item(id, i, e)),
      });
    } catch (e) {
      log("fila fallo " + nombre + " " + ((e && e.code) || e));
    }
  }
  if (!filas.length) throw kino.error("unavailable", "sin listas", {
    userMessage: "No se pudieron cargar las listas.",
  });
  return filas;
}

export async function search(q) {
  const t = String((q && q.q) || (typeof q === "string" ? q : "") || "").trim().toLowerCase();
  if (!t) return [];
  const out = [];
  for (const [id, , archivo] of LISTAS) {
    try {
      const l = await lista(archivo);
      l.forEach((e, i) => {
        if (out.length >= 80) return;
        if ((e.nombre || "").toLowerCase().indexOf(t) >= 0) out.push(item(id, i, e));
      });
    } catch (e) {}
  }
  log("buscar " + t + " n=" + out.length);
  return out;
}

export async function resolve(ref) {
  const p = String(ref).split("|");
  const listaId = p[1];
  const idx = parseInt(p[2], 10);
  const def = LISTAS.find((x) => x[0] === listaId);
  if (!def || isNaN(idx)) throw kino.error("not_found", "ref invalida");

  const l = await lista(def[2]);
  const e = l[idx];
  if (!e) throw kino.error("not_found", "canal fuera de rango");

  log("resolve " + e.nombre);
  return {
    url: e.url,
    headers: { "User-Agent": UA, Referer: origen(e.url) + "/", Accept: "*/*" },
    label: e.nombre,
    mime: /\.m3u8(\?|$)/i.test(e.url) ? HLS : undefined,
  };
}