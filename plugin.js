import * as sesion from './sesion.js';
import * as catalogo from './catalogo.js';
import * as ficha from './ficha.js';
import * as servidores from './servidores.js';
import * as carrera from './carrera.js';

kino.registrarProveedor({
  id: 'sololatino',
  nombre: 'SoloLatino',
  idioma: 'es',
  sesion,
  catalogo,
  ficha,
  servidores,
  carrera
});

kino.log.info('SoloLatino cargado');