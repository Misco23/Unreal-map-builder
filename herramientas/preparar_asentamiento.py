"""Prepara los datos de un asentamiento del Gran Continente para el editor.

Lee del proyecto de Unreal (repositorio HISTORIA) el mapa de alturas, la textura pintada y los colores de bioma,
recorta la zona del asentamiento y la guarda en datos/<ID>/. Tambien rehace datos/asentamientos.json.

Uso:
  python herramientas/preparar_asentamiento.py --historia RUTA_A_HISTORIA --id O6
  python herramientas/preparar_asentamiento.py --historia RUTA_A_HISTORIA --id O6 --texturas CARPETA
(--texturas: carpeta con los PNG/JPG grandes si no estan en HISTORIA, por ejemplo porque Git LFS no los bajo.)

Coordenadas: metros desde el centro del asentamiento, X hacia el este, Y hacia el sur (igual que Unreal).
"""

import argparse
import json
import math
import os

import cv2
import numpy as np

ESP = 7.87402            # m entre vertices del landscape
RANGO_M = 1459.2         # decodificacion del PNG de 16 bits (Tools/generador_mapa/parametros.py)
ALTURA_CENTRO_M = 1159.2
VERT = (6351, 4827)
M_POR_PX_IMG = 4.0       # resolucion de las imagenes de fondo
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def buscar(nombre, carpetas):
    for c in carpetas:
        p = os.path.join(c, nombre)
        if os.path.exists(p) and os.path.getsize(p) > 1000:   # descarta punteros de LFS
            return p
    raise SystemExit("No encuentro %s (busque en %s)" % (nombre, carpetas))


def recortar(im, x0, y0, ancho, alto, interp):
    """Recorta una textura estirada sobre todo el landscape: x0, y0 en m desde la esquina."""
    tot = ((VERT[0] - 1) * ESP, (VERT[1] - 1) * ESP)
    sx, sy = im.shape[1] / tot[0], im.shape[0] / tot[1]
    m = np.float32([[sx * M_POR_PX_IMG, 0, x0 * sx], [0, sy * M_POR_PX_IMG, y0 * sy]])
    return cv2.warpAffine(im, m, (int(ancho / M_POR_PX_IMG), int(alto / M_POR_PX_IMG)), flags=interp | cv2.WARP_INVERSE_MAP,
                          borderMode=cv2.BORDER_REPLICATE)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--historia", required=True)
    ap.add_argument("--id", required=True)
    ap.add_argument("--texturas", default=None)
    ap.add_argument("--margen", type=float, default=1.6, help="ventana = tamano mayor x margen")
    a = ap.parse_args()
    gen = os.path.join(a.historia, "SourceAssets", "GranContinente", "generado")
    carpetas = [c for c in (a.texturas, gen, os.path.join(gen, "zonas")) if c]
    with open(os.path.join(gen, "datos_unreal.json"), encoding="utf-8") as f:
        datos = json.load(f)
    asent = {e["id"]: e for e in datos["asentamientos"]}
    e = asent[a.id]
    cx, cy = e["rel_cm"][0] / 100.0, e["rel_cm"][1] / 100.0
    lado = math.ceil(max(max(e["tamano_m"]), 2 * e["radio_m"]) * a.margen / 100.0) * 100.0
    x0, y0 = cx - lado / 2, cy - lado / 2          # m desde la esquina del landscape
    sal = os.path.join(RAIZ, "datos", a.id)
    os.makedirs(sal, exist_ok=True)

    # Alturas: decimetros en int16 (little endian), un valor por vertice del landscape
    u16 = cv2.imread(buscar("GranContinente_Alturas_6351x4827.png", carpetas), cv2.IMREAD_UNCHANGED)
    alt = (u16.astype(np.float32) - 32768.0) / 32768.0 * RANGO_M + ALTURA_CENTRO_M
    i0, j0 = int(math.floor(x0 / ESP)), int(math.floor(y0 / ESP))
    n = int(math.ceil(lado / ESP)) + 2
    trozo = alt[j0:j0 + n, i0:i0 + n]
    np.round(trozo * 10).astype("<i2").tofile(os.path.join(sal, "alturas.bin"))

    imagenes = {}
    for clave, nombre, interp, ext in (("mapa", "T_GranContinente_MapaPintado.jpg", cv2.INTER_CUBIC, "jpg"),
                                       ("biomas", "T_GranContinente_ColorBiomas.jpg", cv2.INTER_CUBIC, "jpg"),
                                       ("arboles", "densidad_arboles.png", cv2.INTER_LINEAR, "png")):
        im = cv2.imread(buscar(nombre, carpetas), cv2.IMREAD_UNCHANGED)
        r = recortar(im, x0, y0, lado, lado, interp)
        archivo = clave + "." + ext
        cv2.imwrite(os.path.join(sal, archivo), r, [cv2.IMWRITE_JPEG_QUALITY, 88] if ext == "jpg" else [])
        imagenes[clave] = {"archivo": archivo, "m_por_px": M_POR_PX_IMG, "origen": [-lado / 2, -lado / 2]}

    terreno = {
        "id": e["id"], "nombre": e["nombre"], "region": e["region"], "nota": e.get("nota", ""),
        "tamano_m": e["tamano_m"], "radio_m": e["radio_m"], "suelo_m": e["suelo_m"],
        "centro_rel_cm": e["rel_cm"],
        "ventana": {"x0": -lado / 2, "y0": -lado / 2, "ancho": lado, "alto": lado},
        "alturas": {"archivo": "alturas.bin", "columnas": int(trozo.shape[1]), "filas": int(trozo.shape[0]), "paso_m": ESP,
                    "origen": [round(i0 * ESP - cx, 3), round(j0 * ESP - cy, 3)], "escala": 0.1},
        "imagenes": imagenes,
        "landscape": {"esquina_cm_si_centrado": datos["landscape"]["esquina_cm_si_centrado"]},
    }
    with open(os.path.join(sal, "terreno.json"), "w", encoding="utf-8") as f:
        json.dump(terreno, f, ensure_ascii=False, indent=1)

    # Lista de todos los asentamientos (los preparados se pueden abrir en el editor)
    lista = []
    for s in datos["asentamientos"]:
        lista.append({"id": s["id"], "nombre": s["nombre"], "region": s["region"], "tamano_m": s["tamano_m"],
                      "preparado": os.path.exists(os.path.join(RAIZ, "datos", s["id"], "terreno.json"))})
    with open(os.path.join(RAIZ, "datos", "asentamientos.json"), "w", encoding="utf-8") as f:
        json.dump(lista, f, ensure_ascii=False, indent=1)
    print("%s preparado: ventana %.0f x %.0f m, %d x %d alturas (%.1f a %.1f m)" % (
        a.id, lado, lado, trozo.shape[1], trozo.shape[0], trozo.min(), trozo.max()))


if __name__ == "__main__":
    main()
