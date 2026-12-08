"""Construye en el Gran Continente un asentamiento dibujado con Unreal Map Builder (plano_XX.json).

Se copia en HISTORIA/Scripts/Python/ y el plano en HISTORIA/SourceAssets/Planos/.
Uso: Tools/EjecutarPython.ps1 -Script Scripts/Python/construir_plano.py -Argumentos '{"plano": "SourceAssets/Planos/plano_O6.json"}'
Argumentos opcionales:
  "catalogo": "ruta/a/granja.json"  -> usa las mallas de ese catalogo en vez de las que lleva el plano dentro
  "solo_cajas": true                -> todo como cajas, aunque haya mallas (para revisar tamanos y sitios)

Que hace:
  - edificios y objetos: un actor por elemento, apoyado en el punto mas bajo del terreno bajo su planta y hundido 20 cm;
  - vallas, muros y caminos: tramos a lo largo de la linea, que siguen la pendiente;
  - zonas: las rellena con filas (cultivos, frutales) o al azar (animales, arboles), siempre igual (semilla fija);
  - las copias repetidas van en actores ACiudadSector (copias de pocas mallas: miles cuestan casi lo mismo que unas pocas);
  - sin malla en el catalogo, pone una caja blanca del tamano del elemento.
Se puede repetir: borra antes todo lo que tenga la etiqueta Plano_<ID>.
Coordenadas del plano: metros desde el centro del asentamiento, X hacia el este, Y hacia el sur, giro = yaw de Unreal.
"""

import json
import math
import os
import random
import sys
import zlib

import unreal

RAIZ = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir())
sys.path.append(os.path.join(RAIZ, "Scripts", "Python"))
import historia_comun as hc  # noqa: E402

RUTA_MAPA = "/Game/GranContinente/Mapas/L_GranContinente"
CUBO = "/Engine/BasicShapes/Cube"
SECTOR_M = 350.0           # lado de cada trozo de copias
HUNDIR_M = 0.2             # los edificios se hunden un poco para que no se vea hueco debajo
TRAMO_CAMINO_M = 4.0
MAX_COPIAS_ZONA = 200000
FORMATO = "unreal-map-builder/plano"
EAL = unreal.EditorAssetLibrary


