const BASES = ["https://playlatam.site", "https://api.entrada-sur.workers.dev"];
const UA = "Ranger/4.9.4-17294ac0";
const VER = "186";
const HLS = "application/vnd.apple.mpegurl";
const enc = encodeURIComponent;
const TTL = 10 * 60 * 1000;

const RODATA = [0xe2,0x64,0x02,0x4e,0xde,0xa5,0x66,0x67,0xfb,0xa9,0xbc,0x61,0x2f,0xea,0xbd,0x6c,
                0x37,0x3d,0xe4,0x92,0x0c,0x20,0xe1,0xa3,0xbb,0x65,0x2e,0xfb,0x86,0x40,0x06,0x0f];
let LLAVE = null;
function llave() {
  if (!LLAVE) {
    let s = "";
    for (let i = 0; i < 32; i++) s += String.fromCharCode(RODATA[i] ^ (((i + 1) * 55 - 98) & 0xff));
    LLAVE = s;
  }
  return LLAVE;
}

const get = async (k) => { try { return await kino.storage.get(k); } catch (e) { return null; } };
const set = async (k, v) => { try { await kino.storage.set(k, v); } catch (e) {} };
const del = async (k) => { try { await kino.storage.remove(k); } catch (e) {} };
const saneado = (r) => String(r).replace(/[^A-Za-z0-9._~-]/g, "-").slice(0, 128);
const mimeDe = (u) => (/\.m3u8(\?|$)/i.test(u) ? HLS : "video/mp2t");
const esApi = (u) => /^https?:\/\/(playlatam\.site|api\.entrada-sur\.workers\.dev)\//i.test(u);

const PAISES = [
  { id: "pe", title: "Perú", country: "PE" },
  { id: "mx", title: "México", country: "MX" },
  { id: "co", title: "Colombia", country: "CO" },
  { id: "ar", title: "Argentina", country: "AR" },
  { id: "cl", title: "Chile", country: "CL" },
  { id: "ec", title: "Ecuador", country: "EC" },
  { id: "bo", title: "Bolivia", country: "BO" },
  { id: "ve", title: "Venezuela", country: "VE" },
  { id: "py", title: "Paraguay", country: "PY" },
  { id: "uy", title: "Uruguay", country: "UY" },
  { id: "cr", title: "Costa Rica", country: "CR" },
  { id: "pa", title: "Panamá", country: "PA" },
  { id: "gt", title: "Guatemala", country: "GT" },
  { id: "do", title: "Rep. Dominicana", country: "DO" },
  { id: "sv", title: "El Salvador", country: "SV" },
  { id: "hn", title: "Honduras", country: "HN" },
  { id: "ni", title: "Nicaragua", country: "NI" },
  { id: "pr", title: "Puerto Rico", country: "PR" },
  { id: "us", title: "Estados Unidos", country: "US" },
  { id: "es", title: "España", country: "ES" },
];

function marca() {
  try {
    const u = kino.crypto.uuid().replace(/-/g, "");
    if (u && u.length >= 32) return u.slice(0, 32);
  } catch (e) {}
  let s = "";
  const abc = "0123456789abcdef";
  for (let i = 0; i < 32; i++) s += abc.charAt(Math.floor(Math.random() * 16));
  return s;
}

async function aparato() {
  let a = await get("aparato");
  if (!a || String(a).length !== 32) { a = marca(); await set("aparato", a); }
  return a;
}

