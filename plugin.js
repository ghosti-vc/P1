async function leer(ref) {
  const key = ruta(ref);
  if (FICHAS.has(key)) return FICHAS.get(key);
  const r = await get(abs(ref));
  const html = await r.text();
  const uno = (h, re) => (h.match(re) || [])[1] || "";
  const tt = (h) => uno(h, /imdb\.com\/title\/(tt\d+)/) || uno(h, /"imdb_id"\s*:\s*"(tt\d+)"/) || uno(h, /data-imdb=["'](tt\d+)/);

  let imdb = tt(html);
  let base = html;
  if (!imdb) {
    const raiz = key.replace(/\/temporada[-/]\d+(?:\/(?:episodio|capitulo)[-/]\d+)?\/?$/i, "");
    if (raiz && raiz !== key) {
      try {
        const r2 = await get(BASE + raiz);
        base = await r2.text();
        imdb = tt(base);
        kino.log("raiz " + raiz + " imdb=" + (imdb || "-"));
      } catch (e) {
        kino.log("raiz " + raiz + " falló: " + String((e && (e.message || e.code)) || e));
      }
    }
  }
  const meta = {
    imdb: imdb,
    players: reproductores(base).concat(reproductores(html)).filter((v, i, a) => a.indexOf(v) === i),
    html: html
  };
  if (FICHAS.size > 40) FICHAS.delete(FICHAS.keys().next().value);
  FICHAS.set(key, meta);
  return meta;
}