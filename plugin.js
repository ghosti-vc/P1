
const SAL = "47Q8tBqO4YqrMHf4";
const BASE = "https://movievn.z3azky.com";

async function did() {
  let d = await kino.storage.get("did");
  if (!d) {
    const abc = "0123456789abcdefghijklmnopqrstuvwxyz";
    d = "";
    for (let i = 0; i < 22; i++) d += abc[Math.floor(Math.random() * abc.length)];
    await kino.storage.set("did", d);
  }
  return d;
}

async function api(ruta, campos) {
  const d = await did();
  const ct = String(Date.now());
  const sign = (await kino.crypto.md5(SAL + d + ct)).toUpperCase();
  const r = await kino.fetch(BASE + ruta, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "okhttp/4.9.3",
      app_id: "movievn",
      package_name: "com.movievn.cinevi",
      version: "40000",
      sys_platform: "2",
      device_id: d,
      cur_time: ct,
      sign,
      token: (await kino.storage.get("token")) || "",
      is_language: kino.lang || "es-CO",
      is_display: "es",
      app_language: "es",
      en_al: "0",
    },
    body: new URLSearchParams(campos || {}).toString(),
  });
  const j = await r.json();
  if (!j || (j.code !== 0 && j.code !== 1)) throw kino.error("unavailable");
  return j.data;
}

function item(v) {
  return {
    id: String(v.id),
    title: v.name || "",
    kind: Number(v.videoType) === 1 ? "series" : "movie",
    poster: v.coverUrl || "",
    ids: {},
  };
}

function urls(obj, out) {
  out = out || [];
  if (obj == null) return out;
  if (typeof obj === "string") {
    for (const trozo of obj.split("#")) {
      const u = trozo.includes("$") ? trozo.split("$").pop() : trozo;
      const t = u.trim();
      if (/^https?:\/\//i.test(t) && /\.(m3u8|mp4|flv|mkv|ts)(\?|$)/i.test(t) && !out.includes(t)) out.push(t);
    }
    return out;
  }
  if (Array.isArray(obj)) { obj.forEach((x) => urls(x, out)); return out; }
  if (typeof obj === "object") { Object.values(obj).forEach((x) => urls(x, out)); }
  return out;
}

async function info(id) {
  const v = await api("/api/vod/info_new", { vod_id: id, id: id, videoId: id });
  if (!v) throw kino.error("not_found");
  return v;
}

export async function home() {
  const filas = [];
  const rec = await api("/api/search/recommend", { page: 1 });
  if (rec && rec.length) filas.push({ title: "Recomendado", genre: "peliculas", items: rec.map(item) });
  const tipos = await api("/api/type/get_list", {});
  for (const t of (tipos || []).slice(0, 6)) {
    const r = await api("/api/search/screen", { type_id: t.id || t.type_id, page: 1 });
    if (r && r.length) filas.push({ title: t.name || t.type_name, genre: "peliculas", items: r.map(item) });
  }
  return filas;
}

export async function search(q, page) {
  const r = await api("/api/search/result", { keyword: q, page: page || 1, psize: 20 });
  return (r || []).map(item);
}

export async function details(ref) {
  const v = await info(ref);
  const base = item(v);
  base.description = v.vod_blurb || v.videoDesc || "";
  base.genres = [];
  const lista = urls(v);
  const eps = v.series_info || [];
  if (base.kind === "series" && eps.length) {
    base.episodes = eps.map((e, i) => ({ id: ref + "|" + i, title: e.name || e.remarks || "Capítulo " + (i + 1) }));
  } else if (base.kind === "series" && lista.length > 1) {
    base.episodes = lista.map((u, i) => ({ id: ref + "|" + i, title: "Capítulo " + (i + 1) }));
  } else {
    base.servers = [{ label: "Reproducir", ref: ref + "|0" }];
  }
  return base;
}

export async function resolve(ref) {
  const [id, idx] = String(ref).split("|");
  const v = await info(id);
  const lista = urls(v);
  if (!lista.length) throw kino.error("not_found");
  const n = Number(idx) || 0;
  const url = lista[n] || lista[0];
  return {
    url,
    mime: /\.m3u8(\?|$)/i.test(url) ? "application/vnd.apple.mpegurl" : "video/mp4",
    alternatives: lista.filter((u) => u !== url).slice(0, 4).map((u, i) => ({ label: "Opción " + (i + 2), ref: id + "|" + lista.indexOf(u) })),
  };
}
