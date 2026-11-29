// Pelisjuanita TV para Kino. Canales en vivo.
// Token: sha256(cert:paquete::seed:minutoEpoch).minutoEpoch
// Canales: DASH + ClearKey; se prefiere la variante HLS del mismo CDN

const VERSION_PLUGIN = "1.6.2";

const BASE = "https://pelisjuanita.com/tv/app";
const ORIGEN = "https://pelisjuanita.com";
const CERT = "9381e4d77c1d42a3d02472331249bed8e76a8df6af7082214ea8fcfc30aa653d";
const PKG  = "com.pelisjuanita.app";
const UA   = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36";
const HDR  = { "User-Agent": UA, Accept: "application/json" };
const CACHE_KEY = "canales";
const CACHE_MS = 30 * 60 * 1000;
const SEED_TTL = 3600000;

const HOME_VARIANTES = [
  { ruta: "home.php?q=&pagina=", pags: 3 },
  { ruta: "home.php?tipo=TV&q=&pagina=", pags: 2 },
  { ruta: "home.php?q=TV&pagina=", pags: 1 }
];

const RUTAS = [
  "canales_json.php", "canales.php", "live.php", "tv.php", "canales.json",
  "lista_canales.php", "canales_tv.php", "tv_json.php", "en_vivo.php", "vivo.php"
];

const DETALLES = [
  "canal.php?slug=", "tv.php?slug=", "canales.php?slug=", "live.php?slug=",
  "ver.php?slug=", "player.php?slug=", "tv_channel.php?slug="
];

const PAGINAS = ["canal/", "canales/", "tv/", "en-vivo/", "vivo/"];

const VIVO = /^(TV|CANAL|CANALES|LIVE|CHANNEL|ENVIVO|EN VIVO|DIRECTO|STREAM)$/i;
const SECCION_VIVA = /tv|vivo|canal|directo|live|se[ñn]al/i;
const CAMPOS_URL = ["m3u8", "hls", "url", "stream", "dash", "mpd", "key", "key2", "embed"];

let diag = [];

function enc(v) { return encodeURIComponent(String(v)); }

/* ---------- token ---------- */

async function seed() {
  const guardado = await kino.storage.get("seed");
  const cuando = Number(await kino.storage.get("seed_at")) || 0;
  if (guardado && Date.now() - cuando < SEED_TTL) return guardado;
  let s = "pj_sec_seed_2026_init";
  try {
    const r = await kino.fetch(BASE + "/version.php", { headers: HDR, timeoutMs: 10000 });
    if (r.ok) {
      const j = r.json();
      if (j && j.sec_seed) s = String(j.sec_seed);
    }
  } catch (e) {
    diag.push("version.php red");
  }
  await kino.storage.set("seed", s);
  await kino.storage.set("seed_at", String(Date.now()));
  return s;
}

async function token() {
  const s = await seed();
  const min = Math.floor(Date.now() / 60000);
  const h = await kino.crypto.hash("sha256", CERT + ":" + PKG + "::" + s + ":" + min);
  return "app_version=8&pj_token=" + enc(h + "." + min);
}

async function api(ruta, extra, espera) {
  await kino.sleep(0);
  for (let i = 0; i < 2; i++) {
    const sep = ruta.indexOf("?") >= 0 ? "&" : "?";
    const url = BASE + "/" + ruta + (extra ? "&" + extra : "") + sep + (await token());
    const r = await kino.fetch(url, { headers: HDR, timeoutMs: espera || 10000 });
    if (r.status === 403) {
      await kino.storage.set("seed", "");
      await kino.storage.set("seed_at", "0");
      continue;
    }
    if (!r.ok) throw kino.error("unavailable", ruta + " " + r.status);
    return r.json();
  }
  throw kino.error("auth_required", "token");
}

/* ---------- ClearKey ---------- */

function hex32(v) {
  const s = String(v || "").trim().toLowerCase();
  return /^[0-9a-f]{32}$/.test(s) ? s : "";
}

function kidDe(k) {
  return String(k || "").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5").toLowerCase();
}

