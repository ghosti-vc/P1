// Cambia esto por tu repo real
const REPO = "https://raw.githubusercontent.com/ghosti-vc/P1/main/lists/";

const UA = "Mozilla/5.0 (Linux; Android 13; SM-A536B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const HLS = "application/vnd.apple.mpegurl";

const LISTAS = [
  "1_mexico_premium.m3u",
  "2_deportes.m3u",
  "3_peliculas_series.m3u",
  "4_caricaturas.m3u",
  "5_musica.m3u",
  "6_cocina_hogar.m3u",
  "7_pluto_tv.m3u",
];

const SIN_GRUPO = "General";

const log = (m) => { try { kino.log(m); } catch (e) {} };
const limpiar = (s) => String(s || "").replace(/\s+/g, " ").trim();
const origen = (u) => (/^(https?:\/\/[^\/?#]+)/i.exec(String(u || "")) || [])[1] || "";
const llave = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "otros";

let todo = null;

async function cuerpo(r) {
  try { if (r && typeof r.text === "function") return await r.text(); } catch (e) {}
  return String((r && (r.text || r.body)) || "");
}

async function leer(archivo) {
  const r = await kino.fetch(REPO + archivo, { headers: { "User-Agent": UA } });
  if (r.status !== 200) return [];
  const texto = await cuerpo(r);
  const salida = [];
  let pendiente = null;

  for (const linea of texto.split("\n")) {
    const l = linea.trim();
    if (l.indexOf("#EXTINF") === 0) {
      const coma = l.lastIndexOf(",");
      const attrs = l.slice(0, coma < 0 ? l.length : coma);
      pendiente = {
        nombre: coma < 0 ? "" : limpiar(l.slice(coma + 1)),
        logo: (/tvg-logo="([^"]*)"/i.exec(attrs) || [])[1] || "",
        grupo: limpiar((/group-title="([^"]*)"/i.exec(attrs) || [])[1] || "") || SIN_GRUPO,
      };
      continue;
    }
    if (!l || l.charAt(0) === "#" || !pendiente) continue;
    if (!/^https?:\/\//i.test(l)) { pendiente = null; continue; }
    salida.push({ ...pendiente, url: l });
    pendiente = null;
  }
  return salida;
}

// Una sola pasada, cacheada: categoría -> canales.
async function cargar() {
  if (todo) return todo;
  const mapa = new Map();

  for (const archivo of LISTAS) {
    let canales = [];
    try { canales = await leer(archivo); } catch (e) { log("lista fallo " + archivo); continue; }
    log("lista " + archivo + " n=" + canales.length);

    for (const c of canales) {
      const k = llave(c.grupo);
      if (!mapa.has(k)) mapa.set(k, { titulo: c.grupo, canales: [] });
      mapa.get(k).canales.push(c);
    }
  }

  todo = [...mapa.entries()]
    .sort((a, b) => b[1].canales.length - a[1].canales.length)
    .map(([k, v]) => ({ id: k, titulo: v.titulo, canales: v.canales }));

  log("categorias=" + todo.length + " canales=" + todo.reduce((n, c) => n + c.canales.length, 0));
  return todo;
}

function item(cat, idx, e) {
  return {
    id: cat + "-" + idx,
    ref: "C|" + cat + "|" + idx,
    title: e.nombre || "Canal " + (idx + 1),
    poster: e.logo || undefined,
    kind: "live",
  };
}

export async function home() {
  const cats = await cargar();
  if (!cats.length) throw kino.error("unavailable", "sin listas", {
    userMessage: "No se pudieron cargar las listas.",
  });
  return cats.map((c) => ({
    id: c.id,
    title: c.titulo + " (" + c.canales.length + ")",
    genre: "live",
    items: c.canales.slice(0, 80).map((e, i) => item(c.id, i, e)),
  }));
}

export async function search(q) {
  const t = String((q && q.q) || (typeof q === "string" ? q : "") || "").trim().toLowerCase();
  if (!t) return [];
  const cats = await cargar();
  const out = [];
  for (const c of cats) {
    for (let i = 0; i < c.canales.length; i++) {
      if (out.length >= 80) break;
      if ((c.canales[i].nombre || "").toLowerCase().indexOf(t) >= 0) out.push(item(c.id, i, c.canales[i]));
    }
  }
  log("buscar " + t + " n=" + out.length);
  return out;
}

export async function resolve(ref) {
  const p = String(ref).split("|");
  const cat = p[1];
  const idx = parseInt(p[2], 10);
  const cats = await cargar();
  const c = cats.find((x) => x.id === cat);
  const e = c && c.canales[idx];
  if (!e) throw kino.error("not_found", "canal invalido");

  log("resolve " + e.nombre);
  return {
    url: e.url,
    headers: { "User-Agent": UA, Referer: origen(e.url) + "/", Accept: "*/*" },
    label: e.nombre,
    mime: /\.m3u8(\?|$)/i.test(e.url) ? HLS : undefined,
  };
}