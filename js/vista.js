// Dibujo del plano: fondo (mapa, relieve, curvas), elementos, selección y herramienta en curso.
import { area, centro, longitud, rad, r1 } from './geometria.js?v=3';

function aRgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export class Vista {
  constructor(lienzo, terreno, plano) {
    this.lienzo = lienzo;
    this.ctx = lienzo.getContext('2d');
    this.terreno = terreno;
    this.plano = plano;
    this.cam = { x: 0, y: 0, zoom: 1 };
    this.capas = { fondo: 'mapa', relieve: 0.45, curvas: true, arboles: false, limite: true, cuadricula: true, etiquetas: true };
    this.arboles = this._capaArboles();
    this.ajustar();
  }

  _capaArboles() {
    const d = this.terreno.imagenes.arboles;
    if (!d) return null;
    const c = document.createElement('canvas');
    c.width = d.imagen.width; c.height = d.imagen.height;
    const x = c.getContext('2d');
    x.drawImage(d.imagen, 0, 0);
    const px = x.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < px.data.length; i += 4) {
      const v = px.data[i];
      px.data[i] = 20; px.data[i + 1] = 90; px.data[i + 2] = 30; px.data[i + 3] = v * 0.6;
    }
    x.putImageData(px, 0, 0);
    return c;
  }

  ajustar() {
    const r = this.lienzo.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.ancho = r.width; this.alto = r.height; this.dpr = dpr;
    this.lienzo.width = Math.round(r.width * dpr);
    this.lienzo.height = Math.round(r.height * dpr);
  }

  encuadrar(ancho_m, alto_m) {
    this.cam.x = 0; this.cam.y = 0;
    this.cam.zoom = Math.min(this.ancho / ancho_m, this.alto / alto_m) * 0.9;
  }

  aPantalla([x, y]) {
    return [(x - this.cam.x) * this.cam.zoom + this.ancho / 2, (y - this.cam.y) * this.cam.zoom + this.alto / 2];
  }

  aMundo([sx, sy]) {
    return [(sx - this.ancho / 2) / this.cam.zoom + this.cam.x, (sy - this.alto / 2) / this.cam.zoom + this.cam.y];
  }

  zoomEn(sx, sy, factor) {
    const [mx, my] = this.aMundo([sx, sy]);
    this.cam.zoom = Math.max(0.05, Math.min(80, this.cam.zoom * factor));
    const [nx, ny] = this.aMundo([sx, sy]);
    this.cam.x += mx - nx; this.cam.y += my - ny;
  }

  // --- Dibujo ---------------------------------------------------------------------------------------------------
  dibujar(estado) {
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1d2228';
    ctx.fillRect(0, 0, this.ancho, this.alto);
    this._fondo();
    if (this.capas.limite) this._limite();
    if (this.capas.cuadricula) this._cuadricula();
    const orden = { zona: 0, terreno: 1, linea: 2, objeto: 3, edificio: 4 };
    const lista = [...this.plano.elementos].sort((a, b) => orden[a.tipo] - orden[b.tipo]);
    for (const e of lista) this._elemento(e, estado.seleccion.includes(e.id));
    if (this.capas.etiquetas) for (const e of lista) this._etiqueta(e);
    for (const id of estado.seleccion) { const e = this.plano.buscar(id); if (e) this._asas(e, estado.seleccion.length === 1); }
    if (estado.borrador) this._borrador(estado.borrador, estado.raton);
    if (estado.fantasma) this._elemento(estado.fantasma, false, 0.55);
    if (estado.caja) this._caja(estado.caja);
    this._escala();
  }

  _imagen(im, x, y, ancho, alto) {
    const [sx, sy] = this.aPantalla([x, y]);
    this.ctx.drawImage(im, sx, sy, ancho * this.cam.zoom, alto * this.cam.zoom);
  }

  _fondo() {
    const { ctx, terreno, capas } = this;
    const v = terreno.ventana;
    ctx.imageSmoothingEnabled = this.cam.zoom < 2;
    const im = terreno.imagenes[capas.fondo];
    if (im) this._imagen(im.imagen, im.origen[0], im.origen[1], im.imagen.width * im.m_por_px, im.imagen.height * im.m_por_px);
    else { ctx.fillStyle = '#8c8f74'; const [sx, sy] = this.aPantalla([v.x0, v.y0]); ctx.fillRect(sx, sy, v.ancho * this.cam.zoom, v.alto * this.cam.zoom); }
    const r = terreno.rectAlturas();
    ctx.imageSmoothingEnabled = true;
    if (capas.relieve > 0) {
      ctx.globalAlpha = capas.relieve;
      ctx.globalCompositeOperation = im ? 'multiply' : 'source-over';
      this._imagen(terreno.capas.relieve, r.x, r.y, r.ancho, r.alto);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    if (capas.arboles && this.arboles) {
      const a = terreno.imagenes.arboles;
      this._imagen(this.arboles, a.origen[0], a.origen[1], a.imagen.width * a.m_por_px, a.imagen.height * a.m_por_px);
    }
    if (capas.curvas) this._curvas();
  }

  _curvas() {
    const { ctx } = this;
    const [x0, y0] = this.aMundo([0, 0]);
    const [x1, y1] = this.aMundo([this.ancho, this.alto]);
    const z = this.cam.zoom, ox = this.ancho / 2 - this.cam.x * z, oy = this.alto / 2 - this.cam.y * z;
    const trazar = (v, color, grosor) => {
      ctx.beginPath();
      for (let i = 0; i < v.length; i += 4) {
        if (Math.max(v[i], v[i + 2]) < x0 || Math.min(v[i], v[i + 2]) > x1 || Math.max(v[i + 1], v[i + 3]) < y0 || Math.min(v[i + 1], v[i + 3]) > y1) continue;
        ctx.moveTo(v[i] * z + ox, v[i + 1] * z + oy);
        ctx.lineTo(v[i + 2] * z + ox, v[i + 3] * z + oy);
      }
      ctx.strokeStyle = color; ctx.lineWidth = grosor; ctx.stroke();
    };
    if (z > 0.35) trazar(this.terreno.curvas.finas, 'rgba(60,35,10,0.35)', 1);
    trazar(this.terreno.curvas.gruesas, 'rgba(60,35,10,0.7)', 1.4);
  }

  _limite() {
    const { ctx } = this;
    const t = this.terreno.info;
    const [cx, cy] = this.aPantalla([0, 0]);
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, (t.tamano_m[0] / 2) * this.cam.zoom, (t.tamano_m[1] / 2) * this.cam.zoom, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,230,120,0.6)';
    ctx.setLineDash([3, 6]);
    ctx.beginPath();
    ctx.arc(cx, cy, t.radio_m * this.cam.zoom, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill();
  }

  _paso() {
    const objetivo = 70 / this.cam.zoom;
    for (const p of [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]) if (p >= objetivo) return p;
    return 1000;
  }

  _cuadricula() {
    const { ctx } = this;
    const p = this._paso();
    const [x0, y0] = this.aMundo([0, 0]);
    const [x1, y1] = this.aMundo([this.ancho, this.alto]);
    ctx.lineWidth = 1;
    for (let x = Math.floor(x0 / p) * p; x <= x1; x += p) {
      ctx.strokeStyle = x === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)';
      const [sx] = this.aPantalla([x, 0]);
      ctx.beginPath(); ctx.moveTo(sx + 0.5, 0); ctx.lineTo(sx + 0.5, this.alto); ctx.stroke();
    }
    for (let y = Math.floor(y0 / p) * p; y <= y1; y += p) {
      ctx.strokeStyle = y === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)';
      const [, sy] = this.aPantalla([0, y]);
      ctx.beginPath(); ctx.moveTo(0, sy + 0.5); ctx.lineTo(this.ancho, sy + 0.5); ctx.stroke();
    }
  }

  _camino(puntos, cerrar) {
    const { ctx } = this;
    ctx.beginPath();
    puntos.forEach((p, i) => { const [sx, sy] = this.aPantalla(p); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
    if (cerrar) ctx.closePath();
  }

  _elemento(e, sel, alfa = 1) {
    const { ctx } = this;
    const c = this.plano.cat[e.ref] || { color: '#ff00ff', nombre: e.ref };
    ctx.save();
    ctx.globalAlpha = alfa;
    if (e.tipo === 'zona') {
      this._camino(e.puntos, true);
      ctx.fillStyle = aRgba(c.color, 0.38);
      ctx.fill();
      // Rayas en la dirección de las filas
      if (c.relleno && c.relleno.modo === 'filas') {
        ctx.save();
        ctx.clip();
        const [cx, cy] = this.aPantalla(centro(e.puntos));
        const sep = Math.max(4, (c.relleno.entre_filas || 2) * this.cam.zoom * Math.max(1, Math.ceil(5 / ((c.relleno.entre_filas || 2) * this.cam.zoom))));
        ctx.translate(cx, cy);
        ctx.rotate(rad(e.giro || 0));
        ctx.strokeStyle = aRgba(c.color, 0.7);
        ctx.lineWidth = 1;
        const R = 3000;
        for (let y = -R; y <= R; y += sep) { ctx.beginPath(); ctx.moveTo(-R, y); ctx.lineTo(R, y); ctx.stroke(); }
        ctx.restore();
      }
      this._camino(e.puntos, true);
      ctx.strokeStyle = sel ? '#fff' : aRgba(c.color, 1);
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.stroke();
    } else if (e.tipo === 'terreno') {
      this._camino(e.puntos, true);
      ctx.fillStyle = 'rgba(255,140,40,0.18)';
      ctx.fill();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = sel ? '#fff' : '#ff8c28';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (e.tipo === 'linea') {
      if (e.puntos.length < 2) { ctx.restore(); return; }
      if (c.modo === 'camino') {
        this._camino(e.puntos, false);
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.strokeStyle = sel ? '#ffffff' : aRgba(c.color, 0.95);
        ctx.lineWidth = Math.max(2, (e.ancho || c.ancho || 3) * this.cam.zoom) + (sel ? 3 : 0);
        ctx.stroke();
        if (sel) { ctx.strokeStyle = aRgba(c.color, 1); ctx.lineWidth = Math.max(2, (e.ancho || c.ancho || 3) * this.cam.zoom); ctx.stroke(); }
      } else {
        this._camino(e.puntos, !!e.cerrada);
        ctx.strokeStyle = sel ? '#fff' : aRgba(c.color, 1);
        const p = this.plano.cat[c.pieza];
        ctx.lineWidth = Math.max(2, (p ? p.medidas[1] : 0.3) * this.cam.zoom);
        if (c.modo === 'valla') ctx.setLineDash([Math.max(4, 2 * this.cam.zoom * 0.8), Math.max(2, 2 * this.cam.zoom * 0.2)]);
        ctx.stroke();
      }
    } else {
      const pts = this.plano.contorno(e);
      this._camino(pts, true);
      ctx.fillStyle = aRgba(c.color, e.tipo === 'edificio' ? 0.9 : 0.85);
      ctx.fill();
      ctx.strokeStyle = sel ? '#ffffff' : 'rgba(0,0,0,0.75)';
      ctx.lineWidth = sel ? 2.5 : 1;
      ctx.stroke();
      // Flecha: hacia dónde mira el modelo (eje X del modelo en Unreal)
      const [w] = this.plano.medidas(e);
      if (w * this.cam.zoom > 14) {
        const [sx, sy] = this.aPantalla([e.x, e.y]);
        const L = (w / 2) * this.cam.zoom * 0.8, a = rad(e.giro || 0);
        ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5; ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(a) * L, sy + Math.sin(a) * L);
        ctx.lineTo(sx + Math.cos(a + 2.6) * 6 + Math.cos(a) * L, sy + Math.sin(a + 2.6) * 6 + Math.sin(a) * L);
        ctx.moveTo(sx + Math.cos(a) * L, sy + Math.sin(a) * L);
        ctx.lineTo(sx + Math.cos(a - 2.6) * 6 + Math.cos(a) * L, sy + Math.sin(a - 2.6) * 6 + Math.sin(a) * L);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _etiqueta(e) {
    const { ctx } = this;
    const c = this.plano.cat[e.ref];
    if (!c) return;
    let texto = e.nombre || c.nombre, p;
    if (e.tipo === 'edificio' || e.tipo === 'objeto') {
      const [w, d] = this.plano.medidas(e);
      if (Math.max(w, d) * this.cam.zoom < 40) return;
      p = [e.x, e.y];
    } else if (e.tipo === 'zona' || e.tipo === 'terreno') {
      if (Math.sqrt(area(e.puntos)) * this.cam.zoom < 60) return;
      p = centro(e.puntos);
      if (e.tipo === 'terreno') texto = 'Aplanar' + (e.altura != null ? ' a ' + r1(e.altura) + ' m' : '');
    } else {
      if (longitud(e.puntos) * this.cam.zoom < 120 || !e.nombre) return;
      p = centro(e.puntos);
    }
    const [sx, sy] = this.aPantalla(p);
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(texto, sx, sy);
    ctx.fillStyle = '#fff';
    ctx.fillText(texto, sx, sy);
  }

  _asas(e, una) {
    const { ctx } = this;
    ctx.save();
    if (e.puntos) {
      for (const p of e.puntos) {
        const [sx, sy] = this.aPantalla(p);
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1565c0'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.rect(sx - 4.5, sy - 4.5, 9, 9); ctx.fill(); ctx.stroke();
      }
    } else if (una) {
      const [sx, sy] = this.aPantalla(this.asaGiro(e));
      const [cx, cy] = this.aPantalla([e.x, e.y]);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(sx, sy); ctx.stroke();
      ctx.fillStyle = '#ffb300'; ctx.strokeStyle = '#000';
      ctx.beginPath(); ctx.arc(sx, sy, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  // Posición (m) del asa de giro de un edificio u objeto: delante del modelo
  asaGiro(e) {
    const [w] = this.plano.medidas(e);
    const L = w / 2 + 22 / this.cam.zoom, a = rad(e.giro || 0);
    return [e.x + Math.cos(a) * L, e.y + Math.sin(a) * L];
  }

  _borrador(b, raton) {
    const { ctx } = this;
    const pts = raton ? [...b.puntos, raton] : b.puntos;
    if (!pts.length) return;
    ctx.save();
    const c = this.plano.cat[b.ref] || { color: '#ffffff' };
    if (b.tipo === 'zona' || b.tipo === 'terreno') {
      this._camino(pts, true);
      ctx.fillStyle = b.tipo === 'terreno' ? 'rgba(255,140,40,0.2)' : aRgba(c.color, 0.3);
      ctx.fill();
    }
    this._camino(pts, false);
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
    for (const p of b.puntos) {
      const [sx, sy] = this.aPantalla(p);
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sx, sy, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    // Largo del último tramo
    if (raton && b.puntos.length) {
      const a = b.puntos[b.puntos.length - 1];
      const l = Math.hypot(raton[0] - a[0], raton[1] - a[1]);
      const [sx, sy] = this.aPantalla(raton);
      ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(r1(l) + ' m', sx + 10, sy - 6); ctx.fillStyle = '#fff'; ctx.fillText(r1(l) + ' m', sx + 10, sy - 6);
    }
    ctx.restore();
  }

  _caja(c) {
    const { ctx } = this;
    const [ax, ay] = this.aPantalla(c[0]), [bx, by] = this.aPantalla(c[1]);
    ctx.save();
    ctx.fillStyle = 'rgba(30,136,229,0.15)'; ctx.strokeStyle = '#42a5f5'; ctx.setLineDash([4, 3]);
    ctx.fillRect(ax, ay, bx - ax, by - ay); ctx.strokeRect(ax, ay, bx - ax, by - ay);
    ctx.restore();
  }

  _escala() {
    const { ctx } = this;
    const p = this._paso() * (this._paso() * this.cam.zoom < 90 ? 2 : 1);
    const L = p * this.cam.zoom;
    const x = 16, y = this.alto - 22;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x - 8, y - 20, L + 70, 32);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x, y); ctx.lineTo(x + L, y); ctx.lineTo(x + L, y - 5); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '12px system-ui, sans-serif'; ctx.textBaseline = 'bottom'; ctx.textAlign = 'left';
    ctx.fillText(p >= 1000 ? p / 1000 + ' km' : p + ' m', x + L + 8, y + 2);
    // Norte
    const nx = this.ancho - 30, ny = 40;
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(nx, ny, 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(nx, ny - 13); ctx.lineTo(nx + 6, ny + 2); ctx.lineTo(nx - 6, ny + 2); ctx.fill();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '700 10px system-ui, sans-serif';
    ctx.fillText('N', nx, ny + 9);
    ctx.restore();
  }
}