function drmDe(c) {
  if (!c) return null;
  const kid = hex32(c.key) || hex32(c.keyId) || hex32(c.kid);
  const val = hex32(c.key2) || hex32(c.k) || hex32(c.keyHex);
  if (!kid || !val || kid === val) return null;
  const k = kidDe(kid);
  return [{ type: "clearkey", kid: k, key: val, keys: { [k]: val } }];
}

/* ---------- utilidades de video ---------- */

function esHls(url) {
  return /\.m3u8(\?|$)/i.test(url) || /\/hls\//i.test(url) || /master\.m3u8/i.test(url);
}

function esDash(url) {
  return /\.mpd(\?|$)/i.test(url);
}

function esDirecto(url) {
  return esHls(url) || esDash(url) || /\.(mp4|mkv|webm|m4v|mov)(\?|$)/i.test(url);
}

function esBasura(url) {
  return /imasdk|ads-twitter|doubleclick|google-analytics|jwpltx|googletag|pubads|prebid|\/vast|banner|pixel|analytics/i.test(url);
}

function streamDe(url, drm, headers) {
  const st = { url };
  if (esHls(url)) st.mime = "application/vnd.apple.mpegurl";
  else if (esDash(url)) st.mime = "application/dash+xml";
  else if (/\.mp4(\?|$)/i.test(url)) st.mime = "video/mp4";
  if (drm && drm.length) st.drm = drm;
  if (headers) st.headers = headers;
  return st;
}

function cabecerasCdn() {
  return { "User-Agent": UA, Referer: ORIGEN + "/", Origin: ORIGEN };
}

/* ---------- variantes HLS ---------- */

function candidatosHls(url) {
  const out = [];
  const sinQ = String(url || "").replace(/\?.*$/, "");
  const corte = sinQ.lastIndexOf("/");
  if (corte < 8) return out;
  const dir = sinQ.slice(0, corte);
  const file = sinQ.slice(corte + 1).replace(/\.(mpd|m3u8)$/i, "");
  const empuja = (u) => { if (u && out.indexOf(u) < 0) out.push(u); };

  const dirs = [
    dir.replace(/dash_enc_C/gi, "hls_enc_C"),
    dir.replace(/dash_enc_C/gi, "hls_C"),
    dir.replace(/dash_enc_C/gi, "hls_clear_C"),
    dir.replace(/dash/gi, "hls"),
    dir.replace(/_dash_/gi, "_hls_"),
    dir.replace(/dash_enc/gi, "hls_enc"),
    dir + "_hls"
  ];
  for (const d of dirs) {
    empuja(d + "/" + file + ".m3u8");
    empuja(d + "/index.m3u8");
    empuja(d + "/master.m3u8");
    empuja(d + "/playlist.m3u8");
  }
  return out;
}

async function buscarHls(url, espera) {
  const limite = Date.now() + (espera || 7000);
  const cands = candidatosHls(url).slice(0, 16);
  for (const c of cands) {
    if (Date.now() > limite) break;
    let r = null;
    try {
      r = await kino.fetch(c, { headers: cabecerasCdn(), timeoutMs: 5000 });
    } catch (e) {
      diag.push("hls red " + c.slice(-38));
      continue;
    }
    const t = r.ok ? String(r.text()).slice(0, 12) : "";
    diag.push("hls " + r.status + " " + c.slice(-42));
    if (r.ok && t.indexOf("#EXTM3U") >= 0) return c;
  }
  return "";
}

async function leerHls() {
  try { return JSON.parse((await kino.storage.get("hls")) || "{}") || {}; }
  catch (e) { return {}; }
}

async function guardarHls(m) {
  try { await kino.storage.set("hls", JSON.stringify(m)); } catch (e) {}
}

/* ---------- canales ---------- */

function textoDe(v) {
  if (!v) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "object" && typeof v.url === "string") return v.url.trim();
  return "";
}

