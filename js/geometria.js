// Utilidades de geometría en 2D (metros).

export const rad = (g) => (g * Math.PI) / 180;

export function rotar([x, y], giro) {
  const c = Math.cos(rad(giro)), s = Math.sin(rad(giro));
  return [x * c - y * s, x * s + y * c];
}

// Esquinas de un rectángulo centrado en (x, y), de ancho (X local) por fondo (Y local), girado 'giro' grados.
export function esquinas(x, y, ancho, fondo, giro) {
  return [[-ancho / 2, -fondo / 2], [ancho / 2, -fondo / 2], [ancho / 2, fondo / 2], [-ancho / 2, fondo / 2]]
    .map((p) => { const [a, b] = rotar(p, giro); return [x + a, y + b]; });
}

export function dentro([x, y], pol) {
  let d = false;
  for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
    const [xi, yi] = pol[i], [xj, yj] = pol[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}

export function distSegmento([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function distPolilinea(p, puntos, cerrada) {
  let d = Infinity;
  const n = puntos.length;
  for (let i = 0; i < n - 1 + (cerrada ? 1 : 0); i++) d = Math.min(d, distSegmento(p, puntos[i], puntos[(i + 1) % n]));
  return d;
}

export function area(pol) {
  let s = 0;
  for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) s += (pol[j][0] + pol[i][0]) * (pol[j][1] - pol[i][1]);
  return Math.abs(s / 2);
}

export function longitud(puntos, cerrada) {
  let l = 0;
  const n = puntos.length;
  for (let i = 0; i < n - 1 + (cerrada ? 1 : 0); i++) {
    const a = puntos[i], b = puntos[(i + 1) % n];
    l += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return l;
}

export function centro(puntos) {
  let x = 0, y = 0;
  for (const p of puntos) { x += p[0]; y += p[1]; }
  return [x / puntos.length, y / puntos.length];
}

export const r1 = (v) => Math.round(v * 10) / 10;
export const r2 = (v) => Math.round(v * 100) / 100;
