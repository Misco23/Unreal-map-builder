// Terreno de un asentamiento: alturas reales del Gran Continente e imágenes de fondo.
// Coordenadas: metros desde el centro del asentamiento, X hacia el este y Y hacia el sur (como en Unreal).

function cargarImagen(url) {
  return new Promise((ok, mal) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => mal(new Error('No se pudo cargar ' + url));
    im.src = url;
  });
}

export class Terreno {
  static async cargar(base) {
    const info = await (await fetch(base + 'terreno.json', { cache: 'no-cache' })).json();
    const buf = await (await fetch(base + info.alturas.archivo, { cache: 'no-cache' })).arrayBuffer();
    const crudo = new Int16Array(buf);
    const alt = new Float32Array(crudo.length);
    for (let i = 0; i < crudo.length; i++) alt[i] = crudo[i] * info.alturas.escala;
    const imagenes = {};
    for (const [clave, d] of Object.entries(info.imagenes)) {
      imagenes[clave] = { ...d, imagen: await cargarImagen(base + d.archivo) };
    }
    return new Terreno(info, alt, imagenes);
  }

  constructor(info, alt, imagenes) {
    this.info = info;
    this.alt = alt;
    this.imagenes = imagenes;
    const a = info.alturas;
    this.cols = a.columnas;
    this.filas = a.filas;
    this.paso = a.paso_m;
    this.ox = a.origen[0];
    this.oy = a.origen[1];
    this.ventana = info.ventana;
    this.capas = {};
    this._crearCapas();
  }

  // Altura del terreno (m sobre el mar) en un punto, interpolada entre vértices. null fuera de la ventana.
  altura(x, y) {
    const u = (x - this.ox) / this.paso, v = (y - this.oy) / this.paso;
    const i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= this.cols - 1 || j >= this.filas - 1) return null;
    const a = u - i, b = v - j, c = this.cols, h = this.alt;
    const k = j * c + i;
    return h[k] * (1 - a) * (1 - b) + h[k + 1] * a * (1 - b) + h[k + c] * (1 - a) * b + h[k + c + 1] * a * b;
  }

  // Alturas mínima, máxima y mediana dentro de un polígono (muestreo cada ~paso metros).
  estadisticas(poligono, dentro) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of poligono) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const paso = Math.max(1, Math.min(this.paso, (x1 - x0) / 6, (y1 - y0) / 6));
    const vals = [];
    for (let y = y0; y <= y1 + 1e-6; y += paso) {
      for (let x = x0; x <= x1 + 1e-6; x += paso) {
        if (!dentro([x, y], poligono)) continue;
        const h = this.altura(x, y);
        if (h !== null) vals.push(h);
      }
    }
    for (const [x, y] of poligono) { const h = this.altura(x, y); if (h !== null) vals.push(h); }
    if (!vals.length) return null;
    vals.sort((p, q) => p - q);
    return { min: vals[0], max: vals[vals.length - 1], mediana: vals[vals.length >> 1] };
  }

  // Capas calculadas una sola vez: relieve sombreado (con el agua) y curvas de nivel cada 5 m (gruesas cada 25 m).
  _crearCapas() {
    const { cols, filas, alt } = this;
    const sombra = document.createElement('canvas');
    sombra.width = cols; sombra.height = filas;
    const s = sombra.getContext('2d').createImageData(cols, filas);
    const p = this.paso;
    for (let j = 0; j < filas; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        const h = alt[k];
        const hx = alt[j * cols + Math.min(i + 1, cols - 1)] - alt[j * cols + Math.max(i - 1, 0)];
        const hy = alt[Math.min(j + 1, filas - 1) * cols + i] - alt[Math.max(j - 1, 0) * cols + i];
        // Luz desde el noroeste
        const nx = -hx / (2 * p), ny = -hy / (2 * p);
        const luz = (nx * -0.6 + ny * -0.6 + 0.55) / Math.sqrt(nx * nx + ny * ny + 1);
        const v = Math.max(0, Math.min(255, 128 + luz * 190));
        const o = k * 4;
        if (h < 0) { s.data[o] = 70; s.data[o + 1] = 130; s.data[o + 2] = 185; s.data[o + 3] = 200; }
        else { s.data[o] = v; s.data[o + 1] = v; s.data[o + 2] = v; s.data[o + 3] = 255; }
      }
    }
    sombra.getContext('2d').putImageData(s, 0, 0);
    this.capas.relieve = sombra;
    this.curvas = this._curvas(5);
  }

  // Curvas de nivel como segmentos (marching squares). Devuelve { finas, gruesas }: Float32Array [x1, y1, x2, y2, ...] en m.
  _curvas(cada) {
    const { cols, filas, alt, paso, ox, oy } = this;
    const finas = [], gruesas = [];
    let hmin = Infinity, hmax = -Infinity;
    for (const h of alt) { if (h < hmin) hmin = h; if (h > hmax) hmax = h; }
    const corte = (a, b, n) => (n - a) / (b - a);
    for (let n = Math.ceil(hmin / cada) * cada; n <= hmax; n += cada) {
      const lista = n % (cada * 5) === 0 ? gruesas : finas;
      for (let j = 0; j < filas - 1; j++) {
        for (let i = 0; i < cols - 1; i++) {
          const k = j * cols + i;
          const a = alt[k], b = alt[k + 1], c = alt[k + cols + 1], d = alt[k + cols];
          const caso = (a >= n ? 8 : 0) | (b >= n ? 4 : 0) | (c >= n ? 2 : 0) | (d >= n ? 1 : 0);
          if (caso === 0 || caso === 15) continue;
          const x = ox + i * paso, y = oy + j * paso;
          const arriba = [x + corte(a, b, n) * paso, y], der = [x + paso, y + corte(b, c, n) * paso];
          const abajo = [x + corte(d, c, n) * paso, y + paso], izq = [x, y + corte(a, d, n) * paso];
          const seg = {
            1: [izq, abajo], 2: [abajo, der], 3: [izq, der], 4: [arriba, der], 5: [izq, arriba, abajo, der], 6: [arriba, abajo],
            7: [izq, arriba], 8: [izq, arriba], 9: [arriba, abajo], 10: [izq, abajo, arriba, der], 11: [arriba, der], 12: [izq, der],
            13: [abajo, der], 14: [izq, abajo],
          }[caso];
          for (let s = 0; s < seg.length; s += 2) lista.push(seg[s][0], seg[s][1], seg[s + 1][0], seg[s + 1][1]);
        }
      }
    }
    return { finas: new Float32Array(finas), gruesas: new Float32Array(gruesas) };
  }

  // Rectángulo (m) que ocupa la rejilla de alturas
  rectAlturas() {
    return { x: this.ox - this.paso / 2, y: this.oy - this.paso / 2, ancho: this.cols * this.paso, alto: this.filas * this.paso };
  }

  // Coordenadas de Unreal (cm) de un punto local, suponiendo el landscape centrado (la esquina real la lee el importador).
  aUnreal(x, y) {
    const esq = this.info.landscape.esquina_cm_si_centrado;
    const c = this.info.centro_rel_cm;
    return [esq[0] + c[0] + x * 100, esq[1] + c[1] + y * 100];
  }
}