function limpio(c, cat) {
  if (!c) return null;
  const nombre = String(c.nombre || c.titulo || c.name || "").trim();
  const slug = String(c.slug || c.id || "").trim();
  if (!nombre || !slug) return null;
  const dash = String(c.dash || c.mpd || "").trim();
  const hls = String(c.m3u8 || c.hls || "").trim();
  const plano = textoDe(c.url) || textoDe(c.stream);
  const embed = textoDe(c.embed) || textoDe(c.iframe);
  let url = "";
  if (hls) url = hls;
  else if (plano) url = plano;
  else if (dash) url = dash;
  const logo = String(c.logo || c.img_frente || c.img_fondo || "").trim();
  return {
    slug,
    nombre,
    categoria: String(c.categoria || cat || "").trim(),
    logo: /^https:/i.test(logo) ? logo : "",
    url,
    dash: esDash(url) ? url : "",
    drm: drmDe(c),
    embed,
    servidores: c.servidores || c.servidor || c.sources || null
  };
}

function parsear(texto) {
  let j = null;
  try { j = JSON.parse(texto); } catch (e) { return null; }
  if (Array.isArray(j)) return j;
  if (j && Array.isArray(j.canales)) return j.canales;
  if (j && Array.isArray(j.datos)) return j.datos;
  if (j && typeof j === "object") {
    const out = [];
    for (const k in j) if (Array.isArray(j[k])) out.push.apply(out, j[k]);
    if (out.length) return out;
  }
  return null;
}

async function probar(ruta, conToken) {
  const sep = ruta.indexOf("?") >= 0 ? "&" : "?";
  let cola = "app_version=8";
  if (conToken) {
    try { cola = await token(); } catch (e) { diag.push("token falla"); }
  }
  let r = null;
  try {
    r = await kino.fetch(BASE + "/" + ruta + sep + cola, {
      headers: Object.assign({ Referer: ORIGEN + "/" }, HDR),
      timeoutMs: 8000
    });
  } catch (e) {
    diag.push(ruta + " red");
    return null;
  }
  const texto = r.text();
  diag.push(ruta + (conToken ? " tok" : "") + " " + r.status + " " + String(texto).length);
  if (r.status === 403) {
    await kino.storage.set("seed", "");
    await kino.storage.set("seed_at", "0");
  }
  if (!r.ok) return null;
  const lista = parsear(texto);
  if (!lista || !lista.length) return null;
  diag.push("SIRVE " + ruta);
  return lista;
}

async function desdeHome(limite) {
  const out = [];
  const vistos = {};

  for (const v of HOME_VARIANTES) {
    if (Date.now() > limite) { diag.push("tiempo agotado en home"); break; }
    let nuevos = 0;
    const nums = [];
    for (let pag = 1; pag <= v.pags; pag++) nums.push(pag);
    // Las páginas se piden a la vez: antes iban una tras otra y Kino cortaba la llamada antes de terminar.
    const resp = await Promise.all(nums.map((pag) => api(v.ruta + pag, null, 8000).catch(() => { diag.push("home p" + pag + " fallo"); return null; })));
    for (let k = 0; k < resp.length; k++) {
      const j = resp[k];
      let n = 0;
      for (const sec of (j && j.sections) || []) {
        const cat = String(sec.categoria || "").trim();
        const secViva = SECCION_VIVA.test(cat);
        for (const d of sec.data || []) {
          const tipo = String(d.tipo || "").toUpperCase();
          const slug = String(d.slug || d.id || "").trim();
          if (!slug || vistos[slug]) continue;
          if (Number(d.temporadas) > 0) continue;
          if (!VIVO.test(tipo) && !(secViva && !tipo)) continue;
          const x = Object.assign({}, d);
          if (!x.categoria) x.categoria = cat;
          vistos[slug] = 1;
          out.push(x);
          n++;
          nuevos++;
        }
      }
      diag.push(v.ruta.split("?")[1].slice(0, 18) + (k + 1) + " -> " + n);
      if (out.length >= 500) break;
    }
    if (nuevos) break;
  }

  if (out.length) {
    const primero = out[0] || {};
    diag.push("campos: " + Object.keys(primero).join(",").slice(0, 170));
    for (const k of CAMPOS_URL) {
      if (!(k in primero)) continue;
      const txt = typeof primero[k] === "string" ? primero[k] : JSON.stringify(primero[k]);
      diag.push(k + "=" + String(txt || "").replace(/\s+/g, "").slice(0, 80).replace(/\?.*$/, "?…"));
    }
  }
  return out;
}

