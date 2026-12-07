const BASE = 'https://sololatino.net';

const UA_POR_DEFECTO =
  'Mozilla/5.0 (Linux; Android 13; SM-A536B) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

// ---------- utilidades ----------

async function ua() {
  return (await kino.storage.get('ua')) || UA_POR_DEFECTO;
}

async function cookies() {
  return (await kino.storage.get('cookies')) || [];
}

async function cabeceras(extra = {}) {
  const lista = await cookies();
  const h = {
    'User-Agent': await ua(),
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    Referer: BASE + '/',
    'Sec-Fetch-Site': 'same-origin',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Dest': 'document',
    'Upgrade-Insecure-Requests': '1',
    ...extra
  };
  if (lista.length) h.Cookie = lista.map((c) => `${c.name}=${c.value}`).join('; ');
  return h;
}

async function pedir(url, opciones = {}) {
  return fetch(url, {
    redirect: 'follow',
    ...opciones,
    headers: { ...(await cabeceras()), ...(opciones.headers || {}) }
  });
}

async function html(url) {
  const r = await pedir(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} en ${url}`);
  return r.text();
}

function parse(texto) {
  return new DOMParser().parseFromString(texto, 'text/html');
}

function tokenCsrf(doc) {
  const meta = doc.querySelector('meta[name="csrf-token"]');
  if (meta) return meta.getAttribute('content') || '';
  const oculto = doc.querySelector('input[name="_token"]');
  return oculto ? oculto.value : '';
}

function limpiar(s) {
  return (s || '').replace(/\s+/g, ' ').trim();
}

function absoluta(href) {
  if (!href) return '';
  if (/^https?:\/\//i.test(href)) return href;
  return BASE + (href.startsWith('/') ? href : '/' + href);
}

function slugDe(href, tipo) {
  const m = (href || '').match(new RegExp(`^/(?:${tipo})/([^/?#]+)`));
  return m ? m[1] : '';
}

function poster(src) {
  if (!src) return '';
  return src.replace(/\/t\/p\/[^/]+\//, '/t/p/w500/');
}

async function haySesion() {
  const lista = await cookies();
  return lista.some((c) => c.name === 'laravel_session' && c.value);
}

async function guardarSesion(listaCookies, userAgent) {
  await kino.storage.set('cookies', listaCookies || []);
  if (userAgent) await kino.storage.set('ua', userAgent);
}

function hexABytes(hex) {
  const limpio = hex.replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(limpio.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(limpio.substr(i * 2, 2), 16);
  return out;
}

async function aesDescifrar(b64, claveHex) {
  const crudo = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const iv = crudo.slice(0, 16);
  const datos = crudo.slice(16);
  const clave = await crypto.subtle.importKey('raw', hexABytes(claveHex), 'AES-CBC', false, ['decrypt']);
  const claro = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, clave, datos);
  return new TextDecoder().decode(claro);
}

// ---------- sesión ----------

async function estado() {
  return { conectado: await haySesion() };
}

async function leerValor(cap, selector) {
  try {
    return (await cap.eval(`(document.querySelector(${JSON.stringify(selector)})||{}).value || ''`)) || '';
  } catch {
    return '';
  }
}

async function capturar(ruta, titulo) {
  const cap = await kino.browser.capture({
    url: BASE + ruta,
    waitFor: 'input[name="cf-turnstile-response"]',
    timeout: 240000,
    titulo
  });

  let token = '';
  for (let i = 0; i < 30; i++) {
    token = await leerValor(cap, 'input[name="cf-turnstile-response"]');
    if (token && token.length > 20) break;
    await new Promise((r) => setTimeout(r, 1000));
  }

  const lista = await cap.cookies();
  await guardarSesion(lista, await cap.userAgent());
  return token;
}

async function registrar({ usuario, email, password, confirmacion }) {
  if (!usuario || !email || !password) throw new Error('Faltan datos de registro');
  if (password.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres');
  if (confirmacion !== undefined && confirmacion !== password) throw new Error('Las contraseñas no coinciden');

  const token = await capturar('/registrarse', 'Resuelve el captcha para registrarte');
  if (!token) kino.log.warn('Sin token de Turnstile, se intentará enviar igualmente');

  const doc = parse(await (await pedir(BASE + '/registrarse')).text());
  const csrf = tokenCsrf(doc);
  if (!csrf) throw new Error('No se pudo obtener el token CSRF');

  const cuerpo = new URLSearchParams({
    _token: csrf,
    username: usuario,
    email,
    password,
    password_confirmation: confirmacion ?? password,
    website: '',
    'cf-turnstile-response': token
  });

  const r = await pedir(BASE + '/registrarse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: cuerpo.toString()
  });

  const salida = parse(await r.text());
  if (salida.querySelector('input[name="password_confirmation"]')) {
    const errores = [...salida.querySelectorAll('.invalid-feedback, .alert-danger li')]
      .map((n) => limpiar(n.textContent))
      .filter(Boolean);
    throw new Error(errores[0] || 'No se pudo completar el registro');
  }

  return { conectado: true };
}

async function iniciar({ email, password }) {
  if (!email || !password) throw new Error('Faltan credenciales');

  const token = await capturar('/iniciar-sesion', 'Resuelve el captcha para entrar');

  const doc = parse(await (await pedir(BASE + '/iniciar-sesion')).text());
  const csrf = tokenCsrf(doc);
  if (!csrf) throw new Error('No se pudo obtener el token CSRF');

  const cuerpo = new URLSearchParams({
    _token: csrf,
    email,
    password,
    remember: 'on',
    'cf-turnstile-response': token
  });

  const r = await pedir(BASE + '/iniciar-sesion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: cuerpo.toString()
  });

  const salida = parse(await r.text());
  if (salida.querySelector('input[name="password"]')) {
    const errores = [...salida.querySelectorAll('.invalid-feedback, .alert-danger li')]
      .map((n) => limpiar(n.textContent))
      .filter(Boolean);
    throw new Error(errores[0] || 'Credenciales incorrectas');
  }

  return { conectado: true };
}

async function salir() {
  await kino.storage.set('cookies', []);
  await kino.storage.set('ua', '');
  return { conectado: false };
}

// ---------- catálogo ----------

const GENEROS = ['accion', 'aventura', 'animacion', 'belica', 'ciencia-ficcion', 'comedia',
  'crimen', 'documental', 'drama', 'familia', 'fantasia', 'misterio', 'romance',
  'suspense', 'terror', 'western'];

const ORDEN = ['recientes', 'populares', 'valoradas', 'az'];

function tarjeta(a) {
  let caja = a;
  for (let i = 0; i < 4 && caja; i++) {
    if (caja.querySelector && caja.querySelector('img')) break;
    caja = caja.parentElement;
  }
  const img = (caja && caja.querySelector('img')) || a.querySelector('img');
  const href = a.getAttribute('href') || '';
  const tipo = href.startsWith('/serie/') ? 'serie' : 'pelicula';
  const slug = slugDe(href, tipo);
  if (!slug) return null;

  let titulo = limpiar(a.getAttribute('title')) || limpiar(img && img.getAttribute('alt'));
  if (!titulo && caja) {
    const t = caja.querySelector('.title, .titulo, h2, h3');
    titulo = t ? limpiar(t.textContent) : '';
  }
  if (!titulo) titulo = slug.replace(/-/g, ' ');

  return {
    id: `${tipo}:${slug}`,
    slug,
    tipo,
    titulo,
    poster: poster(img && (img.getAttribute('data-src') || img.getAttribute('src'))),
    url: absoluta(href)
  };
}

function extraer(doc) {
  const vistos = new Set();
  const out = [];
  for (const a of doc.querySelectorAll('a[href^="/pelicula/"], a[href^="/serie/"]')) {
    const t = tarjeta(a);
    if (!t || vistos.has(t.id)) continue;
    vistos.add(t.id);
    out.push(t);
  }
  return out;
}

function totalPaginas(doc) {
  let max = 1;
  for (const a of doc.querySelectorAll('a[href*="page="]')) {
    const m = (a.getAttribute('href') || '').match(/page=(\d+)/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max;
}

async function listado(ruta, pagina) {
  const url = `${BASE}${ruta}${ruta.includes('?') ? '&' : '?'}page=${pagina}`;
  const doc = parse(await html(url));
  const items = extraer(doc);
  return { items, pagina, hayMas: pagina < totalPaginas(doc) && items.length > 0 };
}

function filtros() {
  return {
    generos: GENEROS.map((g) => ({ id: g, nombre: g.replace(/-/g, ' ') })),
    anios: Array.from({ length: 40 }, (_, i) => String(new Date().getFullYear() - i)),
    orden: ORDEN
  };
}

async function inicio() {
  const doc = parse(await html(BASE + '/'));
  return { secciones: [{ id: 'recientes', nombre: 'Recién agregado', items: extraer(doc).slice(0, 40) }] };
}

async function peliculas(pagina = 1, filtro = {}) {
  let ruta = filtro.genero ? `/genero/${filtro.genero}` : '/peliculas';
  const extra = [];
  if (filtro.anio) extra.push(`anio=${encodeURIComponent(filtro.anio)}`);
  if (filtro.valoracion) extra.push(`valoracion=${encodeURIComponent(filtro.valoracion)}`);
  if (filtro.orden) extra.push(`orden=${encodeURIComponent(filtro.orden)}`);
  if (extra.length) ruta += '?' + extra.join('&');
  return listado(ruta, pagina);
}

async function series(pagina = 1, filtro = {}) {
  const extra = [];
  if (filtro.genero) extra.push(`genero=${encodeURIComponent(filtro.genero)}`);
  if (filtro.anio) extra.push(`anio=${encodeURIComponent(filtro.anio)}`);
  if (filtro.orden) extra.push(`orden=${encodeURIComponent(filtro.orden)}`);
  const res = await listado(extra.length ? '/series?' + extra.join('&') : '/series', pagina);
  res.items = res.items.filter((i) => i.tipo === 'serie');
  return res;
}

async function genero(slug, pagina = 1) {
  return listado(`/genero/${slug}`, pagina);
}

async function buscar(consulta, pagina = 1) {
  const doc = parse(await html(`${BASE}/buscar?q=${encodeURIComponent(consulta)}&page=${pagina}`));
  const items = extraer(doc);
  return { items, pagina, hayMas: items.length > 0 && pagina < totalPaginas(doc) };
}

// ---------- ficha ----------

function meta(doc, prop) {
  const n = doc.querySelector(`meta[property="${prop}"], meta[name="${prop}"]`);
  return n ? n.getAttribute('content') || '' : '';
}

async function obtenerFicha(url) {
  const doc = parse(await html(url));

  const tipo = url.includes('/serie/') ? 'serie' : 'pelicula';
  const slug = slugDe(new URL(url).pathname, tipo);

  const ficha = {
    id: `${tipo}:${slug}`,
    slug,
    tipo,
    titulo:
      limpiar(doc.querySelector('h1')?.textContent) ||
      limpiar(meta(doc, 'og:title')).replace(/\s*-\s*SoloLatino.*$/i, ''),
    sinopsis:
      limpiar(doc.querySelector('.synopsis, .sinopsis, [class*="overview"], .description')?.textContent) ||
      limpiar(meta(doc, 'og:description')),
    poster: poster(meta(doc, 'og:image') || doc.querySelector('img')?.getAttribute('src')),
    anio: limpiar(doc.body.textContent).match(/\b(19|20)\d{2}\b/)?.[0] || '',
    generos: [...doc.querySelectorAll('a[href^="/genero/"]')].map((a) => ({
      id: slugDe(a.getAttribute('href'), 'genero'),
      nombre: limpiar(a.textContent)
    })),
    valoracion:
      limpiar(doc.querySelector('[class*="rating"], .puntuacion, .score')?.textContent).match(/\d+(\.\d+)?/)?.[0] || '',
    url
  };

  if (tipo === 'serie') {
    ficha.temporadas = [];
    const mapa = new Map();
    for (const a of doc.querySelectorAll('a[href*="/temporada-"]')) {
      const href = a.getAttribute('href') || '';
      const m = href.match(/\/temporada-(\d+)/);
      if (!m) continue;
      const n = parseInt(m[1], 10);
      if (!mapa.has(n)) mapa.set(n, new Set());
      const ep = href.match(/episodio-(\d+)/);
      if (ep) mapa.get(n).add(parseInt(ep[1], 10));
    }
    for (const [n, eps] of [...mapa.entries()].sort((a, b) => a[0] - b[0])) {
      ficha.temporadas.push({
        numero: n,
        nombre: `Temporada ${n}`,
        episodios: [...eps].sort((a, b) => a - b).map((e) => ({
          numero: e,
          nombre: `Episodio ${e}`,
          url: `${BASE}/serie/${slug}/temporada-${n}/episodio-${e}`
        }))
      });
    }

    if (!ficha.temporadas.length) {
      const docT = parse(await html(`${BASE}/serie/${slug}/temporada-1`));
      const eps = [...docT.querySelectorAll('a[href*="/episodio-"]')]
        .map((a) => (a.getAttribute('href') || '').match(/episodio-(\d+)/)?.[1])
        .filter(Boolean)
        .map(Number);
      ficha.temporadas.push({
        numero: 1,
        nombre: 'Temporada 1',
        episodios: [...new Set(eps)].sort((a, b) => a - b).map((e) => ({
          numero: e,
          nombre: `Episodio ${e}`,
          url: `${BASE}/serie/${slug}/temporada-1/episodio-${e}`
        }))
      });
    }
  }

  return ficha;
}

async function relacionados(url) {
  const doc = parse(await html(url));
  const vistos = new Set();
  return [...doc.querySelectorAll('a[href^="/pelicula/"], a[href^="/serie/"]')]
    .map((a) => {
      const href = a.getAttribute('href') || '';
      const tipo = href.startsWith('/serie/') ? 'serie' : 'pelicula';
      const slug = slugDe(href, tipo);
      if (!slug) return null;
      const id = `${tipo}:${slug}`;
      if (vistos.has(id)) return null;
      vistos.add(id);
      const img = a.querySelector('img');
      return {
        id,
        slug,
        tipo,
        titulo: limpiar(a.getAttribute('title') || img?.getAttribute('alt') || slug.replace(/-/g, ' ')),
        poster: poster(img?.getAttribute('data-src') || img?.getAttribute('src')),
        url: absoluta(href)
      };
    })
    .filter(Boolean)
    .slice(0, 20);
}

// ---------- servidores ----------

const CLAVES = {
  byse: '6d5a56e5a3c1f0b7c2e9d4a8f3b1c6e7d2a9f4b8c3e1d6a7f2b9c4e8d3a1f6b7',
  vimeus: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'
};

function nombreDesde(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'servidor';
  }
}

function recoger(doc) {
  const out = [];
  const push = (url, etiqueta) => {
    const u = absoluta(url);
    if (!u || !/^https?:/i.test(u)) return;
    out.push({ nombre: etiqueta || nombreDesde(u), url: u, embed: true });
  };

  for (const f of doc.querySelectorAll('iframe[src], iframe[data-src]')) {
    push(f.getAttribute('src') || f.getAttribute('data-src'), limpiar(f.getAttribute('title')));
  }
  for (const n of doc.querySelectorAll('[data-url], [data-src], [data-video]')) {
    const u = n.getAttribute('data-url') || n.getAttribute('data-src') || n.getAttribute('data-video');
    if (u && /^https?:/i.test(u)) push(u, limpiar(n.textContent));
  }
  return out;
}

async function descifrarBlobs(doc) {
  const out = [];
  const texto = doc.documentElement.outerHTML;
  const patron = /(byse|vimeus)\s*[:=]\s*["']([A-Za-z0-9+/=]{40,})["']/gi;
  let m;
  while ((m = patron.exec(texto))) {
    const esquema = m[1].toLowerCase();
    const clave = CLAVES[esquema];
    if (!clave) continue;
    try {
      const claro = await aesDescifrar(m[2], clave);
      for (const u of claro.match(/https?:\/\/[^\s"'<>]+/g) || []) {
        out.push({ nombre: esquema.toUpperCase(), url: u, embed: true });
      }
    } catch (e) {
      kino.log.warn(`No se pudo descifrar ${esquema}: ${e.message}`);
    }
  }
  return out;
}

async function obtenerServidores(url) {
  const doc = parse(await html(url));

  let lista = recoger(doc).concat(await descifrarBlobs(doc));

  const vistos = new Set();
  lista = lista.filter((s) => {
    if (vistos.has(s.url)) return false;
    vistos.add(s.url);
    return true;
  });

  if (!lista.length) {
    try {
      const docAjax = parse(await html(absoluta(`${url.replace(/\/$/, '')}/servidores`)));
      lista = recoger(docAjax).concat(await descifrarBlobs(docAjax));
    } catch {
      /* sin servidores */
    }
  }

  return lista;
}

// ---------- carrera ----------

async function carrera(servidores) {
  if (!servidores || !servidores.length) return [];

  const pruebas = servidores.map(async (s) => {
    const inicioMs = Date.now();
    try {
      const control = new AbortController();
      const t = setTimeout(() => control.abort(), 12000);
      const r = await fetch(s.url, {
        headers: await cabeceras({ Referer: BASE + '/' }),
        signal: control.signal
      });
      clearTimeout(t);
      if (!r.ok) throw new Error(String(r.status));
      return { ...s, ms: Date.now() - inicioMs, ok: true };
    } catch (e) {
      return { ...s, ms: Infinity, ok: false, error: e.message };
    }
  });

  return (await Promise.all(pruebas)).sort((a, b) => a.ms - b.ms);
}

async function preResolver(servidor) {
  if (!servidor) throw new Error('Servidor vacío');
  try {
    const cap = await kino.browser.capture({
      url: servidor.url,
      timeout: 45000,
      titulo: 'Preparando reproducción'
    });
    return { ...servidor, url: (await cap.url?.()) || servidor.url };
  } catch (e) {
    kino.log.warn(`Pre-resolución fallida en ${servidor.nombre}: ${e.message}`);
    return servidor;
  }
}

// ---------- registro ----------

kino.registrarProveedor({
  id: 'sololatino',
  nombre: 'SoloLatino',
  idioma: 'es',
  sesion: { estado, registrar, iniciar, salir },
  catalogo: { inicio, peliculas, series, genero, buscar, filtros },
  ficha: { obtener: obtenerFicha, relacionados },
  servidores: { obtener: obtenerServidores },
  carrera: { carrera, preResolver }
});
