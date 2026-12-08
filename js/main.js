// Editor de asentamientos: arranque, herramientas, paneles y atajos de teclado.
import { Terreno } from './terreno.js?v=3';
import { Plano } from './plano.js?v=3';
import { Vista } from './vista.js?v=3';
import { area, centro, dentro, distPolilinea, longitud, r1, r2 } from './geometria.js?v=3';

const CATALOGO_POR_ASENTAMIENTO = { O6: 'granja', E5: 'granja' };
const POR_DEFECTO = 'E5';   // el que se abre si la dirección no dice otro
const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...hijos) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
  }
  for (const h of hijos.flat()) if (h !== null && h !== undefined) n.append(h);
  return n;
};

let terreno, plano, vista;
const estado = {
  herramienta: 'seleccionar',   // seleccionar | colocar | linea | zona | terreno | mano
  ref: null,                    // entrada del catálogo activa
  giroFantasma: 0,
  seleccion: [],
  borrador: null,               // { tipo, ref, puntos }
  fantasma: null,
  raton: null,
  caja: null,
};
let arrastre = null;
let espacio = false;

// ---------------------------------------------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------------------------------------------
async function iniciar() {
  const lista = await (await fetch('datos/asentamientos.json', { cache: 'no-cache' })).json();
  const params = new URLSearchParams(location.search);
  const preparados = lista.filter((a) => a.preparado);
  const pedido = params.get('a') || POR_DEFECTO;
  const id = preparados.some((a) => a.id === pedido) ? pedido : preparados[0].id;
  const sel = $('#asentamiento');
  for (const a of lista) {
    sel.append(el('option', { value: a.id, disabled: !a.preparado, selected: a.id === id },
      `${a.id} · ${a.nombre}${a.preparado ? '' : ' (sin preparar)'}`));
  }
  sel.addEventListener('change', () => { location.search = '?a=' + sel.value; });

  terreno = await Terreno.cargar(`datos/${id}/`);
  const catalogo = await (await fetch(`catalogos/${CATALOGO_POR_ASENTAMIENTO[id] || 'granja'}.json`, { cache: 'no-cache' })).json();
  plano = new Plano(terreno, catalogo);
  const mensaje = await abrirPlanoInicial(id);
  vista = new Vista($('#lienzo'), terreno, plano);
  vista.encuadrar(terreno.info.tamano_m[0] * 1.15, terreno.info.tamano_m[1] * 1.15);
  plano.alCambiar = () => { panelPropiedades(); panelLista(); pedirDibujo(); };

  $('#titulo').textContent = `${terreno.info.id} · ${terreno.info.nombre}`;
  $('#nota').textContent = `${terreno.info.region} · ${terreno.info.tamano_m[0]} × ${terreno.info.tamano_m[1]} m · suelo a ${r1(terreno.info.suelo_m)} m. ${terreno.info.nota}`;
  document.title = `${terreno.info.nombre} · Unreal Map Builder`;

  crearPaleta();
  crearCapas();
  conectarBotones();
  conectarLienzo();
  panelPropiedades();
  panelLista();
  window.addEventListener('resize', () => { vista.ajustar(); pedirDibujo(); });
  pedirDibujo();
  if (mensaje) aviso(mensaje);
}

// Versión del plano guardada en GitHub (carpeta planos/), o null si aún no hay
async function planoDeGithub(id) {
  try {
    const r = await fetch(`planos/plano_${id}.json`, { cache: 'no-cache' });
    if (!r.ok) return null;
    const d = await r.json();
    return d && d.asentamiento && d.asentamiento.id === id ? d : null;
  } catch (_) { return null; }
}

const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

// Al abrir: la copia de este navegador si sale de la última versión de GitHub; si GitHub tiene una más nueva, se pregunta.
async function abrirPlanoInicial(id) {
  const local = plano.leerLocal();
  const github = await planoDeGithub(id);
  estadoGithub = github;
  if (github && (!local || !local.elementos.length)) {
    plano.cargar(github, github.guardado);
    return `Abierto el plano guardado en GitHub (${fecha(github.guardado)}, ${github.elementos.length} elementos).`;
  }
  if (github && local.base_github !== github.guardado && JSON.stringify(local.elementos) === JSON.stringify(github.elementos)) {
    // Es el mismo plano (por ejemplo, el que se descargó de aquí y se subió a GitHub): nada que preguntar
    plano.cargar(github, github.guardado);
    return `Abierto el plano guardado en GitHub (${fecha(github.guardado)}).`;
  }
  if (github && local.base_github !== github.guardado) {
    const usarGithub = confirm(
      `En GitHub hay una versión del plano guardada el ${fecha(github.guardado)} (${github.elementos.length} elementos), ` +
      `distinta de la copia de este navegador (${local.elementos.length} elementos, último cambio el ${fecha(local.guardado)}).\n\n` +
      'Aceptar: abrir la versión de GitHub.\nCancelar: seguir con la copia de este navegador.');
    if (usarGithub) {
      plano.cargar(github, github.guardado);
      return 'Abierta la versión de GitHub.';
    }
  }
  if (local && local.elementos.length) {
    plano.cargar(local, local.base_github || null);
    return `Recuperado el plano de este navegador (${local.elementos.length} elementos).`;
  }
  return null;
}