async function pedirCanales() {
  diag = [];
  const limite = Date.now() + 16000;

  try {
    const h = await desdeHome(limite - 2000);
    if (h.length) return h;
  } catch (e) {
    diag.push("home fallo");
  }

  const probadas = {};
  for (const ruta of RUTAS) {
    if (probadas[ruta]) continue;
    probadas[ruta] = 1;
    if (Date.now() > limite) { diag.push("tiempo agotado"); return null; }
    const a = await probar(ruta, true);
    if (a) return a;
    const b = await probar(ruta, false);
    if (b) return b;
  }
  return null;
}

let MEM = null; // lista en memoria (además de kino.storage)
async function traerCanales() {
  if (MEM && Date.now() - MEM.t < CACHE_MS && MEM.lista.length) return MEM.lista;
  let vieja = null;
  try {
    const guardado = await kino.storage.get(CACHE_KEY);
    if (guardado) {
      const c = JSON.parse(guardado);
      if (c && Array.isArray(c.lista) && c.lista.length) {
        vieja = c.lista;
        if (Date.now() - Number(c.t) < CACHE_MS) { MEM = { t: Number(c.t), lista: c.lista }; return c.lista; }
      }
    }
  } catch (e) {}
  const crudos = await pedirCanales();
  if (!crudos) {
    diag.push("ninguna fuente respondio");
    if (vieja) { kino.log("canales: sin red, uso la lista guardada (" + vieja.length + ")"); return vieja; }
    throw kino.error("unavailable", "canales", {
      userMessage: "La lista de canales no responde ahora. Prueba de nuevo en un rato."
    });
  }
  const lista = [];
  const vistos = {};
  for (const c of crudos) {
    const x = limpio(c);
    if (!x || vistos[x.slug]) continue;
    vistos[x.slug] = 1;
    lista.push(x);
  }
  if (!lista.length) {
    diag.push("json con " + crudos.length + " y 0 utiles");
    throw kino.error("not_found", "canales vacio", {
      userMessage: "La lista llego con otro formato. Abre el diagnostico."
    });
  }
  diag.push("utiles " + lista.length);
  kino.log("canales: " + lista.length + " leídos");
  MEM = { t: Date.now(), lista };
  try { await kino.storage.set(CACHE_KEY, JSON.stringify({ t: Date.now(), lista })); } catch (e) {}
  return lista;
}

function itemDe(x, numero, categoryId) {
  // Se mandan los dos juegos de nombres (title/poster y name/logo) porque Kino TV no dice cuál usa para los canales.
  const it = { kind: "live", id: "canal:" + x.slug, title: x.nombre, name: x.nombre, ref: "canal:" + x.slug, genre: "live", group: x.categoria || "General" };
  if (numero) it.number = numero;
  if (categoryId) it.categoryId = categoryId;
  if (x.logo) { it.poster = x.logo; it.logo = x.logo; }
  return it;
}

function diagItems() {
  const out = [];
  let n = 1;
  for (const d of diag) {
    out.push({ kind: "live", id: "diag:" + n, number: n, title: String(d).slice(0, 110), genre: "live" });
    n++;
    if (n > 20) break;
  }
  if (!out.length) out.push({ kind: "live", id: "diag:0", number: 1, title: "sin intentos", genre: "live" });
  return out;
}

/* ---------- catálogo ---------- */

export async function liveCategories() {
  await kino.sleep(0);
  let lista = [];
  try { lista = await traerCanales(); }
  catch (e) {
    kino.log("liveCategories: sin canales (" + String((e && (e.code || e.message)) || e).slice(0, 60) + ")");
    return [{ id: "cat:diag", title: "PRUEBA", name: "PRUEBA", genre: "live" }];
  }
  const cuenta = new Map();
  for (const x of lista) {
    const g = x.categoria || "General";
    cuenta.set(g, (cuenta.get(g) || 0) + 1);
  }
  const cats = [{ id: "cat:todos", title: "Todos", name: "Todos", genre: "live" }];
  for (const [g] of cuenta) {
    cats.push({ id: "cat:" + enc(g), title: g, name: g, genre: "live" });
    if (cats.length >= 60) break;
  }
  cats.push({ id: "cat:diag", title: "PRUEBA", name: "PRUEBA", genre: "live" });
  kino.log("liveCategories: " + lista.length + " canales, " + cats.length + " categorías");
  return cats;
}