function textoDeHtml(h) {
  const m = /<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(h);
  const t = m ? m[1] : h;
  return t.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

async function traer(path, headers) {
  const pref = Number(await get("base"));
  const orden = [0, 1];
  if (pref === 0 || pref === 1) orden.sort((a, b) => (a === pref ? -1 : b === pref ? 1 : 0));
  let ultimo = null;
  for (const i of orden) {
    const url = BASES[i] + path;
    let caido = false;
    try {
      const r = await kino.fetch(url, { headers });
      const body = await r.text();
      try { kino.log("fetch " + i + " " + path.split("?")[0] + "=" + r.status + (r.status !== 200 ? " " + String(body).replace(/\s+/g, " ").slice(0, 80) : "")); } catch (e) {}
      if (r.status === 200) { if (pref !== i) await set("base", i); return { status: 200, body }; }
      ultimo = { status: r.status, body };
      if (r.status === 403 && /vpn/i.test(body)) return ultimo;
      if (r.status !== 0) { if (pref !== i) await set("base", i); return ultimo; }
      caido = true;
    } catch (e) {
      caido = true; ultimo = { status: 0, body: "" };
      try { kino.log("fetch fallo " + i + " " + path.split("?")[0] + " " + ((e && (e.code || e.message)) || e)); } catch (e2) {}
    }
    if (!caido) continue;
    try {
      const p = await kino.browser.page(url, { timeoutMs: 20000 });
      const body = textoDeHtml(p.html);
      if (p.status === 200 && body.trim().startsWith("{")) { if (pref !== i) await set("base", i); return { status: 200, body }; }
      ultimo = { status: p.status || 0, body };
    } catch (e) {
      try { kino.log("page fallo " + ((e && e.code) || e)); } catch (e2) {}
    }
  }
  if (ultimo) return ultimo;
  throw kino.error("unavailable", "ninguna base respondió");
}

async function cred() {
  const saved = await get("cred");
  if (saved) {
    try {
      const c = JSON.parse(saved);
      if (c && c.caduca * 1000 > Date.now() + 60000) return c.cred || "";
    } catch (e) {}
  }
  const sin = Number(await get("sincred"));
  if (sin && sin > Date.now()) { try { kino.log("sin credencial hasta " + new Date(sin).toISOString()); } catch (e) {} return ""; }
  const ap = await aparato();
  try {
    const r = await traer("/registrar", {
      headers: { "X-Llave": llave(), "X-Aparato": ap, "X-App-Version": VER, Accept: "*/*", "User-Agent": UA },
    });
    try { kino.log("registrar estado=" + r.status); } catch (e) {}
    if (r.status === 200) {
      const j = JSON.parse(r.body);
      if (j && j.credencial) {
        const dias = Math.max(1, Number(j.dura_dias) || 180);
        await set("cred", JSON.stringify({ cred: j.credencial, caduca: Math.floor(Date.now() / 1000) + dias * 86400 - 3600 }));
        await del("sincred");
        return j.credencial;
      }
    }
  } catch (e) {
    try { kino.log("registrar fallo " + ((e && e.message) || e)); } catch (e2) {}
  }
  await set("sincred", Date.now() + 6 * 3600 * 1000);
  return "";
}

async function api(path, retry = true) {
  const c = await cred();
  const ap = await aparato();
  const h = { "X-Llave": llave(), "X-Aparato": ap, "X-App-Version": VER, Accept: "*/*", "User-Agent": UA };
  if (c) h["X-Cred"] = c;
  let r = null;
  for (let i = 0; i < 2; i++) {
    r = await traer(path, h);
    if (r.status === 401 && retry) { await del("cred"); await del("sincred"); return api(path, false); }
    if (r.status === 403 || r.status >= 500 || r.status === 0) { await kino.sleep(600 + i * 900); continue; }
    break;
  }
  if (r.status === 401) throw kino.error("auth_required", "credencial rechazada");
  if (r.status === 403) {
    if (/vpn/i.test(r.body)) throw kino.error("unavailable", "vpn", { userMessage: "Apaga la VPN y vuelve a intentarlo" });
    throw kino.error("unavailable", "403");
  }
  if (r.status === 404) throw kino.error("not_found", "404");
  if (r.status === 429) throw kino.error("rate_limited");
  if (r.status !== 200) throw kino.error("unavailable", "la fuente respondió " + r.status);
  try { return JSON.parse(r.body); } catch (e) { throw kino.error("unavailable", "respuesta no json"); }
}

function canalesDe(j) {
  const arr = [];
  const visto = new Set();
  const recorre = (o, d) => {
    if (!o || d > 4) return;
    if (Array.isArray(o)) { o.forEach((v) => recorre(v, d + 1)); return; }
    if (typeof o !== "object") return;
    const id = o.id || o.canal_id || o.clave;
    const nom = o.nombre || o.titulo || o.name;
    if (id && nom && !visto.has(String(id))) {
      visto.add(String(id));
      arr.push(o);
    }
    Object.values(o).forEach((v) => recorre(v, d + 1));
  };
  recorre(j, 0);
  return arr;
}

function primeraUrl(o, d = 0) {
  if (d > 3 || o == null) return null;
  if (typeof o === "string") return /^https?:\/\//i.test(o) ? o : null;
  if (Array.isArray(o)) {
    for (const v of o) { const u = primeraUrl(v, d + 1); if (u) return u; }
    return null;
  }
  if (typeof o !== "object") return null;
  for (const [k, v] of Object.entries(o)) {
    if (/logo|cartel|fondo|poster|img|imagen/i.test(k)) continue;
    const u = primeraUrl(v, d + 1);
    if (u) return u;
  }
  return null;
}

async function lista(pais) {
  const k = "can:" + pais;
  const c = await get(k);
  if (c) {
    try {
      const o = JSON.parse(c);
      if (o && o.ts && Date.now() - o.ts < TTL && Array.isArray(o.v)) return o.v;
    } catch (e) {}
  }
  const j = await api("/canales?pais=1&pais_app=" + enc(pais) + "&dev=0");
  try { kino.log("canales " + pais + " respuesta=" + Object.keys(j || {}).slice(0, 8).join(",")); } catch (e) {}
  const v = canalesDe(j).map((o) => ({
    id: String(o.id || o.canal_id || o.clave),
    nombre: o.nombre || o.titulo || o.name,
    logo: o.logo || o.imagen || o.icono,
    url: primeraUrl(o),
  }));
  await set(k, JSON.stringify({ ts: Date.now(), v }));
  return v;
}

export async function home() {
  return [];
}

export async function liveCategories() {
  return PAISES;
}

export async function liveChannels({ categoryId, cursor }) {
  const p = PAISES.find((x) => x.id === categoryId) || PAISES[0];
  await set("ultimo", p.country);
  const v = await lista(p.country);
  const items = v.slice(0, 500).map((c) => ({
    id: saneado("c-" + c.id),
    title: c.nombre,
    categoryId: p.id,
    ref: "live|" + c.id,
    logo: c.logo && /^https?:/i.test(c.logo) ? c.logo : undefined,
  }));
  return { channels: items, items, next: null };
}

export async function liveSearch({ query }) {
  const q = String(query || "").toLowerCase().trim();
  if (q.length < 2) return [];
  const pais = (await get("ultimo")) || "PE";
  const v = await lista(pais);
  const items = v
    .filter((c) => String(c.nombre).toLowerCase().includes(q))
    .slice(0, 100)
    .map((c) => ({ id: saneado("c-" + c.id), title: c.nombre, ref: "live|" + c.id, logo: c.logo }));
  return { channels: items, items, next: null };
}

export async function resolve(ref) {
  const s = String(ref);
  const id = s.indexOf("|") >= 0 ? s.split("|")[1] : s.slice(5);
  if (!id) throw kino.error("not_found", "ref sin id");
  const headers = { "User-Agent": UA };

  const pais = (await get("ultimo")) || "PE";
  let v = [];
  try { v = await lista(pais); } catch (e) {}
  let ch = v.find((c) => c.id === id);
  if (!ch) {
    for (const p of PAISES) {
      try {
        const w = await lista(p.country);
        const f = w.find((c) => c.id === id);
        if (f) { ch = f; break; }
      } catch (e) {}
    }
  }

  if (ch && ch.url) {
    if (esApi(ch.url)) {
      const path = ch.url.replace(/^https?:\/\/[^/]+/i, "");
      try {
        const j = await api(path);
        const u = j.lista || j.url || j.directo || j.enlace || primeraUrl(j);
        try { kino.log("perelman " + path + " url=" + (u ? "si" : "no")); } catch (e) {}
        if (u) return { url: u, mime: mimeDe(u), headers };
      } catch (e) {
        try { kino.log("perelman " + path + " " + ((e && e.code) || e)); } catch (e2) {}
      }
    } else {
      return { url: ch.url, mime: mimeDe(ch.url), headers };
    }
  }

  for (const ruta of ["/channel/", "/live/", "/hls/"]) {
    try {
      const j = await api(ruta + enc(id));
      const u = primeraUrl(j);
      if (u) return { url: u, mime: mimeDe(u), headers };
    } catch (e) {
      try { kino.log("ruta " + ruta + " " + ((e && e.code) || e)); } catch (e2) {}
    }
  }
  throw kino.error("unavailable", "sin señal", {
    userMessage: "Este canal no tiene señal ahora mismo; prueba otro.",
  });
}