class Constructor:
    def __init__(self, plano, cat, solo_cajas):
        a = plano["asentamiento"]
        self.id = a["id"]
        self.etiqueta = "Plano_" + self.id
        self.carpeta = "GranContinente/Planos/" + self.id
        self.cat = cat
        self.solo_cajas = solo_cajas
        self.mallas = {}
        self.limites = {}
        self.copias = {}          # (ruta, colision, sombra, distancia_cm) -> [unreal.Transform]
        self.actores = 0
        self.avisos = []
        tierra = [x for x in hc.actores().get_all_level_actors() if type(x) is unreal.Landscape]
        if not tierra:
            raise RuntimeError("No hay Landscape en el mapa")
        esq = tierra[0].get_actor_location()
        self.cx = esq.x + a["centro_rel_cm"][0]
        self.cy = esq.y + a["centro_rel_cm"][1]
        hc.informar("Esquina del landscape: (%.0f, %.0f). Centro de %s: (%.0f, %.0f)" % (esq.x, esq.y, self.id, self.cx, self.cy))

    # --- utilidades -------------------------------------------------------------------------------------------
    def aviso(self, texto):
        if texto not in self.avisos:
            self.avisos.append(texto)
            hc.informar("AVISO: " + texto)

    def mundo(self, x, y):
        return self.cx + x * 100.0, self.cy + y * 100.0

    def suelo(self, x, y):
        """Altura (cm) del terreno en un punto local; salta todo lo que no sea el landscape (arboles, agua, cajas...)."""
        wx, wy = self.mundo(x, y)
        ignorar = []
        for _ in range(12):
            g = hc.trazar_suelo(wx, wy, 400000.0, -60000.0, ignorar)
            if not g:
                return None
            if g[2] is None or isinstance(g[2], unreal.LandscapeProxy):
                return g[0].z
            ignorar.append(g[2])
        return None

    def asset(self, entrada):
        """(malla, es_caja) de una entrada del catalogo."""
        ruta = None if self.solo_cajas else entrada.get("malla")
        if ruta:
            if ruta not in self.mallas:
                m = EAL.load_asset(ruta) if EAL.does_asset_exist(ruta) else None
                if not m:
                    self.aviso("Falta la malla %s (%s): pongo una caja. Pack de Fab sin anadir en este PC?" % (ruta, entrada["id"]))
                self.mallas[ruta] = m
            if self.mallas[ruta]:
                return self.mallas[ruta], False
        if CUBO not in self.mallas:
            self.mallas[CUBO] = EAL.load_asset(CUBO)
        return self.mallas[CUBO], True

    def caja_de(self, malla):
        """(centro_x, centro_y, base_z) en cm de la caja que envuelve la malla (sin escalar)."""
        ruta = malla.get_path_name()
        if ruta not in self.limites:
            if isinstance(malla, unreal.StaticMesh):
                b = malla.get_bounding_box()
                mn, mx = b.min, b.max
            else:
                b = malla.get_bounds()
                mn, mx = b.origin - b.box_extent, b.origin + b.box_extent
            self.limites[ruta] = ((mn.x + mx.x) / 2.0, (mn.y + mx.y) / 2.0, mn.z)
        return self.limites[ruta]

    def transformacion(self, malla, caja, x, y, z_cm, giro, inclinacion, escala):
        """Transformacion para que el centro de la planta quede en (x, y) y la base a la altura z_cm.
        Caja: escala = medidas en m (el cubo mide 1 m y tiene el centro en medio). Malla: escala = factor por eje.
        Devuelve (posicion, rotacion, escala)."""
        wx, wy = self.mundo(x, y)
        rot = unreal.Rotator(roll=0.0, pitch=inclinacion, yaw=giro)
        if caja:
            return unreal.Vector(wx, wy, z_cm + escala[2] * 50.0), rot, unreal.Vector(*escala)
        cx, cy, bz = self.caja_de(malla)
        cx, cy = cx * escala[0], cy * escala[1]
        a = math.radians(giro)
        ox, oy = cx * math.cos(a) - cy * math.sin(a), cx * math.sin(a) + cy * math.cos(a)
        return unreal.Vector(wx - ox, wy - oy, z_cm - bz * escala[2]), rot, unreal.Vector(*escala)

    def copia(self, malla, transformacion, colision, sombra, distancia_cm):
        pos, rot, esc = transformacion
        if isinstance(malla, unreal.SkeletalMesh):
            # Las mallas con esqueleto (animales) no admiten copias: un actor por animal
            a = hc.crear_actor(malla, pos, rot, self.etiqueta, self.carpeta + "/Animales")
            if a:
                a.set_actor_scale3d(esc)
                self.actores += 1
            return
        clave = (malla.get_path_name(), colision, sombra, distancia_cm)
        self.copias.setdefault(clave, []).append(transformacion)

    # --- elementos --------------------------------------------------------------------------------------------
    def edificio(self, e):
        c = self.cat.get(e["ref"])
        if not c:
            self.aviso("El catalogo no tiene '%s': me salto %s" % (e["ref"], e["id"]))
            return
        esc = float(e.get("escala", 1.0))
        malla, caja = self.asset(c)
        w, d, h = [v * esc for v in c["medidas"]]
        giro = float(e.get("giro", 0.0))
        a = math.radians(giro)
        zs = []
        for fx, fy in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5), (0.0, 0.0)):
            lx, ly = fx * w, fy * d
            z = self.suelo(e["x"] + lx * math.cos(a) - ly * math.sin(a), e["y"] + lx * math.sin(a) + ly * math.cos(a))
            if z is not None:
                zs.append(z)
        if not zs:
            self.aviso("Sin terreno debajo de %s: no se coloca" % e["id"])
            return
        hundir = HUNDIR_M * 100.0 if c["categoria"] == "edificio" else 2.0
        pos, rot, escala = self.transformacion(malla, caja, e["x"], e["y"], min(zs) - hundir, giro, 0.0, (w, d, h) if caja else (esc, esc, esc))
        nombre = "%s_%s" % (self.id, e.get("nombre") or e["id"])
        if caja:
            nombre = "Caja_" + nombre
        act = hc.crear_actor(malla, pos, rot, self.etiqueta, self.carpeta + ("/Edificios" if c["categoria"] == "edificio" else "/Objetos"), nombre)
        if act:
            act.set_actor_scale3d(escala)
            self.actores += 1
        if max(zs) - min(zs) > 250.0:
            self.aviso("%s esta en una pendiente de %.1f m: queda hundido por un lado (aplanar el terreno lo arreglaria)" % (nombre, (max(zs) - min(zs)) / 100.0))

    def a_lo_largo(self, puntos, largo_pieza, medidas, malla, caja, medidas_malla, colision, sombra, distancia_cm, hundir_cm, ancho=None):
        """Reparte piezas a lo largo de una polilinea, estiradas para que cada tramo quede justo, siguiendo la pendiente.
        ancho: si se da, la pieza tambien se estira de lado hasta ese ancho (caminos)."""
        n_total = 0
        for (ax, ay), (bx, by) in zip(puntos[:-1], puntos[1:]):
            largo = math.hypot(bx - ax, by - ay)
            if largo < 0.05:
                continue
            n = max(1, int(round(largo / largo_pieza)))
            paso = largo / n
            giro = math.degrees(math.atan2(by - ay, bx - ax))
            for k in range(n):
                t0, t1, tm = k / n, (k + 1) / n, (k + 0.5) / n
                x, y = ax + (bx - ax) * tm, ay + (by - ay) * tm
                z0 = self.suelo(ax + (bx - ax) * t0, ay + (by - ay) * t0)
                z1 = self.suelo(ax + (bx - ax) * t1, ay + (by - ay) * t1)
                if z0 is None or z1 is None:
                    continue
                incl = math.degrees(math.atan2(z1 - z0, paso * 100.0))
                if caja:
                    escala = (paso + 0.02, medidas[1], medidas[2])
                else:
                    escala = (paso / max(0.01, medidas_malla[0]), (ancho / max(0.01, medidas_malla[1])) if ancho else 1.0, 1.0)
                tr = self.transformacion(malla, caja, x, y, (z0 + z1) / 2.0 - hundir_cm, giro, incl, escala)
                self.copia(malla, tr, colision, sombra, distancia_cm)
                n_total += 1
        return n_total

    def linea(self, e):
        c = self.cat.get(e["ref"])
        if not c or len(e.get("puntos", [])) < 2:
            return
        puntos = [tuple(p) for p in e["puntos"]]
        if e.get("cerrada"):
            puntos.append(puntos[0])
        if c.get("modo") == "camino":
            ancho = float(e.get("ancho") or c.get("ancho") or 3.0)
            malla, caja = self.asset(c)
            med = c.get("medidas") or [TRAMO_CAMINO_M, ancho, 0.06]
            if caja:
                med = [TRAMO_CAMINO_M, ancho, 0.06]
            n = self.a_lo_largo(puntos, med[0], med, malla, caja, med, False, False, 0, 1.0, ancho)
            if caja:
                self.aviso("Los caminos sin malla salen como losas blancas planas (provisional)")
        else:
            p = self.cat.get(c.get("pieza"))
            if not p:
                self.aviso("La valla '%s' no tiene pieza en el catalogo" % c["id"])
                return
            malla, caja = self.asset(p)
            n = self.a_lo_largo(puntos, p["medidas"][0], p["medidas"], malla, caja, p["medidas"], True, True, 40000, 5.0)
        hc.informar("  %s (%s): %d tramos" % (e.get("nombre") or e["id"], c["nombre"], n))

    def zona(self, e):
        c = self.cat.get(e["ref"])
        rel = c.get("relleno") if c else None
        dens = float(e.get("densidad", 1.0))
        if not rel or dens <= 0:
            return
        p = self.cat.get(rel["ref"])
        if not p:
            self.aviso("La zona '%s' usa '%s', que no esta en el catalogo" % (c["id"], rel["ref"]))
            return
        malla, caja = self.asset(p)
        pol = [tuple(q) for q in e["puntos"]]
        rng = random.Random(zlib.crc32(e["id"].encode("utf-8")))
        puntos = []
        if rel["modo"] == "filas":
            ef = rel["entre_filas"] / math.sqrt(dens)
            paso = rel["paso"] / math.sqrt(dens)
            g = math.radians(float(e.get("giro", 0.0)))
            u, v = (math.cos(g), math.sin(g)), (-math.sin(g), math.cos(g))
            pv = [q[0] * v[0] + q[1] * v[1] for q in pol]
            off = min(pv) + ef / 2.0
            while off < max(pv):
                # Cortes de la fila con el borde de la zona
                cortes = []
                for i in range(len(pol)):
                    a, b = pol[i], pol[(i + 1) % len(pol)]
                    va, vb = a[0] * v[0] + a[1] * v[1], b[0] * v[0] + b[1] * v[1]
                    if (va <= off) != (vb <= off):
                        t = (off - va) / (vb - va)
                        cortes.append((a[0] + (b[0] - a[0]) * t) * u[0] + (a[1] + (b[1] - a[1]) * t) * u[1])
                cortes.sort()
                for s0, s1 in zip(cortes[0::2], cortes[1::2]):
                    s = s0 + paso / 2.0
                    while s < s1:
                        j = 0.12 * paso
                        puntos.append((u[0] * s + v[0] * off + rng.uniform(-j, j), u[1] * s + v[1] * off + rng.uniform(-j, j)))
                        s += paso
                if len(puntos) > MAX_COPIAS_ZONA:
                    break
                off += ef
        else:
            area = abs(sum(pol[i - 1][0] * pol[i][1] - pol[i][0] * pol[i - 1][1] for i in range(len(pol)))) / 2.0
            n = int(round(area / 10000.0 * rel["por_hectarea"] * dens))
            sep = 0.5 * math.sqrt(area / max(1, n))
            x0, x1 = min(q[0] for q in pol), max(q[0] for q in pol)
            y0, y1 = min(q[1] for q in pol), max(q[1] for q in pol)
            intentos = 0
            while len(puntos) < n and intentos < n * 40:
                intentos += 1
                q = (rng.uniform(x0, x1), rng.uniform(y0, y1))
                if dentro(q, pol) and all((q[0] - o[0]) ** 2 + (q[1] - o[1]) ** 2 >= sep * sep for o in puntos[-200:]):
                    puntos.append(q)
        if len(puntos) > MAX_COPIAS_ZONA:
            self.aviso("La zona %s saldria con mas de %d copias: no se rellena (baja la densidad)" % (e["id"], MAX_COPIAS_ZONA))
            return
        alto = p["medidas"][2]
        colision = bool(p.get("colision", alto > 3.0))
        distancia = int(p.get("distancia_m", 0 if alto > 3.0 else 400) * 100)
        hechas = 0
        for (x, y) in puntos:
            z = self.suelo(x, y)
            if z is None:
                continue
            k = rng.uniform(0.85, 1.15)
            giro = rng.uniform(0.0, 360.0)
            escala = tuple(m * k for m in p["medidas"]) if caja else (k, k, k)
            self.copia(malla, self.transformacion(malla, caja, x, y, z - 3.0, giro, 0.0, escala), colision, False if alto < 1.5 else True, distancia)
            hechas += 1
        hc.informar("  %s (%s): %d copias de %s" % (e.get("nombre") or e["id"], c["nombre"], hechas, p["nombre"]))

    # --- copias en sectores -----------------------------------------------------------------------------------
    def crear_sectores(self, z_cm):
        if not self.copias:
            return 0
        clase = hc.clase_cpp("CiudadSector")
        if not clase:
            raise RuntimeError("Falta la clase CiudadSector: compila el proyecto")
        lado = SECTOR_M * 100.0
        sectores = {}
        for clave, lista in self.copias.items():
            for t in lista:
                s = (int(math.floor((t[0].x - self.cx) / lado)), int(math.floor((t[0].y - self.cy) / lado)))
                sectores.setdefault(s, {}).setdefault(clave, []).append(t)
        total = 0
        for (sx, sy), grupos in sorted(sectores.items()):
            act = hc.crear_actor(clase, unreal.Vector(self.cx + (sx + 0.5) * lado, self.cy + (sy + 0.5) * lado, z_cm), None,
                                 self.etiqueta, self.carpeta + "/Copias", "%s_Copias_%d_%d" % (self.id, sx, sy))
            act.set_editor_property("is_spatially_loaded", False)
            for (ruta, colision, sombra, distancia), lista in sorted(grupos.items()):
                tr = [unreal.Transform(pos, rot, esc) for pos, rot, esc in lista]
                act.anadir_copias(EAL.load_asset(ruta), tr, float(distancia), colision, sombra, {})
            total += act.total_copias()
            self.actores += 1
        return total