function categoriaDe(arg) {
  if (typeof arg === "string") return arg;
  if (!arg || typeof arg !== "object") return "";
  for (const k of ["categoryId", "category", "categoria", "id", "cat"]) {
    const v = arg[k];
    if (typeof v === "string" && v) return v;
    if (v && typeof v === "object" && typeof v.id === "string") return v.id;
  }
  return "";
}

export async function liveChannels(arg) {
  await kino.sleep(0);
  let crudo = "";
  try { crudo = typeof arg === "string" ? arg : JSON.stringify(arg); } catch (e) {}
  const categoryId = categoriaDe(arg);
  kino.log("liveChannels: pidieron " + String(crudo).slice(0, 100) + " -> categoría '" + categoryId + "'");
  if (categoryId === "cat:diag") {
    if (!diag.length) {
      try { await traerCanales(); } catch (e) {}
    }
    return { items: diagItems() };
  }
  let lista = [];
  try { lista = await traerCanales(); }
  catch (e) { return { items: diagItems() }; }
  let grupo = "";
  if (categoryId.indexOf("cat:") === 0) { try { grupo = decodeURIComponent(categoryId.slice(4)); } catch (e) { grupo = categoryId.slice(4); } }
  const items = [];
  let num = 1;
  for (const x of lista) {
    if (grupo && grupo !== "todos" && (x.categoria || "General") !== grupo) continue;
    items.push(itemDe(x, num, categoryId));
    num = num > 9999 ? 1 : num + 1;
    if (items.length >= 500) break;
  }
  kino.log("liveChannels: " + items.length + " canales" + (items[0] ? " (primero: " + String(items[0].title).slice(0, 30) + ")" : ""));
  if (!items.length) return { items: diagItems() };
  return { items };
}

export async function home() {
  await kino.sleep(0);
  let lista = [];
  try { lista = await traerCanales(); }
  catch (e) {
    return [{ id: "canales-diag", title: "PRUEBA", genre: "live", items: diagItems() }];
  }
  const fila = [];
  let num = 1;
  for (const x of lista) {
    fila.push(itemDe(x, num));
    num = num > 9999 ? 1 : num + 1;
    if (fila.length >= 60) break;
  }
  if (!fila.length) return [];
  return [{ id: "canales-vivo", title: "Canales en vivo", genre: "live", items: fila }];
}

export async function search(arg) {
  await kino.sleep(0);
  const q = String((arg && (arg.query || arg.q)) || arg || "").trim().toLowerCase();
  if (!q) return { items: [] };
  let lista = [];
  try { lista = await traerCanales(); }
  catch (e) { return { items: diagItems() }; }
  const items = [];
  for (const x of lista) {
    if (x.nombre.toLowerCase().indexOf(q) < 0) continue;
    items.push(itemDe(x, 0));
    if (items.length >= 100) break;
  }
  return { items };
}

/* ---------- reproducción ---------- */

async function detalleCanal(slug, limite) {
  for (const ruta of DETALLES) {
    if (Date.now() > limite) break;
    let j = null;
    try { j = await api(ruta + enc(slug), null, 6000); }
    catch (e) { continue; }
    const d = (j && (j.datos || j.canal || j)) || {};
    const embed = textoDe(d.embed) || textoDe(d.iframe);
    const urls = [];
    const directa = String(d.m3u8 || d.hls || "").trim() || textoDe(d.url);
    if (directa) urls.push(directa);
    const dash = String(d.dash || d.mpd || "").trim();
    if (dash) urls.push(dash);
    diag.push(ruta.replace("?slug=", "") + " u" + urls.length);
    if (urls.length || embed) return { urls, embed, drm: drmDe(d) };
  }
  return { urls: [], embed: "", drm: null };
}