let estadoGithub = null;

let pendiente = false;
function pedirDibujo() {
  if (pendiente) return;
  pendiente = true;
  requestAnimationFrame(() => { pendiente = false; vista.dibujar(estado); });
}

function aviso(texto, error = false) {
  const a = $('#aviso');
  a.textContent = texto;
  a.className = error ? 'visible error' : 'visible';
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => { a.className = ''; }, 4500);
}

// ---------------------------------------------------------------------------------------------------------------
// Paleta de herramientas y catálogo
// ---------------------------------------------------------------------------------------------------------------
const GRUPOS = [
  ['edificio', 'Edificios'],
  ['objeto', 'Objetos y animales'],
  ['linea', 'Caminos, vallas y muros'],
  ['zona', 'Zonas (se rellenan solas)'],
];

function crearPaleta() {
  const p = $('#paleta');
  p.innerHTML = '';
  const herr = el('div', { class: 'herramientas' },
    botonHerramienta('seleccionar', '↖', 'Seleccionar y mover (V)'),
    botonHerramienta('mano', '✋', 'Mover la vista (H, o arrastrar con el botón derecho)'),
    botonHerramienta('terreno', '⛰', 'Aplanar terreno: dibuja la zona (T)'),
  );
  p.append(herr);
  for (const [cat, titulo] of GRUPOS) {
    const items = plano.catalogo.elementos.filter((c) => c.categoria === cat);
    if (!items.length) continue;
    const g = el('details', { open: true }, el('summary', {}, titulo));
    for (const c of items) {
      g.append(el('button', {
        class: 'item', 'data-ref': c.id, title: c.medidas ? `${c.medidas[0]} × ${c.medidas[1]} m, ${c.medidas[2]} m de alto` : c.nombre,
        onclick: () => elegirRef(c.id),
      }, el('span', { class: 'muestra', style: `background:${c.color}` }), c.nombre));
    }
    p.append(g);
  }
  marcarHerramienta();
}

function botonHerramienta(h, icono, titulo) {
  return el('button', { class: 'herr', 'data-h': h, title: titulo, onclick: () => usarHerramienta(h) }, el('span', {}, icono));
}

function usarHerramienta(h, ref = null) {
  if (estado.borrador && estado.borrador.puntos.length >= 2) terminarBorrador();
  estado.herramienta = h;
  estado.ref = ref;
  estado.borrador = null;
  estado.fantasma = null;
  if (h === 'terreno') estado.borrador = { tipo: 'terreno', ref: null, puntos: [] };
  marcarHerramienta();
  pista();
  pedirDibujo();
}

function elegirRef(id) {
  const c = plano.cat[id];
  if (c.categoria === 'edificio' || c.categoria === 'objeto') {
    usarHerramienta('colocar', id);
  } else {
    usarHerramienta(c.categoria, id);
    estado.borrador = { tipo: c.categoria, ref: id, puntos: [] };
  }
}

function marcarHerramienta() {
  document.querySelectorAll('#paleta .herr').forEach((b) => b.classList.toggle('activo', b.dataset.h === estado.herramienta));
  document.querySelectorAll('#paleta .item').forEach((b) => b.classList.toggle('activo', b.dataset.ref === estado.ref));
  $('#lienzo').dataset.h = estado.herramienta;
}

function pista() {
  const t = {
    seleccionar: 'Clic: seleccionar · Mayús+clic: añadir · Arrastrar: mover o seleccionar con un recuadro · R: girar 15° · Supr: borrar · Ctrl+D: duplicar',
    mano: 'Arrastra para mover la vista · Rueda: zoom',
    colocar: 'Clic: colocar · Q / E: girar 15° (Mayús: 90°) · Esc: terminar',
    linea: 'Clic: añadir punto · Doble clic o Intro: terminar · Retroceso: quitar el último punto · Esc: cancelar',
    zona: 'Clic: añadir esquina · Doble clic o Intro: cerrar la zona · Retroceso: quitar la última · Esc: cancelar',
    terreno: 'Dibuja la zona que se aplanará: clic en cada esquina · Doble clic o Intro: cerrar',
  };
  $('#pista').textContent = t[estado.herramienta] || '';
}

