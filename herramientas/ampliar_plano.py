"""Amplía un pueblo de un plano sin cambiar su distribución: separa todo desde el centro, agranda unos tipos de
edificio y ensancha los caminos. Los campos y caminos largos se estiran solo cerca del pueblo (sus partes lejanas
no se mueven), para que sigan pegados a él.

Uso:
  python herramientas/ampliar_plano.py planos/plano_E5.json --factor 1.6 --escala casa_pequena=1.4 \\
      --ancho camino_piedra=6 --ancho camino_tierra=7

Cómo se mueve cada punto, según su distancia r al centro del pueblo:
  - hasta r1 (el borde del pueblo): se aleja del centro 'factor' veces;
  - entre r1 y r2: el empuje va bajando poco a poco;
  - más allá de r2: no se mueve.
Al final comprueba que no haya edificios que se pisen ni caminos que atraviesen casas o campos.
Necesita: pip install shapely
"""

import argparse
import json
import math

from shapely.affinity import rotate, translate
from shapely.geometry import LineString, Polygon


def cargar(ruta):
    with open(ruta, encoding="utf-8") as f:
        return json.load(f)


class Deformacion:
    def __init__(self, centro, factor, r1, r2):
        self.c, self.k, self.r1, self.r2 = centro, factor, r1, r2

    def radio(self, r):
        if r <= self.r1:
            return r * self.k
        if r >= self.r2:
            return r
        return r + (self.k - 1) * self.r1 * (self.r2 - r) / (self.r2 - self.r1)

    def __call__(self, p):
        dx, dy = p[0] - self.c[0], p[1] - self.c[1]
        r = math.hypot(dx, dy)
        if r < 1e-9:
            return [p[0], p[1]]
        n = self.radio(r) / r
        return [round(self.c[0] + dx * n, 2), round(self.c[1] + dy * n, 2)]


def densificar(puntos, cerrada, d, cada):
    """Añade puntos cada 'cada' metros en los tramos que pasan por la zona de transición, para que se curven bien."""
    salida = []
    n = len(puntos)
    tramos = n if cerrada else n - 1
    for i in range(tramos):
        a, b = puntos[i], puntos[(i + 1) % n]
        salida.append(a)
        largo = math.hypot(b[0] - a[0], b[1] - a[1])
        ra = math.hypot(a[0] - d.c[0], a[1] - d.c[1])
        rb = math.hypot(b[0] - d.c[0], b[1] - d.c[1])
        if min(ra, rb) < d.r2 and largo > cada:
            m = int(largo // cada)
            for j in range(1, m + 1):
                t = j / (m + 1)
                salida.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    if not cerrada:
        salida.append(puntos[-1])
    return salida


def caja(e, cat):
    w, d, _ = [v * e.get("escala", 1) for v in cat[e["ref"]]["medidas"]]
    p = Polygon([(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)])
    return translate(rotate(p, e.get("giro", 0), origin=(0, 0)), e["x"], e["y"])


def comprobar(plano):
    cat = {c["id"]: c for c in plano["catalogo"]["elementos"]}
    E = plano["elementos"]
    cajas = {e["id"]: caja(e, cat) for e in E if "x" in e}
    ids = list(cajas)
    pisan = [(a, b) for i, a in enumerate(ids) for b in ids[i + 1:] if cajas[a].intersection(cajas[b]).area > 0.5]
    calles = []
    for e in E:
        if e["tipo"] != "linea" or cat[e["ref"]].get("modo") != "camino":
            continue
        franja = LineString(e["puntos"]).buffer((e.get("ancho") or cat[e["ref"]].get("ancho", 3)) / 2, cap_style=2)
        for i, cj in cajas.items():
            a = franja.intersection(cj).area
            if a > 0.5:
                calles.append((e["id"], i, round(a, 1)))
    campos = []
    for e in E:
        if e["tipo"] == "zona":
            z = Polygon(e["puntos"]).buffer(0)
            for i, cj in cajas.items():
                if z.intersection(cj).area > 0.5:
                    campos.append((e["id"], i))
    huecos = []
    for a in ids:
        huecos.append(min(cajas[a].distance(cajas[b]) for b in ids if b != a))
    huecos.sort()
    return pisan, calles, campos, huecos


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("plano")
    ap.add_argument("--salida", default=None, help="por defecto, sobrescribe el plano")
    ap.add_argument("--factor", type=float, default=1.6)
    ap.add_argument("--escala", action="append", default=[], help="tipo=factor, por ejemplo casa_pequena=1.4")
    ap.add_argument("--ancho", action="append", default=[], help="tipo=metros, por ejemplo camino_piedra=6")
    ap.add_argument("--transicion", type=float, default=500.0, help="metros entre el borde del pueblo y donde ya no se mueve nada")
    a = ap.parse_args()
    plano = cargar(a.plano)
    E = plano["elementos"]

    antes = comprobar(plano)
    sueltos = [e for e in E if "x" in e]
    cx = sum(e["x"] for e in sueltos) / len(sueltos)
    cy = sum(e["y"] for e in sueltos) / len(sueltos)
    r1 = max(math.hypot(e["x"] - cx, e["y"] - cy) for e in sueltos) + 15.0
    d = Deformacion((cx, cy), a.factor, r1, r1 + a.transicion)
    escalas = {k: float(v) for k, v in (s.split("=") for s in a.escala)}
    anchos = {k: float(v) for k, v in (s.split("=") for s in a.ancho)}

    for e in E:
        if "x" in e:
            e["x"], e["y"] = d([e["x"], e["y"]])
            if e["ref"] in escalas:
                e["escala"] = round(e.get("escala", 1) * escalas[e["ref"]], 3)
        else:
            cerrada = e["tipo"] in ("zona", "terreno") or bool(e.get("cerrada"))
            pts = e["puntos"]
            # Las zonas guardan a veces el primer punto repetido al final: se trata como cerrada igual
            e["puntos"] = [d(p) for p in densificar(pts, cerrada, d, 25.0)]
            if e["tipo"] == "linea" and e["ref"] in anchos:
                e["ancho"] = anchos[e["ref"]]

    despues = comprobar(plano)
    with open(a.salida or a.plano, "w", encoding="utf-8") as f:
        json.dump(plano, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print("Centro del pueblo (%.1f, %.1f), borde a %.0f m, transición hasta %.0f m" % (cx, cy, r1, r1 + a.transicion))
    for nombre, (p, c, z, h) in (("Antes", antes), ("Después", despues)):
        print("%s: %d edificios que se pisan, %d choques calle-edificio, %d edificios dentro de campos; hueco mínimo %.1f m, mediano %.1f m"
              % (nombre, len(p), len(c), len(z), h[0], h[len(h) // 2]))
    p, c, z, _ = despues
    for x in p:
        print("  se pisan:", x)
    for x in c:
        print("  calle sobre edificio:", x)
    for x in z:
        print("  edificio en campo:", x)


if __name__ == "__main__":
    main()