async function capturar(url, espera) {
  await kino.sleep(0);
  const r = await kino.browser.capture(url, {
    captureAll: kino.browser.captureAll === true,
    timeoutMs: espera || 8000
  });
  const cands = [];
  const meter = (v, h) => {
    if (!v) return;
    if (typeof v === "string") { cands.push({ url: v, headers: h }); return; }
    if (Array.isArray(v)) { for (const x of v) meter(x, h); return; }
    if (typeof v !== "object") return;
    if (typeof v.url === "string") cands.push({ url: v.url, headers: v.headers, mime: v.mime });
    for (const k of ["urls", "media", "items", "requests", "streams", "sources", "data"]) meter(v[k], v.headers);
  };
  meter(r, null);
  for (const c of cands) {
    if (!c.url || esBasura(c.url)) continue;
    if (esDirecto(c.url)) return { url: c.url, headers: c.headers, mime: c.mime };
  }
  for (const c of cands) {
    if (c.url && !esBasura(c.url)) return { url: c.url, headers: c.headers, mime: c.mime };
  }
  return null;
}

export async function resolve(ref) {
  await kino.sleep(0);
  const s = String(ref || "");
  if (s.indexOf("canal:") !== 0) throw kino.error("not_found", "ref");
  const slug = s.slice(6);
  kino.log("canal v" + VERSION_PLUGIN + " " + slug);

  const lista = await traerCanales();
  const x = lista.find((c) => c.slug === slug);
  if (!x) throw kino.error("not_found", "canal", {
    userMessage: "Ese canal ya no está en la lista."
  });

  const cabeceras = cabecerasCdn();
  const mapa = await leerHls();
  if (mapa[slug]) return streamDe(mapa[slug], null, cabeceras);

  if (x.url && esHls(x.url)) return streamDe(x.url, null, cabeceras);

  if (x.url && esDash(x.url)) {
    const hls = await buscarHls(x.url, 7000);
    if (hls) {
      mapa[slug] = hls;
      await guardarHls(mapa);
      diag.push("hls elegido " + hls.slice(-40));
      return streamDe(hls, null, cabeceras);
    }
    return streamDe(x.url, x.drm, cabeceras);
  }

  if (x.url) return streamDe(x.url, x.drm, cabeceras);

  if (x.servidores) {
    try {
      const urls = await decifrar(x.servidores);
      if (urls.length) {
        const u = urls.find(esHls) || urls.find(esDirecto) || urls[0];
        return streamDe(u, x.drm, cabeceras);
      }
    } catch (e) {}
  }

  let det = { urls: [], embed: x.embed, drm: null };
  try { det = await detalleCanal(slug, Date.now() + 8000); }
  catch (e) {}

  if (det.urls.length) {
    const u = det.urls.find(esHls) || det.urls.find(esDirecto) || det.urls[0];
    return streamDe(u, det.drm || x.drm, cabeceras);
  }

  const embed = det.embed || x.embed;
  if (embed) {
    if (typeof kino.browser !== "object") {
      throw kino.error("unavailable", "sin navegador", {
        userMessage: "Necesitas actualizar la app para abrir este canal."
      });
    }
    const destino = embed.startsWith("http") ? embed : BASE + "/" + embed.replace(/^\/+/, "");
    const cap = await capturar(destino, 8000);
    if (cap) {
      const out = streamDe(cap.url, det.drm || x.drm, cabeceras);
      if (cap.mime) out.mime = cap.mime;
      return out;
    }
  }

  if (typeof kino.browser === "object") {
    for (const p of PAGINAS) {
      const cap = await capturar(ORIGEN + "/" + p + enc(slug), 7000);
      if (cap) {
        const out = streamDe(cap.url, det.drm || x.drm, cabeceras);
        if (cap.mime) out.mime = cap.mime;
        diag.push("pagina " + p);
        return out;
      }
    }
  }

  throw kino.error("unavailable", "sin media", {
    userMessage: "El canal " + x.nombre + " no entrega imagen ahora. Prueba otro."
  });
}

/* ---------- pantalla ---------- */

function en(ctx) { return String((ctx && ctx.lang) || kino.lang || "").startsWith("en"); }
function t(es, ingles, ctx) { return en(ctx) ? ingles : es; }

function barra(titulo, ctx) {
  return {
    type: "AppBar", mergeWithKinoBar: true, dense: true, title: titulo,
    leading: {
      type: "IconButton", icon: "close",
      labelText: t("Cerrar", "Close", ctx), labelTextEn: "Close",
      onPressed: { close: true }
    }
  };
}

