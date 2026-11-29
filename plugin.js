// Pelisjuanita TV para Kino. Canales en vivo.
// Token: sha256(cert:paquete::seed:minutoEpoch).minutoEpoch
// Servidores: base64(base64) -> AES-256-CBC (llave e IV fijos del sitio) -> JSON

const VERSION_PLUGIN = "1.1.0";

const BASE = "https://pelisjuanita.com/tv/app";
const ORIGEN = "https://pelisjuanita.com";
const CERT = "9381e4d77c1d42a3d02472331249bed8e76a8df6af7082214ea8fcfc30aa653d";
const PKG  = "com.pelisjuanita.app";
const VK   = "TuClaveSecretaSuperSeguraParaServidores2026!#".slice(0, 32);
const KK   = "1234567890123456";
const UA   = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36";
const HDR  = { "User-Agent": UA, Accept: "application/json" };
const CACHE_KEY = "canales";
const CACHE_MS = 10 * 60 * 1000;
const SEED_TTL = 3600000;

const RUTAS = ["canales_json.php", "canales.php", "live.php", "tv.php", "canales.json"];
const DETALLES = ["tv.php?slug=", "canales.php?slug=", "live.php?slug=", "tv_channel.php?slug=",
  "channels.php?slug=", "series.php?slug=", "movies.php?slug="];

const VIVO = /^(TV|CANAL|CANALES|LIVE|CHANNEL|ENVIVO|EN VIVO|DIRECTO|STREAM)$/i;
const BUENOS = /vimeus|vimeos|callistanise|vidhide|voe\.sx|streamtape|hglink/i;

let diag = [];

function enc(v) { return encodeURIComponent(String(v)); }

/* ---------- token ---------- */