def dentro(q, pol):
    d = False
    j = len(pol) - 1
    for i in range(len(pol)):
        (xi, yi), (xj, yj) = pol[i], pol[j]
        if (yi > q[1]) != (yj > q[1]) and q[0] < (xj - xi) * (q[1] - yi) / (yj - yi) + xi:
            d = not d
        j = i
    return d


def ruta_absoluta(r):
    return r if os.path.isabs(r) else os.path.join(RAIZ, r)


def main():
    args = hc.argumentos()
    if "plano" not in args:
        raise RuntimeError('Falta el argumento "plano", por ejemplo {"plano": "SourceAssets/Planos/plano_O6.json"}')
    with open(ruta_absoluta(args["plano"]), encoding="utf-8") as f:
        plano = json.load(f)
    if plano.get("formato") != FORMATO:
        raise RuntimeError("%s no es un plano de Unreal Map Builder" % args["plano"])
    cat = {c["id"]: c for c in plano["catalogo"]["elementos"]}
    if args.get("catalogo"):
        with open(ruta_absoluta(args["catalogo"]), encoding="utf-8") as f:
            for c in json.load(f)["elementos"]:
                cat[c["id"]] = c
    if not hc.abrir_mapa(RUTA_MAPA):
        return
    b = Constructor(plano, cat, bool(args.get("solo_cajas")))
    hc.borrar_por_etiqueta(b.etiqueta)
    elementos = plano["elementos"]
    hc.informar("Plano de %s (%s): %d elementos" % (b.id, plano["asentamiento"]["nombre"], len(elementos)))
    aplanar = [e for e in elementos if e["tipo"] == "terreno"]
    if aplanar:
        b.aviso("Hay %d zonas para aplanar el terreno: esta version todavia no cambia el terreno" % len(aplanar))
    for e in elementos:
        if e["tipo"] == "zona":
            b.zona(e)
    for e in elementos:
        if e["tipo"] == "linea":
            b.linea(e)
    for e in elementos:
        if e["tipo"] in ("edificio", "objeto"):
            b.edificio(e)
    copias = b.crear_sectores(plano["asentamiento"].get("suelo_m", 0.0) * 100.0)
    hc.informar("Hecho: %d actores y %d copias. Avisos: %d" % (b.actores, copias, len(b.avisos)))
    hc.guardar_todo()


try:
    main()
except Exception as e:  # noqa: BLE001
    import traceback
    hc.error("Fallo: %s\n%s" % (e, traceback.format_exc()))
hc.terminar()