// ---------------------------------------------------------------------------------------------------------------
// Capas
// ---------------------------------------------------------------------------------------------------------------
function crearCapas() {
  const c = vista.capas;
  const p = $('#capas');
  const check = (k, texto) => el('label', {}, el('input', { type: 'checkbox', checked: c[k], onchange: (e) => { c[k] = e.target.checked; pedirDibujo(); } }), texto);
  p.append(
    el('label', {}, 'Fondo ', el('select', { onchange: (e) => { c.fondo = e.target.value; pedirDibujo(); } },
      el('option', { value: 'mapa', selected: c.fondo === 'mapa' }, 'Mapa pintado'),
      el('option', { value: 'biomas' }, 'Colores del terreno'),
      el('option', { value: 'ninguno' }, 'Ninguno'))),
    el('label', {}, 'Relieve ', el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: c.relieve, oninput: (e) => { c.relieve = +e.target.value; pedirDibujo(); } })),
    check('curvas', 'Curvas de nivel (cada 5 m)'),
    check('arboles', 'Bosque actual del mapa'),
    check('limite', 'Límite del asentamiento'),
    check('cuadricula', 'Cuadrícula'),
    check('etiquetas', 'Nombres'),
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Botones de arriba
// ---------------------------------------------------------------------------------------------------------------
function conectarBotones() {
  $('#b-deshacer').onclick = () => { plano.deshacer(); limpiarSeleccion(); };
  $('#b-rehacer').onclick = () => { plano.rehacer(); limpiarSeleccion(); };
  $('#b-encuadrar').onclick = () => { vista.encuadrar(terreno.info.tamano_m[0] * 1.15, terreno.info.tamano_m[1] * 1.15); pedirDibujo(); };
  $('#b-guardar').onclick = guardarArchivo;
  $('#b-abrir').onclick = () => $('#archivo').click();
  $('#archivo').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      plano.abrir(JSON.parse(await f.text()));
      limpiarSeleccion();
      aviso(`Plano abierto: ${plano.elementos.length} elementos.`);
    } catch (err) { aviso(err.message, true); }
  };
  $('#b-imagen').onclick = () => {
    $('#lienzo').toBlob((b) => descargar(b, `plano_${terreno.info.id}.png`));
  };
  $('#b-nuevo').onclick = () => {
    if (plano.elementos.length && !confirm('¿Empezar un plano vacío? (Se puede deshacer con Ctrl+Z.)')) return;
    plano.guardarPaso();
    plano.elementos = [];
    plano.cambiado();
    limpiarSeleccion();
  };
  $('#b-github').onclick = async () => {
    const g = await planoDeGithub(terreno.info.id);
    if (!g) { aviso('Todavía no hay ningún plano de este asentamiento guardado en GitHub.', true); return; }
    if (!confirm(`¿Abrir la versión de GitHub (${fecha(g.guardado)}, ${g.elementos.length} elementos)? Se puede deshacer con Ctrl+Z.`)) return;
    plano.guardarPaso();
    const pasado = plano.pasado;
    plano.cargar(g, g.guardado);
    plano.pasado = pasado;
    plano.alCambiar();
    limpiarSeleccion();
    aviso('Abierta la versión de GitHub.');
  };
  $('#b-ayuda').onclick = () => $('#ayuda').showModal();
  $('#ayuda-cerrar').onclick = () => $('#ayuda').close();
}