async function seed() {
  const guardado = await kino.storage.get("seed");
  const cuando = Number(await kino.storage.get("seed_at")) || 0;
  if (guardado && Date.now() - cuando < SEED_TTL) return guardado;
  let s = "pj_sec_seed_2026_init";
  try {
    const r = await kino.fetch(BASE + "/version.php", { headers: HDR, timeoutMs: 12000 });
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
    const r = await kino.fetch(url, { headers: HDR, timeoutMs: espera || 12000 });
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

/* ---------- servidores cifrados ---------- */

async function descifrarTexto(txt) {
  const limpio = String(txt).replace(/\s+/g, "");
  const intentos = [];
  try {
    const una = atob(limpio);
    if (una) intentos.push(una);
  } catch (e) {}
  intentos.push(limpio);

  for (const data of intentos) {
    try {
      const plano = await kino.crypto.decrypt("aes-256-cbc", {
        key: VK, iv: KK, data,
        keyEncoding: "utf8", ivEncoding: "utf8",
        inputEncoding: "base64", outputEncoding: "utf8"
      });
      let arr = null;
      try {
        const j = JSON.parse(plano);
        if (Array.isArray(j)) arr = j;
        else if (j && Array.isArray(j.servidores)) arr = j.servidores;
        else if (j) arr = [j];
      } catch (e) {
        const urls = String(plano || "").match(/https?:\/\/[^\s"'<>\\]+/g) || [];
        arr = urls.length ? urls : null;
      }
      if (arr && arr.length) return arr;
    } catch (e) {}
  }
  return null;
}

function urlServidor(s) {
  if (typeof s === "string") return s.trim();
  if (!s) return "";
  for (const k of ["url", "enlace", "link", "servidor", "embed", "file", "server_url", "iframe", "stream", "player"]) {
    const v = s[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

async function decifrar(txt) {
  await kino.sleep(0);
  if (!txt) return [];
  let crudos = [];
  if (Array.isArray(txt)) {
    if (!txt.length) return [];
    if (typeof txt[0] !== "string") crudos = txt;
    else {
      for (const s of txt) {
        const r = await descifrarTexto(s);
        if (r) crudos.push.apply(crudos, r);
      }
    }
  } else if (typeof txt === "string") {
    crudos = (await descifrarTexto(txt)) || [];
  } else if (typeof txt === "object") {
    crudos = [txt];
  }
  const out = [];
  for (const c of crudos) {
    const u = urlServidor(c);
    if (!u) continue;
    if (out.indexOf(u) < 0) out.push(u);
  }
  return out;
}

/* ---------- utilidades de video ---------- */

function esHls(url) {
  return /\.m3u8(\?|$)/i.test(url) || /\/hls\//i.test(url) || /master\.m3u8/i.test(url);
}

function esDirecto(url) {
  return /\.(m3u8|mp4|mkv|webm|m4v|mov)(\?|$)/i.test(url);
}

function esBasura(url) {
  return /imasdk|ads-twitter|doubleclick|google-analytics|jwpltx|googletag|pubads|prebid|\/vast|banner|pixel|analytics/i.test(url);
}

function drmDe(key, key2) {
  const k = String(key || "").trim();
  const v = String(key2 || "").trim();
  if (!/^[0-9a-fA-F]{32}$/.test(k) || !/^[0-9a-fA-F]{32}$/.test(v)) return null;
  const kid = k.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5").toLowerCase();
  return [{ type: "clearkey", keys: { [kid]: v.toLowerCase() } }];
}

function streamDe(url, drm, headers) {
  const st = { url };
  if (esHls(url)) st.mime = "application/vnd.apple.mpegurl";
  else if (/\.mpd(\?|$)/i.test(url)) st.mime = "application/dash+xml";
  if (drm) st.drm = drm;
  if (headers) st.headers = headers;
  return st;
}

/* ---------- canales ---------- */

function limpio(c, cat) {
  if (!c) return null;
  const nombre = String(c.nombre || c.titulo || c.name || "").trim();
  const slug = String(c.slug || c.id || "").trim();
  if (!nombre || !slug) return null;
  const dash = String(c.dash || "").trim();
  const hls = String(c.m3u8 || c.hls || "").trim();
  const plano = String(c.url || c.stream || c.link || c.file || c.play || "").trim();
  const embed = String(c.embed || c.iframe || "").trim();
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
    drm: drmDe(c.key, c.key2),
    embed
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
      timeoutMs: 9000
    });
  } catch (e) {
    diag.push(ruta + (conToken ? " tok" : " sin") + " red");
    return null;
  }
  const texto = r.text();
  diag.push(ruta + (conToken ? " tok" : " sin") + " " + r.status + " " + String(texto).length);
  if (r.status === 403) {
    await kino.storage.set("seed", "");
    await kino.storage.set("seed_at", "0");
  }
  if (!r.ok) return null;
  const lista = parsear(texto);
  if (!lista || !lista.length) return null;
  diag.push("sirve " + ruta);
  return lista;
}

async function desdeHome() {
  const j = await api("home.php?q=&pagina=1", null, 12000);
  const out = [];
  for (const sec of (j && j.sections) || []) {
    const cat = String(sec.categoria || "").trim();
    for (const d of sec.data || []) {
      const tipo = String(d.tipo || "").toUpperCase();
      if (!VIVO.test(tipo)) continue;
      if (Number(d.temporadas) > 0) continue;
      const x = Object.assign({}, d);
      if (!x.categoria) x.categoria = cat;
      out.push(x);
    }
  }
  if (out.length) diag.push("home.php con " + out.length + " canales");
  return out;
}

async function pedirCanales() {
  diag = [];
  const limite = Date.now() + 15000;

  try {
    const h = await desdeHome();
    if (h.length) return h;
  } catch (e) {
    diag.push("home.php fallo");
  }

  for (const ruta of RUTAS) {
    if (Date.now() > limite) { diag.push("tiempo agotado"); return null; }
    const a = await probar(ruta, true);
    if (a) return a;
    const b = await probar(ruta, false);
    if (b) return b;
  }
  return null;
}

async function traerCanales() {
  const guardado = await kino.storage.get(CACHE_KEY);
  if (guardado) {
    try {
      const c = JSON.parse(guardado);
      if (c && Date.now() - Number(c.t) < CACHE_MS && Array.isArray(c.lista) && c.lista.length) return c.lista;
    } catch (e) {}
  }
  const crudos = await pedirCanales();
  if (!crudos) {
    diag.push("ninguna fuente respondio");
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
    diag.push("campos: " + Object.keys(crudos[0] || {}).join(","));
    throw kino.error("not_found", "canales vacio", {
      userMessage: "La lista llego con otro formato. Revisa el diagnostico."
    });
  }
  diag.push("utiles " + lista.length);
  try { await kino.storage.set(CACHE_KEY, JSON.stringify({ t: Date.now(), lista })); } catch (e) {}
  return lista;
}

function enLinea(x) {
  if (!x.url) return null;
  const s = streamDe(x.url, x.drm, { "User-Agent": UA, Referer: ORIGEN + "/" });
  s.label = "Directo";
  return s;
}

function itemDe(x, numero, categoryId) {
  const it = { kind: "live", id: "canal:" + x.slug, title: x.nombre, ref: "canal:" + x.slug, genre: "live" };
  if (numero) it.number = numero;
  if (categoryId) it.categoryId = categoryId;
  if (x.logo) it.poster = x.logo;
  const s = enLinea(x);
  if (s) it.stream = s;
  return it;
}

function diagItems() {
  const out = [];
  let n = 1;
  for (const d of diag) {
    out.push({ kind: "live", id: "diag:" + n, number: n, title: String(d).slice(0, 110), genre: "live" });
    n++;
    if (n > 14) break;
  }
  if (!out.length) out.push({ kind: "live", id: "diag:0", number: 1, title: "sin intentos", genre: "live" });
  return out;
}

/* ---------- catálogo ---------- */

export async function liveCategories() {
  await kino.sleep(0);
  let lista = [];
  try { lista = await traerCanales(); }
  catch (e) { return [{ id: "cat:diag", title: "PRUEBA", genre: "live" }]; }
  const cuenta = new Map();
  for (const x of lista) {
    const g = x.categoria || "General";
    cuenta.set(g, (cuenta.get(g) || 0) + 1);
  }
  const cats = [];
  for (const [g] of cuenta) {
    cats.push({ id: "cat:" + enc(g), title: g, genre: "live" });
    if (cats.length >= 60) break;
  }
  return cats.length ? cats : [{ id: "cat:todos", title: "Todos", genre: "live" }];
}

export async function liveChannels(arg) {
  await kino.sleep(0);
  const categoryId = typeof arg === "string" ? arg : String((arg && arg.categoryId) || "");
  if (categoryId === "cat:diag") {
    if (!diag.length) {
      try { await traerCanales(); } catch (e) {}
    }
    return { items: diagItems() };
  }
  let lista = [];
  try { lista = await traerCanales(); }
  catch (e) { return { items: diagItems() }; }
  const grupo = categoryId.indexOf("cat:") === 0 ? decodeURIComponent(categoryId.slice(4)) : "";
  const items = [];
  let num = 1;
  for (const x of lista) {
    if (grupo && grupo !== "todos" && (x.categoria || "General") !== grupo) continue;
    items.push(itemDe(x, num, categoryId));
    num = num > 9999 ? 1 : num + 1;
    if (items.length >= 500) break;
  }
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
  const t = String((arg && (arg.query || arg.q)) || arg || "").trim().toLowerCase();
  if (!t) return { items: [] };
  let lista = [];
  try { lista = await traerCanales(); }
  catch (e) { return { items: diagItems() }; }
  const items = [];
  for (const x of lista) {
    if (x.nombre.toLowerCase().indexOf(t) < 0) continue;
    items.push(itemDe(x, 0));
    if (items.length >= 100) break;
  }
  return { items };
}

/* ---------- reproducción ---------- */

async function detalleCanal(slug) {
  const cabeceras = { "User-Agent": UA, Referer: ORIGEN + "/" };
  for (const ruta of DETALLES) {
    let j = null;
    try { j = await api(ruta + enc(slug), null, 9000); }
    catch (e) { continue; }
    const d = (j && (j.datos || j.canal || j)) || {};
    const embed = String(d.embed || d.iframe || "").trim();
    let urls = [];
    const directa = String(d.m3u8 || d.hls || d.url || d.stream || "").trim();
    if (directa) urls.push(directa);
    const dash = String(d.dash || "").trim();
    if (dash) urls.push(dash);
    if (d.servidores) {
      const dec = await decifrar(d.servidores);
      urls = urls.concat(dec);
    }
    const drm = drmDe(d.key, d.key2);
    diag.push(ruta.replace("?slug=", "") + " " + urls.length + (embed ? " +embed" : ""));
    if (urls.length || embed) return { urls, embed, drm, cabeceras };
  }
  return { urls: [], embed: "", drm: null, cabeceras };
}

async function capturar(url, cabeceras) {
  await kino.sleep(0);
  const r = await kino.browser.capture(url, {
    captureAll: kino.browser.captureAll === true,
    timeoutMs: 15000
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
    if (esHls(c.url) || esDirecto(c.url)) return { url: c.url, headers: c.headers, mime: c.mime };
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

  const cabeceras = { "User-Agent": UA, Referer: ORIGEN + "/" };

  if (x.url) return streamDe(x.url, x.drm, cabeceras);

  let det = { urls: [], embed: x.embed, drm: null };
  try { det = await detalleCanal(slug); }
  catch (e) {}

  if (det.urls.length) {
    const u = det.urls.find(esHls) || det.urls.find(esDirecto) || det.urls[0];
    kino.log("canal " + slug + " -> " + String(u).slice(0, 140));
    return streamDe(u, det.drm || x.drm, cabeceras);
  }

  const embed = det.embed || x.embed;
  if (!embed) throw kino.error("not_found", "sin url", {
    userMessage: "Este canal no tiene enlace ahora."
  });

  if (typeof kino.browser !== "object") {
    throw kino.error("unavailable", "sin navegador", {
      userMessage: "Necesitas actualizar la app para abrir este canal."
    });
  }

  const destino = embed.startsWith("http") ? embed : BASE + "/" + embed.replace(/^\/+/, "");
  try {
    const cap = await capturar(destino, cabeceras);
    if (!cap) throw kino.error("unavailable", "sin media", {
      userMessage: "El canal " + x.nombre + " no entrega imagen ahora. Prueba otro."
    });
    const out = streamDe(cap.url, det.drm || x.drm, cabeceras);
    if (cap.mime) out.mime = cap.mime;
    kino.log("canal " + slug + " -> " + String(cap.url).slice(0, 140));
    return out;
  } catch (e) {
    const cod = String((e && e.code) || "");
    if (cod === "blocked") throw kino.error("unavailable", "blocked", {
      userMessage: "El canal " + x.nombre + " pide confirmar que eres humano. Prueba otro."
    });
    if (cod === "timeout" || cod === "busy") throw kino.error("unavailable", cod, {
      userMessage: "El canal " + x.nombre + " tardo demasiado. Prueba otro."
    });
    if (cod && cod !== "unavailable") throw e;
    throw kino.error("unavailable", "embed", {
      userMessage: "El canal " + x.nombre + " no abre ahora. Prueba otro."
    });
  }
}