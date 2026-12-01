// Lee un header sin importar cómo lo exponga el sandbox: .get() o objeto plano.
function headerCrudo(res, nombre) {
  const h = (res && res.headers) || null;
  if (!h) return "";
  try {
    if (typeof h.get === "function") {
      const v = h.get(nombre) || h.get(nombre.toLowerCase());
      if (v) return String(v);
    }
  } catch (e) {}
  try {
    let v = h[nombre] || h[nombre.toLowerCase()] || h[nombre.toUpperCase()];
    if (Array.isArray(v)) v = v.join("\n");
    return v ? String(v) : "";
  } catch (e) {}
  return "";
}

function cookieDe(res) {
  const raw = headerCrudo(res, "Set-Cookie");
  const partes = String(raw).split("\n");
  const out = [];
  for (let i = 0; i < partes.length; i++) {
    const trozo = partes[i].split(";")[0].trim();
    if (trozo && trozo.indexOf("=") > 0) out.push(trozo);
  }
  return out.join("; ");
}

async function abrir(params) {
  const url = new URL(BASE + "/api/stream");
  const ks = Object.keys(params);
  for (let i = 0; i < ks.length; i++) {
    const v = params[ks[i]];
    if (v !== "" && v !== null && v !== undefined) url.searchParams.set(ks[i], String(v));
  }
  const base = { "User-Agent": UA, "Referer": REF_WATCH, "Accept": "application/json" };
  const primera = await getRaw(url.toString(), base);
  kino.log("stream status=" + primera.status + " bytes=" + primera.text.length);
  try {
    const h = primera.headers || {};
    kino.log("headers respuesta: " + (typeof h.get === "function" ? "Headers con .get()" : JSON.stringify(Object.keys(h)).slice(0, 200)));
  } catch (e) {}
  if (primera.status !== 200) {
    throw kino.error(primera.status === 404 ? "not_found" : "unavailable", "stream " + primera.status,
      { userMessage: "Kinora no tiene video para este título ahora mismo." });
  }
  let d = null;
  try { d = JSON.parse(primera.text); } catch (e) {}
  if (!d || !d.ok || !Array.isArray(d.streams) || !d.streams.length || !d.streams[0].proxy_url) {
    kino.log("stream body: " + primera.text.slice(0, 300)); // ¿ok:false? ¿cuál error? ¿lang sin streams?
    throw kino.error("unavailable", "sin stream",
      { userMessage: "Kinora no tiene video para este título ahora mismo." });
  }
  const cookie = cookieDe(primera);
  kino.log("cookie visible: " + (cookie ? "sí" : "no"));

  const pu = String(d.streams[0].proxy_url);
  const masterUrl = pu.charAt(0) === "/" ? BASE + pu : pu;
  const cab = { "User-Agent": UA, "Referer": REF_WATCH };
  if (cookie) cab["Cookie"] = cookie;
  const man = await getRaw(masterUrl, cab);
  kino.log("manifiesto status=" + man.status + " m3u8=" + (man.text.indexOf("#EXTM3U") >= 0 ? "sí" : "no"));
  if (man.status !== 200 || man.text.indexOf("#EXTM3U") < 0) {
    throw kino.error("unavailable", "manifiesto " + man.status,
      { userMessage: "Kinora no dejó abrir el video. Inténtalo otra vez." });
  }

  const lineas = man.text.split("\n");
  let mejor = "", mejorPeso = -1;
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i].trim();
    if (l.indexOf("#EXT-X-STREAM-INF") !== 0) continue;
    const m = /BANDWIDTH=(\d+)/.exec(l);
    const peso = m ? Number(m[1]) : 0;
    let uri = "";
    for (let j = i + 1; j < lineas.length; j++) {
      const t = lineas[j].trim();
      if (!t || t.charAt(0) === "#") continue;
      uri = t; break;
    }
    if (uri && peso > mejorPeso) { mejorPeso = peso; mejor = uri; }
  }
  if (!mejor) throw kino.error("unavailable", "sin variantes",
    { userMessage: "Kinora no dio ninguna calidad. Inténtalo otra vez." });
  return { url: new URL(mejor, masterUrl).toString(), headers: cab };
}