function descargar(blob, nombre) {
  const a = el('a', { href: URL.createObjectURL(blob), download: nombre });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function guardarArchivo() {
  const datos = plano.exportar();
  descargar(new Blob([JSON.stringify(datos, null, 1)], { type: 'application/json' }), `plano_${terreno.info.id}.json`);
  aviso(`Guardado plano_${terreno.info.id}.json con ${datos.elementos.length} elementos.`);
}

// ---------------------------------------------------------------------------------------------------------------
// Selección y edición
// ---------------------------------------------------------------------------------------------------------------
function limpiarSeleccion() {
  estado.seleccion = estado.seleccion.filter((id) => plano.buscar(id));
  panelPropiedades();
  pedirDibujo();
}

function seleccionar(ids) {
  estado.seleccion = ids;
  panelPropiedades();
  panelLista();
  pedirDibujo();
}

function tolerancia() { return 7 / vista.cam.zoom; }

function elementoEn(p) {
  const orden = { edificio: 0, objeto: 1, linea: 2, terreno: 3, zona: 4 };
  const lista = [...plano.elementos].reverse().sort((a, b) => orden[a.tipo] - orden[b.tipo]);
  for (const e of lista) {
    if (e.tipo === 'edificio' || e.tipo === 'objeto') {
      if (dentro(p, plano.contorno(e))) return e;
      if (distPolilinea(p, plano.contorno(e), true) < tolerancia()) return e;
    } else if (e.tipo === 'linea') {
      const c = plano.cat[e.ref];
      const ancho = c && c.modo === 'camino' ? (e.ancho || c.ancho || 3) / 2 : 0;
      if (distPolilinea(p, e.puntos, !!e.cerrada) < ancho + tolerancia()) return e;
    } else if (dentro(p, e.puntos) || distPolilinea(p, e.puntos, true) < tolerancia()) return e;
  }
  return null;
}

function verticeEn(p) {
  for (const id of estado.seleccion) {
    const e = plano.buscar(id);
    if (!e || !e.puntos) continue;
    for (let i = 0; i < e.puntos.length; i++) {
      if (Math.hypot(e.puntos[i][0] - p[0], e.puntos[i][1] - p[1]) < tolerancia() * 1.3) return { e, i };
    }
  }
  return null;
}

function asaGiroEn(p) {
  if (estado.seleccion.length !== 1) return null;
  const e = plano.buscar(estado.seleccion[0]);
  if (!e || e.puntos) return null;
  const a = vista.asaGiro(e);
  return Math.hypot(a[0] - p[0], a[1] - p[1]) < tolerancia() * 1.4 ? e : null;
}

function mover(e, dx, dy) {
  if (e.puntos) e.puntos = e.puntos.map(([x, y]) => [x + dx, y + dy]);
  else { e.x += dx; e.y += dy; }
}

function girarSeleccion(g) {
  const lista = estado.seleccion.map((id) => plano.buscar(id)).filter((e) => e && !e.puntos);
  if (!lista.length) return;
  plano.guardarPaso();
  for (const e of lista) e.giro = (((e.giro || 0) + g) % 360 + 360) % 360;
  plano.cambiado();
}

function duplicar() {
  if (!estado.seleccion.length) return;
  plano.guardarPaso();
  const nuevos = [];
  for (const id of estado.seleccion) {
    const e = plano.buscar(id);
    if (!e) continue;
    const c = JSON.parse(JSON.stringify(e));
    c.id = plano.nuevoId(c.tipo);
    mover(c, 5, 5);
    plano.elementos.push(c);
    nuevos.push(c.id);
  }
  plano.cambiado();
  seleccionar(nuevos);
}

function borrarSeleccion() {
  if (!estado.seleccion.length) return;
  plano.borrar(estado.seleccion);
  seleccionar([]);
}

function terminarBorrador() {
  const b = estado.borrador;
  if (!b) return;
  const minimo = b.tipo === 'linea' ? 2 : 3;
  if (b.puntos.length < minimo) { aviso(`Hacen falta al menos ${minimo} puntos.`, true); return; }
  const e = { tipo: b.tipo, ref: b.ref, puntos: b.puntos };
  if (b.tipo === 'zona') { e.giro = 0; e.densidad = 1; }
  if (b.tipo === 'terreno') {
    e.modo = 'aplanar';
    const s = terreno.estadisticas(b.puntos, dentro);
    e.altura = s ? r1(s.mediana) : null;
    e.borde = 15;
  }
  if (b.tipo === 'linea') {
    const c = plano.cat[b.ref];
    if (c.modo === 'camino') e.ancho = c.ancho;
    else e.cerrada = false;
  }
  plano.anadir(e);
  estado.borrador = { tipo: b.tipo, ref: b.ref, puntos: [] };
  seleccionar([e.id]);
}

// ---------------------------------------------------------------------------------------------------------------
// Ratón y teclado sobre el lienzo
// ---------------------------------------------------------------------------------------------------------------
function conectarLienzo() {
  const lz = $('#lienzo');
  const pos = (ev) => { const r = lz.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
  lz.addEventListener('contextmenu', (e) => e.preventDefault());
  lz.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const [sx, sy] = pos(ev);
    vista.zoomEn(sx, sy, Math.exp(-ev.deltaY * 0.0015));
    pedirDibujo();
  }, { passive: false });

  lz.addEventListener('pointerdown', (ev) => {
    lz.setPointerCapture(ev.pointerId);
    const s = pos(ev);
    const p = vista.aMundo(s);
    if (ev.button === 1 || ev.button === 2 || estado.herramienta === 'mano' || espacio) {
      arrastre = { tipo: 'vista', s, cam: { ...vista.cam } };
      return;
    }
    if (ev.button !== 0) return;
    const h = estado.herramienta;
    if (h === 'colocar') {
      const c = plano.cat[estado.ref];
      const e = plano.anadir({ tipo: c.categoria, ref: c.id, x: r2(p[0]), y: r2(p[1]), giro: estado.giroFantasma, escala: 1 });
      estado.seleccion = [e.id];
      panelPropiedades();
      return;
    }
    if (h === 'linea' || h === 'zona' || h === 'terreno') {
      if (ev.detail >= 2) { terminarBorrador(); pedirDibujo(); return; }
      estado.borrador.puntos.push([r2(p[0]), r2(p[1])]);
      pedirDibujo();
      return;
    }
    // Seleccionar
    const g = asaGiroEn(p);
    if (g) { plano.guardarPaso(); arrastre = { tipo: 'giro', e: g }; return; }
    const v = verticeEn(p);
    if (v) {
      if (ev.altKey) {
        const minimo = v.e.tipo === 'linea' ? 2 : 3;
        if (v.e.puntos.length > minimo) { plano.guardarPaso(); v.e.puntos.splice(v.i, 1); plano.cambiado(); }
        return;
      }
      plano.guardarPaso();
      arrastre = { tipo: 'vertice', ...v };
      return;
    }
    const e = elementoEn(p);
    if (e && ev.detail >= 2 && e.puntos && estado.seleccion.includes(e.id)) {
      // Doble clic sobre un borde: añadir un punto ahí
      let mejor = -1, md = Infinity;
      const n = e.puntos.length, cerrada = e.tipo !== 'linea' || e.cerrada;
      for (let i = 0; i < n - 1 + (cerrada ? 1 : 0); i++) {
        const d = distPolilinea(p, [e.puntos[i], e.puntos[(i + 1) % n]], false);
        if (d < md) { md = d; mejor = i; }
      }
      if (md < tolerancia() * 2) { plano.guardarPaso(); e.puntos.splice(mejor + 1, 0, [r2(p[0]), r2(p[1])]); plano.cambiado(); }
      return;
    }
    if (e) {
      if (ev.shiftKey) {
        seleccionar(estado.seleccion.includes(e.id) ? estado.seleccion.filter((i) => i !== e.id) : [...estado.seleccion, e.id]);
        return;
      }
      if (!estado.seleccion.includes(e.id)) seleccionar([e.id]);
      plano.guardarPaso();
      arrastre = { tipo: 'mover', ultimo: p, movido: false };
      return;
    }
    if (!ev.shiftKey) seleccionar([]);
    arrastre = { tipo: 'caja', desde: p, suma: ev.shiftKey };
  });

  lz.addEventListener('pointermove', (ev) => {
    const s = pos(ev);
    const p = vista.aMundo(s);
    estado.raton = estado.borrador && estado.borrador.puntos.length ? p : null;
    barraEstado(p);
    if (estado.herramienta === 'colocar' && estado.ref) {
      const c = plano.cat[estado.ref];
      estado.fantasma = { tipo: c.categoria, ref: c.id, x: p[0], y: p[1], giro: estado.giroFantasma, escala: 1 };
    }
    if (arrastre) {
      if (arrastre.tipo === 'vista') {
        vista.cam.x = arrastre.cam.x - (s[0] - arrastre.s[0]) / vista.cam.zoom;
        vista.cam.y = arrastre.cam.y - (s[1] - arrastre.s[1]) / vista.cam.zoom;
      } else if (arrastre.tipo === 'mover') {
        const dx = p[0] - arrastre.ultimo[0], dy = p[1] - arrastre.ultimo[1];
        for (const id of estado.seleccion) { const e = plano.buscar(id); if (e) mover(e, dx, dy); }
        arrastre.ultimo = p;
        arrastre.movido = true;
      } else if (arrastre.tipo === 'vertice') {
        arrastre.e.puntos[arrastre.i] = [r2(p[0]), r2(p[1])];
      } else if (arrastre.tipo === 'giro') {
        let g = (Math.atan2(p[1] - arrastre.e.y, p[0] - arrastre.e.x) * 180) / Math.PI;
        if (ev.shiftKey) g = Math.round(g / 15) * 15;
        arrastre.e.giro = r1((g + 360) % 360);
      } else if (arrastre.tipo === 'caja') {
        estado.caja = [arrastre.desde, p];
      }
      if (arrastre.tipo !== 'vista' && arrastre.tipo !== 'caja') panelPropiedades();
    }
    pedirDibujo();
  });

  const soltar = () => {
    if (!arrastre) return;
    if (arrastre.tipo === 'mover') {
      if (!arrastre.movido) plano.pasado.pop();
      else {
        for (const id of estado.seleccion) {
          const e = plano.buscar(id);
          if (e && !e.puntos) { e.x = r2(e.x); e.y = r2(e.y); } else if (e) e.puntos = e.puntos.map(([x, y]) => [r2(x), r2(y)]);
        }
        plano.cambiado();
      }
    } else if (arrastre.tipo === 'vertice' || arrastre.tipo === 'giro') {
      plano.cambiado();
    } else if (arrastre.tipo === 'caja' && estado.caja) {
      const [a, b] = estado.caja;
      const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      const ids = plano.elementos.filter((e) => {
        const [cx, cy] = e.puntos ? centro(e.puntos) : [e.x, e.y];
        return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
      }).map((e) => e.id);
      seleccionar(arrastre.suma ? [...new Set([...estado.seleccion, ...ids])] : ids);
    }
    estado.caja = null;
    arrastre = null;
    pedirDibujo();
  };
  lz.addEventListener('pointerup', soltar);
  lz.addEventListener('pointercancel', soltar);
  lz.addEventListener('pointerleave', () => { estado.fantasma = null; pedirDibujo(); });

  window.addEventListener('keydown', (ev) => {
    if (ev.target.closest('input, select, textarea')) return;
    const k = ev.key.toLowerCase();
    const ctrl = ev.ctrlKey || ev.metaKey;
    if (k === ' ') { espacio = true; ev.preventDefault(); return; }
    if (ctrl && k === 'z') { ev.preventDefault(); ev.shiftKey ? plano.rehacer() : plano.deshacer(); limpiarSeleccion(); return; }
    if (ctrl && k === 'y') { ev.preventDefault(); plano.rehacer(); limpiarSeleccion(); return; }
    if (ctrl && k === 's') { ev.preventDefault(); guardarArchivo(); return; }
    if (ctrl && k === 'd') { ev.preventDefault(); duplicar(); return; }
    if (ctrl && k === 'a') { ev.preventDefault(); seleccionar(plano.elementos.map((e) => e.id)); return; }
    if (k === 'escape') {
      if (estado.borrador && estado.borrador.puntos.length) { estado.borrador.puntos = []; pedirDibujo(); return; }
      usarHerramienta('seleccionar');
      seleccionar([]);
      return;
    }
    if (k === 'enter') { terminarBorrador(); pedirDibujo(); return; }
    if (k === 'backspace' && estado.borrador && estado.borrador.puntos.length) { estado.borrador.puntos.pop(); pedirDibujo(); ev.preventDefault(); return; }
    if (k === 'delete' || k === 'backspace') { ev.preventDefault(); borrarSeleccion(); return; }
    if (k === 'v') usarHerramienta('seleccionar');
    if (k === 'h') usarHerramienta('mano');
    if (k === 't') usarHerramienta('terreno');
    if (k === 'q' || k === 'e') {
      const g = (ev.shiftKey ? 90 : 15) * (k === 'q' ? -1 : 1);
      if (estado.herramienta === 'colocar') {
        estado.giroFantasma = (estado.giroFantasma + g + 360) % 360;
        if (estado.fantasma) estado.fantasma.giro = estado.giroFantasma;
        pedirDibujo();
      } else girarSeleccion(g);
    }
    if (k === 'r') girarSeleccion(ev.shiftKey ? -15 : 15);
    if (k.startsWith('arrow') && estado.seleccion.length) {
      ev.preventDefault();
      const d = ev.shiftKey ? 5 : 0.5;
      const dx = k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0;
      const dy = k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0;
      plano.guardarPaso();
      for (const id of estado.seleccion) { const e = plano.buscar(id); if (e) mover(e, dx, dy); }
      plano.cambiado();
    }
  });
  window.addEventListener('keyup', (ev) => { if (ev.key === ' ') espacio = false; });
}

