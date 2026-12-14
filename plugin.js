const BASE = "https://movievn.z3azky.com";
const SALT = "47Q8tBqO4YqrMHf4";
const KEY = "0123456789123456";
const IV = "2015030120123456";

const rnd = (n) => Array.from({ length: n }, () =>
  "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");

async function device() {
  let d = await kino.storage.get("dev");
  try { d = d && typeof d === "string" ? JSON.parse(d) : d; } catch (e) { d = null; }
  if (!d) {
    d = { id: rnd(32), androidid: rnd(16), gaid: rnd(32), token: "" };
    await kino.storage.set("dev", JSON.stringify(d));
  }
  return d;
}

const form = (o) => Object.keys(o)
  .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(o[k])).join("&");

const AB = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64(s) {
  let o = "";
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), c = s.charCodeAt(i + 2);
    o += AB[a >> 2] + AB[((a & 3) << 4) | ((b || 0) >> 4)];
    o += isNaN(b) ? "=" : AB[((b & 15) << 2) | ((c || 0) >> 6)];
    o += isNaN(c) ? "=" : AB[c & 63];
  }
  return o;
}
function dec(b64s) {
  let s = String(b64s).trim();
  while (s.length % 4) s += "=";
  return kino.crypto.decrypt("aes-128-cbc", {
    data: s, key: KEY, iv: IV,
    keyEncoding: "utf8", ivEncoding: "utf8",
    inputEncoding: "base64", outputEncoding: "utf8"
  });
}

async function call(path, params, st) {
  const d = st || await device();
  const now = String(Date.now());
  const sign = kino.crypto.hash("md5", SALT + d.id + now,
    { outputEncoding: "hex" }).toUpperCase();
  const h = {
    "app_id": "movievn", "package_name": "com.movievn.cinevi",
    "version": "40000", "sys_platform": "2", "device_id": d.id,
    "cur_time": now, "sign": sign, "channel_code": "movievn_1006",
    "app_language": "es", "is_language": "1", "is_vvv": "1",
    "is_display": "1", "en_al": "1", ...(d.token ? { token: d.token } : {}),
    "mob_mfr": "samsung", "mobmodel": "SM-G991B", "sysrelease": "13",
    "androidid": d.androidid, "gaid": d.gaid,
    "Content-Type": "application/x-www-form-urlencoded"
  };
  if (!d.token) delete h.token;
  const r = await kino.fetch(BASE + path, { method: "POST", headers: h, body: form(params) });
  if (r.status === 429) throw kino.error("rate_limited", "demasiadas peticiones");
  if (!r.ok) throw kino.error("unavailable", "MovieVN respondió " + r.status);
  const raw = await r.text();
  let j;
  try { j = JSON.parse(dec(raw)); }
  catch (e) { throw kino.error("unavailable", String(raw).slice(0, 80)); }
  if (j.code !== 10000) throw kino.error("unavailable", j.message || "error");
  return j.result;
}

async function boot() {
  const d = await device();
  if (!d.token) {
    const r = await call("/api/public/init",
      { device_id: d.id, channel_code: "movievn_1006" }, d);
    d.token = r.user_info.token;
    await kino.storage.set("dev", JSON.stringify(d));
  }
  return d;
}

function item(v, short) {
  const id = String(v.vod_id || v.id);
  const serie = Number(v.type_pid) === 2 || Number(v.vod_total) > 1;
  return {
    id: short ? "s" + id : id,
    ref: (short ? "s:" : "v:") + id,
    title: String(v.vod_name || "Sin título").trim(),
    kind: serie && !short ? "series" : "movie",
    overview: String(v.vod_blurb || "").trim() || undefined,
    year: v.vod_year ? String(v.vod_year) : undefined,
    poster: v.vod_pic || undefined,
    genres: String(v.vod_tag || "").split(/[,，]/)
      .map((s) => s.trim()).filter(Boolean).slice(0, 3),
    rating: Number(v.vod_douban_score) > 0 ? Number(v.vod_douban_score) : undefined
  };
}

function walk(node, out) {
  if (Array.isArray(node)) return node.forEach((x) => walk(x, out));
  if (node && typeof node === "object") {
    if (node.vod_id && node.vod_name) out.push(item(node, false));
    else if (node.vod_id && node.vod_url) out.push(item(node, true));
    for (const k of Object.keys(node)) walk(node[k], out);
  }
}

function findUrl(o) {
  if (!o || typeof o !== "object") return "";
  if (typeof o.vod_url === "string" && o.vod_url) return o.vod_url;
  for (const k of Object.keys(o)) {
    const v = findUrl(o[k]);
    if (v) return v;
  }
  return "";
}

