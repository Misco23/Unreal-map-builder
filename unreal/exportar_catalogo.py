"""Lista los modelos (mallas) de unas carpetas de Unreal con sus medidas reales, para el catalogo de Unreal Map Builder.

Se copia en HISTORIA/Scripts/Python/ y se ejecuta en el PC (no cambia el mapa ni ningun asset: solo lee).
Uso: Tools/EjecutarPython.ps1 -Script Scripts/Python/exportar_catalogo.py -Modo Commandlet [-Argumentos '{"carpetas": ["/Game/Farm_House"]}']
Salida: Saved/Historia/catalogo_mallas.json. Con ella se rellena la "malla" y las "medidas" de cada entrada de
catalogos/<catalogo>.json en el repositorio Unreal-map-builder.
"""

import json
import os
import sys

import unreal

RAIZ = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir())
sys.path.append(os.path.join(RAIZ, "Scripts", "Python"))
import historia_comun as hc  # noqa: E402

# Packs de la Granja y posada del lago (O6), segun docs/PacksFab.md y Tools/assets_fab.json
CARPETAS = ["/Game/Farm_House", "/Game/BarnHouse", "/Game/EnclosKit", "/Game/PK_Equestrian", "/Game/Realistic_Cow",
            "/Game/Modular_Rural_Cabin"]
EAL = unreal.EditorAssetLibrary


def medidas(asset):
    """(medidas [x, y, z] en m, centro [x, y] en m, base z en m) de la caja que envuelve la malla."""
    if isinstance(asset, unreal.StaticMesh):
        b = asset.get_bounding_box()
        mn, mx = b.min, b.max
    else:
        b = asset.get_bounds()
        o, e = b.origin, b.box_extent
        mn, mx = o - e, o + e
    return ([round((mx.x - mn.x) / 100, 2), round((mx.y - mn.y) / 100, 2), round((mx.z - mn.z) / 100, 2)],
            [round((mx.x + mn.x) / 200, 2), round((mx.y + mn.y) / 200, 2)], round(mn.z / 100, 2))


def main():
    carpetas = hc.argumentos().get("carpetas", CARPETAS)
    lista = []
    for carpeta in carpetas:
        if not EAL.does_directory_exist(carpeta):
            hc.informar("No existe %s (pack sin anadir en este PC?)" % carpeta)
            continue
        n = 0
        for ruta in EAL.list_assets(carpeta, recursive=True, include_folder=False):
            datos = EAL.find_asset_data(ruta)
            clase = str(datos.asset_class_path.asset_name)
            if clase not in ("StaticMesh", "SkeletalMesh"):
                continue
            asset = EAL.load_asset(ruta)
            if not asset:
                continue
            m, c, z = medidas(asset)
            lista.append({"ruta": ruta.split(".")[0], "nombre": asset.get_name(), "tipo": clase, "carpeta": carpeta,
                          "medidas": m, "centro": c, "base_z": z})
            n += 1
        hc.informar("%s: %d mallas" % (carpeta, n))
    salida = os.path.join(RAIZ, "Saved", "Historia", "catalogo_mallas.json")
    os.makedirs(os.path.dirname(salida), exist_ok=True)
    with open(salida, "w", encoding="utf-8") as f:
        json.dump(lista, f, ensure_ascii=False, indent=1)
    hc.informar("Guardado %s (%d mallas)" % (salida, len(lista)))


try:
    main()
except Exception as e:  # noqa: BLE001
    import traceback
    hc.error("Fallo: %s\n%s" % (e, traceback.format_exc()))
hc.terminar()