function barraEstado(p) {
  const h = terreno.altura(p[0], p[1]);
  const u = terreno.aUnreal(p[0], p[1]);
  $('#estado').textContent =
    `X ${r1(p[0])} m · Y ${r1(p[1])} m · Altura ${h === null ? '—' : r1(h) + ' m'} · Unreal (${Math.round(u[0])}, ${Math.round(u[1])}) cm`;
}

// ---------------------------------------------------------------------------------------------------------------
// Panel de propiedades
// ---------------------------------------------------------------------------------------------------------------
function campoNumero(texto, valor, alCambiar, extra = {}) {
  return el('label', { class: 'campo' }, el('span', {}, texto),
    el('input', { type: 'number', value: valor, step: extra.step || 0.5, min: extra.min, max: extra.max, onchange: (e) => alCambiar(+e.target.value) }),
    extra.unidad ? el('em', {}, extra.unidad) : null);
}

function cambiar(e, fn) {
  plano.guardarPaso();
  fn(e);
  plano.cambiado();
}

function panelPropiedades() {
  const p = $('#propiedades');
  p.innerHTML = '';
  const sel = estado.seleccion.map((id) => plano.buscar(id)).filter(Boolean);
  if (!sel.length) {
    p.append(el('p', { class: 'vacio' }, 'Elige algo en la paleta de la izquierda y dibújalo en el mapa, o haz clic en un elemento para editarlo.'));
    return;
  }
  if (sel.length > 1) {
    p.append(el('h3', {}, `${sel.length} elementos seleccionados`),
      el('div', { class: 'botones' },
        el('button', { onclick: duplicar }, 'Duplicar'),
        el('button', { class: 'peligro', onclick: borrarSeleccion }, 'Borrar')));
    return;
  }
  const e = sel[0];
  const c = plano.cat[e.ref];
  const titulo = e.tipo === 'terreno' ? 'Aplanar terreno' : (c ? c.nombre : e.ref);
  p.append(el('h3', {}, titulo));
  p.append(el('label', { class: 'campo' }, el('span', {}, 'Nombre'),
    el('input', { type: 'text', value: e.nombre || '', placeholder: '(opcional)', onchange: (ev) => cambiar(e, (x) => { x.nombre = ev.target.value || undefined; }) })));
  if (c) {
    const mismos = plano.catalogo.elementos.filter((o) => o.categoria === c.categoria);
    p.append(el('label', { class: 'campo' }, el('span', {}, 'Tipo'),
      el('select', { onchange: (ev) => cambiar(e, (x) => { x.ref = ev.target.value; }) },
        mismos.map((o) => el('option', { value: o.id, selected: o.id === e.ref }, o.nombre)))));
  }
  const info = [];
  if (e.tipo === 'edificio' || e.tipo === 'objeto') {
    p.append(
      campoNumero('X (este)', r2(e.x), (v) => cambiar(e, (x) => { x.x = v; }), { unidad: 'm' }),
      campoNumero('Y (sur)', r2(e.y), (v) => cambiar(e, (x) => { x.y = v; }), { unidad: 'm' }),
      campoNumero('Giro', r1(e.giro || 0), (v) => cambiar(e, (x) => { x.giro = ((v % 360) + 360) % 360; }), { step: 5, unidad: '°' }),
      campoNumero('Escala', e.escala || 1, (v) => cambiar(e, (x) => { x.escala = Math.max(0.1, v); }), { step: 0.05, min: 0.1, unidad: '×' }),
    );
    const [w, d, h] = plano.medidas(e);
    info.push(`Ocupa ${r1(w)} × ${r1(d)} m, ${r1(h)} m de alto.`);
    const s = terreno.estadisticas(plano.contorno(e), dentro);
    if (s) {
      const desnivel = s.max - s.min;
      info.push(`Terreno debajo: de ${r1(s.min)} a ${r1(s.max)} m (desnivel ${r1(desnivel)} m).`);
      if (desnivel > 2.5) info.push({ aviso: `Mucho desnivel: el edificio quedará hundido por un lado. Puedes aplanar el terreno (herramienta ⛰).` });
    }
    const u = terreno.aUnreal(e.x, e.y);
    info.push(`En Unreal: (${Math.round(u[0])}, ${Math.round(u[1])}) cm.`);
    if (c && !c.malla) info.push('Aún sin modelo de Unreal: saldrá como una caja de ese tamaño.');
  } else if (e.tipo === 'linea') {
    if (c && c.modo === 'camino') {
      p.append(campoNumero('Ancho', e.ancho || c.ancho, (v) => cambiar(e, (x) => { x.ancho = Math.max(0.5, v); }), { unidad: 'm' }));
    } else {
      p.append(el('label', { class: 'campo' }, el('span', {}, 'Cerrada'),
        el('input', { type: 'checkbox', checked: !!e.cerrada, onchange: (ev) => cambiar(e, (x) => { x.cerrada = ev.target.checked; }) })));
    }
    const L = longitud(e.puntos, !!e.cerrada);
    info.push(`Largo: ${r1(L)} m (${e.puntos.length} puntos).`);
    if (c && c.pieza && plano.cat[c.pieza]) info.push(`Unos ${Math.ceil(L / plano.cat[c.pieza].medidas[0])} tramos de ${plano.cat[c.pieza].medidas[0]} m.`);
    info.push('Arrastra los cuadraditos para mover los puntos. Doble clic en el borde: nuevo punto. Alt+clic en un punto: quitarlo.');
  } else if (e.tipo === 'zona') {
    const rel = c && c.relleno;
    if (rel && rel.modo === 'filas') {
      p.append(campoNumero('Dirección de las filas', r1(e.giro || 0), (v) => cambiar(e, (x) => { x.giro = ((v % 180) + 180) % 180; }), { step: 5, unidad: '°' }));
    }
    if (rel) p.append(campoNumero('Densidad', Math.round((e.densidad || 1) * 100), (v) => cambiar(e, (x) => { x.densidad = Math.max(0, v) / 100; }), { step: 10, min: 0, unidad: '%' }));
    const A = area(e.puntos);
    info.push(`Superficie: ${r2(A / 10000)} ha (${Math.round(A)} m²).`);
    if (rel) {
      const n = rel.modo === 'filas' ? A / (rel.entre_filas * rel.paso) : (A / 10000) * rel.por_hectarea;
      const pieza = plano.cat[rel.ref];
      info.push(`Unreal la rellenará con unas ${Math.round(n * (e.densidad ?? 1))} copias de «${pieza ? pieza.nombre : rel.ref}».`);
    } else info.push('Esta zona solo marca el suelo: no pone objetos.');
    info.push('Arrastra los cuadraditos para cambiar la forma. Doble clic en el borde: nueva esquina.');
  } else if (e.tipo === 'terreno') {
    const s = terreno.estadisticas(e.puntos, dentro);
    p.append(
      campoNumero('Altura final', e.altura ?? (s ? r1(s.mediana) : 0), (v) => cambiar(e, (x) => { x.altura = v; }), { step: 0.5, unidad: 'm' }),
      campoNumero('Borde suave', e.borde ?? 15, (v) => cambiar(e, (x) => { x.borde = Math.max(0, v); }), { step: 5, min: 0, unidad: 'm' }),
    );
    if (s) {
      info.push(`Terreno ahora: de ${r1(s.min)} a ${r1(s.max)} m (mediana ${r1(s.mediana)} m).`);
      p.append(el('div', { class: 'botones' }, el('button', { onclick: () => cambiar(e, (x) => { x.altura = r1(s.mediana); }) }, 'Usar la altura media')));
    }
    info.push(`Superficie: ${r2(area(e.puntos) / 10000)} ha.`);
  }
  p.append(el('div', { class: 'info' }, info.map((t) => (typeof t === 'string' ? el('p', {}, t) : el('p', { class: 'alerta' }, t.aviso)))));
  p.append(el('div', { class: 'botones' },
    el('button', { onclick: duplicar, title: 'Ctrl+D' }, 'Duplicar'),
    el('button', { class: 'peligro', onclick: borrarSeleccion, title: 'Supr' }, 'Borrar')));
}

// ---------------------------------------------------------------------------------------------------------------
// Lista de elementos
// ---------------------------------------------------------------------------------------------------------------
function panelLista() {
  const p = $('#lista');
  p.innerHTML = '';
  $('#cuenta').textContent = plano.elementos.length ? `(${plano.elementos.length})` : '';
  if (!plano.elementos.length) { p.append(el('p', { class: 'vacio' }, 'Todavía no hay nada.')); return; }
  for (const e of plano.elementos) {
    const c = plano.cat[e.ref];
    p.append(el('button', {
      class: 'fila' + (estado.seleccion.includes(e.id) ? ' activo' : ''),
      onclick: () => {
        seleccionar([e.id]);
        const [x, y] = e.puntos ? centro(e.puntos) : [e.x, e.y];
        vista.cam.x = x; vista.cam.y = y;
        pedirDibujo();
      },
    }, el('span', { class: 'muestra', style: `background:${c ? c.color : '#ff8c28'}` }), e.nombre || (c ? c.nombre : 'Aplanar terreno')));
  }
}

iniciar().catch((err) => {
  console.error(err);
  aviso('No se pudo abrir el editor: ' + err.message, true);
});