export async function screen(ctx) {
  await kino.sleep(0);
  const c = ctx || {};
  const state = c.state || {};
  const lineas = state.lineas || diag;
  const kids = [];

  kids.push({ type: "Text", text: "versión: " + VERSION_PLUGIN, style: "caption", canRequestFocus: true });
  kids.push({
    type: "Text",
    text: t("Cada línea dice qué ruta respondió, con qué código y cuántos bytes.",
           "Each line shows what route answered, with what code and how many bytes.", c),
    canRequestFocus: true
  });
  kids.push({
    type: "ElevatedButton",
    labelText: t("Probar de nuevo", "Try again", c), labelTextEn: "Try again",
    onPressed: { event: "probar" }
  });
  kids.push({
    type: "ElevatedButton",
    labelText: t("Probar HLS", "Test HLS", c), labelTextEn: "Test HLS",
    onPressed: { event: "probarHls" }
  });
  kids.push({
    type: "ElevatedButton",
    labelText: t("Probar reproducción", "Test playback", c), labelTextEn: "Test playback",
    onPressed: { event: "probarPlay" }
  });
  if (state.total !== undefined) {
    kids.push({ type: "Text", text: t("Canales leídos: ", "Channels read: ", c) + state.total, canRequestFocus: true });
  }
  if (!lineas.length) {
    kids.push({ type: "Text", text: t("Todavía no hay intentos.", "No attempts yet.", c), canRequestFocus: true });
  }
  for (const d of lineas.slice(0, 45)) {
    kids.push({ type: "Text", text: String(d).slice(0, 170), style: "caption", canRequestFocus: true });
  }

  return {
    type: "Scaffold",
    appBar: barra(t("Diagnóstico", "Diagnostics", c), c),
    body: { type: "SingleChildScrollView", children: [{ type: "Column", padding: 16, gap: 10, children: kids }] }
  };
}

export async function screenEvent(ev) {
  await kino.sleep(0);
  const e = ev || {};
  const name = e.name;

  if (name === "open" || name === "probar") {
    if (name === "probar") {
      try { await kino.storage.set(CACHE_KEY, ""); } catch (x) {}
    }
    let total = 0;
    try {
      const lista = await traerCanales();
      total = lista.length;
    } catch (x) {}
    return { state: { lineas: diag.slice(), total } };
  }

  if (name === "probarHls") {
    let lista = [];
    try { lista = await traerCanales(); } catch (x) {}
    const lineas = ["versión: " + VERSION_PLUGIN];
    if (!lista.length) {
      lineas.push("sin canales para probar");
      return { state: { lineas, total: 0 } };
    }
    const x = lista[0];
    lineas.push("hls de: " + x.nombre);
    if (!x.dash) {
      lineas.push("sin dash que convertir");
      return { state: { lineas, total: lista.length } };
    }
    const cands = candidatosHls(x.dash);
    lineas.push("candidatas: " + cands.length);
    const hls = await buscarHls(x.dash, 13000);
    if (hls) {
      const mapa = await leerHls();
      mapa[x.slug] = hls;
      await guardarHls(mapa);
      lineas.push("ENCONTRADA: " + hls.slice(0, 110));
    } else {
      lineas.push("ninguna HLS sirvio");
    }
    return { state: { lineas: lineas.concat(diag.slice(-16)), total: lista.length } };
  }

  if (name === "probarPlay") {
    let lista = [];
    try { lista = await traerCanales(); } catch (x) {}
    if (!lista.length) return { state: { lineas: diag.concat("sin canales para probar"), total: 0 } };
    const x = lista[0];
    let ok = null;
    let fallo = null;
    try { ok = await resolve("canal:" + x.slug); }
    catch (err) { fallo = err; }
    const lineas = diag.slice(-18);
    lineas.push("probando: " + x.nombre);
    if (ok) {
      lineas.push("SALIO: " + String(ok.url).slice(0, 110));
      lineas.push("mime: " + (ok.mime || "-"));
      lineas.push("drm: " + (ok.drm && ok.drm.length ? ok.drm[0].type : "ninguno"));
    } else {
      lineas.push("FALLO: " + String((fallo && (fallo.code || fallo.message)) || fallo));
    }
    return { state: { lineas, total: lista.length } };
  }

  if (name === "back") return { route: { pop: true } };
  return null;
}