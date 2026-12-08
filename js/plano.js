// El plano de un asentamiento: lista de elementos, deshacer/rehacer, guardado automático y exportación.
import { esquinas, r1, r2 } from './geometria.js?v=3';

export const FORMATO = 'unreal-map-builder/plano';
export const VERSION = 1;

export class Plano {
  constructor(terreno, catalogo) {
    this.terreno = terreno;
    this.catalogo = catalogo;
    this.cat = Object.fromEntries(catalogo.elementos.map((e) => [e.id, e]));
    this.elementos = [];
    this.siguiente = 1;
    this.pasado = [];
    this.futuro = [];
    this.alCambiar = () => {};
    this.clave = 'umb-plano-' + terreno.info.id;
    this.base = null;
  }

  // --- Elementos ---------------------------------------------------------------------------------------------
  nuevoId(tipo) { return tipo.slice(0, 3) + '_' + (this.siguiente++); }

  buscar(id) { return this.elementos.find((e) => e.id === id); }

  medidas(e) {
    const c = this.cat[e.ref];
    const m = (c && c.medidas) || [4, 4, 4];
    const k = e.escala || 1;
    return [m[0] * k, m[1] * k, m[2] * k];
  }

  // Contorno del elemento (para dibujar, seleccionar y medir el desnivel)
  contorno(e) {
    if (e.tipo === 'edificio' || e.tipo === 'objeto') {
      const [w, d] = this.medidas(e);
      return esquinas(e.x, e.y, w, d, e.giro || 0);
    }
    return e.puntos;
  }

  anadir(e) {
    this.guardarPaso();
    e.id = e.id || this.nuevoId(e.tipo);
    this.elementos.push(e);
    this.cambiado();
    return e;
  }

  borrar(ids) {
    this.guardarPaso();
    this.elementos = this.elementos.filter((e) => !ids.includes(e.id));
    this.cambiado();
  }

  // --- Deshacer / rehacer -------------------------------------------------------------------------------------
  instantanea() { return JSON.stringify({ e: this.elementos, s: this.siguiente }); }

  restaurar(t) {
    const d = JSON.parse(t);
    this.elementos = d.e;
    this.siguiente = d.s;
  }

  guardarPaso() {
    this.pasado.push(this.instantanea());
    if (this.pasado.length > 200) this.pasado.shift();
    this.futuro = [];
  }

  deshacer() {
    if (!this.pasado.length) return false;
    this.futuro.push(this.instantanea());
    this.restaurar(this.pasado.pop());
    this.cambiado();
    return true;
  }

  rehacer() {
    if (!this.futuro.length) return false;
    this.pasado.push(this.instantanea());
    this.restaurar(this.futuro.pop());
    this.cambiado();
    return true;
  }

  cambiado() {
    this.guardarLocal();
    this.alCambiar();
  }

  // Copia en este navegador. 'base' = fecha de la versión de GitHub de la que salió (para saber si GitHub tiene otra más nueva).
  guardarLocal() {
    try {
      localStorage.setItem(this.clave, JSON.stringify({ ...this.exportar(), base_github: this.base || null }));
    } catch (_) { /* sin espacio: no pasa nada */ }
  }

  leerLocal() {
    try {
      const d = JSON.parse(localStorage.getItem(this.clave) || 'null');
      return d && d.formato === FORMATO ? d : null;
    } catch (_) { return null; }
  }

  // Carga los elementos de un plano sin pasar por deshacer (al abrir el editor)
  cargar(datos, base) {
    this.elementos = datos.elementos || [];
    let n = 0;
    for (const e of this.elementos) { const m = /_(\d+)$/.exec(e.id); if (m) n = Math.max(n, +m[1]); }
    this.siguiente = n + 1;
    this.base = base;
    this.pasado = [];
    this.futuro = [];
    this.guardarLocal();
  }

  // --- Guardar y abrir ----------------------------------------------------------------------------------------
  exportar() {
    const t = this.terreno.info;
    // Entradas del catálogo que usa el plano (y las piezas que rellenan vallas y zonas), para que Unreal no necesite nada más
    const usadas = new Set();
    const usar = (id) => {
      const c = this.cat[id];
      if (!c || usadas.has(id)) return;
      usadas.add(id);
      if (c.pieza) usar(c.pieza);
      if (c.relleno && c.relleno.ref) usar(c.relleno.ref);
    };
    this.elementos.forEach((e) => usar(e.ref));
    const limpiar = (e) => {
      const o = { ...e };
      for (const k of ['x', 'y']) if (k in o) o[k] = r2(o[k]);
      if ('giro' in o) o.giro = r1(((o.giro % 360) + 360) % 360);
      if (o.puntos) o.puntos = o.puntos.map(([x, y]) => [r2(x), r2(y)]);
      return o;
    };
    return {
      formato: FORMATO,
      version: VERSION,
      asentamiento: { id: t.id, nombre: t.nombre, centro_rel_cm: t.centro_rel_cm, suelo_m: t.suelo_m },
      coordenadas: 'Metros desde el centro del asentamiento. X hacia el este, Y hacia el sur. Giro en grados, igual que el yaw de Unreal.',
      guardado: new Date().toISOString(),
      catalogo: { id: this.catalogo.id, elementos: this.catalogo.elementos.filter((c) => usadas.has(c.id)) },
      elementos: this.elementos.map(limpiar),
    };
  }

  abrir(datos) {
    if (!datos || datos.formato !== FORMATO) throw new Error('Este archivo no es un plano del editor.');
    if (datos.asentamiento.id !== this.terreno.info.id) {
      throw new Error('Este plano es del asentamiento ' + datos.asentamiento.id + ', no de ' + this.terreno.info.id + '.');
    }
    this.guardarPaso();
    this.elementos = datos.elementos || [];
    let n = 0;
    for (const e of this.elementos) { const m = /_(\d+)$/.exec(e.id); if (m) n = Math.max(n, +m[1]); }
    this.siguiente = n + 1;
    this.cambiado();
  }
}