export async function home() {
  await boot();
  const chans = await call("/api/channel/get_list", {});
  const rows = [];
  for (const c of chans.slice(0, 5)) {
    const mods = await call("/api/channel/get_info", { channel_id: String(c.id) });
    const items = [];
    walk(mods, items);
    try { kino.log("canal " + c.id + " " + String(c.channel_name) + " tipo=" + (Array.isArray(mods) ? "lista" + mods.length : typeof mods) + " items=" + items.length); } catch (e) {}
    if (!items.length) continue;
    const g = Number(c.vod_type_id);
    rows.push({
      id: "ch" + c.id, title: String(c.channel_name), ref: "c:" + c.id,
      items: items.slice(0, 24),
      genre: g === 2 ? "series" : g === 4 ? "anime" : g === 1 ? "peliculas" : "otros"
    });
  }
  const cortos = await call("/api/vod_short/list", {});
  const cs = cortos.map((x) => item(x, true)).filter((x) => x.title);
  try { kino.log("canales=" + chans.length + " cortos=" + cortos.length + " filas=" + rows.length); } catch (e) {}
  if (cs.length) rows.push({ id: "cortos", title: "Cortos", ref: "shorts", items: cs.slice(0, 24), genre: "otros" });
  return rows;
}

export async function browse(ref, cursor) {
  await boot();
  if (ref === "shorts") {
    const l = await call("/api/vod_short/list", {});
    return { items: l.map((x) => item(x, true)) };
  }
  if (ref.startsWith("c:")) {
    const mods = await call("/api/channel/get_info", { channel_id: ref.slice(2) });
    const out = [];
    walk(mods, out);
    return { items: out };
  }
  return { items: [] };
}

export async function search(q) {
  await boot();
  const l = await call("/api/search/result", { kw: q.q, pn: "1" });
  return (l || []).map((x) => item(x, false)).filter((x) => x.title);
}

export async function episodes(ref) {
  await boot();
  const id = ref.slice(2);
  let res = null;
  for (const k of ["subject_id", "vod_id", "id"]) {
    try { res = await call("/api/subject/season-info", { [k]: id }); break; } catch (e) {}
  }
  if (!res) throw kino.error("not_found", "la serie no devolvió temporadas");
  const eps = [];
  const seen = new Set();
  (function rec(node, season) {
    if (Array.isArray(node)) return node.forEach((x) => rec(x, season));
    if (!node || typeof node !== "object") return;
    let s = season;
    if (node.season_id || node.season_name || node.season) {
      s = String(node.season_name || node.season || node.season_id);
    }
    const nid = node.vod_id || node.id;
    const num = Number(node.vod_episode || node.episode || node.eps_num || node.sort || 0);
    if (nid && (num > 0 || node.vod_name || node.name) && !seen.has(String(nid))) {
      seen.add(String(nid));
      eps.push({
        season: String(s || "1"),
        number: num > 0 ? Math.min(num, 99999) : eps.length + 1,
        ref: "v:" + String(nid),
        title: String(node.vod_name || node.name || "").trim() || undefined
      });
    }
    for (const k of Object.keys(node)) rec(node[k], s);
  })(res, "1");
  if (!eps.length) throw kino.error("not_found", "la serie no tiene capítulos");
  return { episodes: eps.slice(0, 5000) };
}

export async function resolve(ref) {
  if (ref.startsWith("s:")) {
    const id = ref.slice(2);
    const l = await call("/api/vod_short/list", {});
    const h = (l || []).find((x) => String(x.vod_id) === id);
    if (!h) throw kino.error("not_found", "el corto ya no está");
    return { url: h.vod_url, mime: "video/mp4" };
  }
  const st = await boot();
  const vod = ref.slice(2);
  const pr = await kino.fetch("http://localtest.me:9999/__port", { method: "GET" });
  const port = (await pr.text()).trim();
  if (!/^\d+$/.test(port)) throw kino.error("unavailable", "el proxy no encontró el puerto de firma");
  const ts = String(Date.now());
  const q = "control?msg=verify&device_id=" + st.id + vod + "&ts=" + ts;
  let hit = null, err = "";
  for (const p of [port, 9999, 7000, 7001, 60000]) {
    try {
      const r = await kino.fetch("http://localtest.me:" + p + "/" + q, { method: "GET" });
      const t = (await r.text()).trim();
      if (t.length >= 16) { hit = { p, t }; break; }
    } catch (e) { err += p + ":" + String(e && e.message) + " "; }
  }
  if (!hit) throw kino.error("unavailable", "abrí MovieVN en ventana emergente y probá de nuevo");
  const r2 = await call("/api/vod/info_new",
    { vod_id: vod, audio_type: "1", sign: hit.t, cur_time: ts }, st);
  const col = (r2 && r2.vod_collection) || [];
  const want = String(vod);
  const pick = col.find((x) => x && String(x.vod_id) === want) ||
               col.find((x) => x && x.is_selected === 1) || col[0] || {};
  const u = pick.vod_url || findUrl(r2);
  if (!u) throw kino.error("unavailable", "MovieVN no entregó el enlace");
  try { kino.log("enlace " + u.replace(/^(https?:\/\/[^\/]+).*?(\.[a-z0-9]{2,5})?(\?.*)?$/i, "$1$2")); } catch (e) {}
  if (/^https:\/\//i.test(u)) {
    return { url: u, mime: /\.mp4(\?|$)/i.test(u) ? "video/mp4" : "application/vnd.apple.mpegurl" };
  }
  return { url: "http://localtest.me:" + hit.p + "/resource.m3u8?src=" + b64(u),
    mime: "application/vnd.apple.mpegurl" };
}