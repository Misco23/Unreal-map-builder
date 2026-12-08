# Llevar un plano a Unreal (proyecto HISTORIA)

Instrucciones para el Claude Code de cada PC. El usuario solo tiene que pasarle el archivo `plano_XX.json` y pedir "construye este plano en Unreal".

## Una sola vez

1. Copiar los scripts de este repositorio a HISTORIA:
   - `unreal/construir_plano.py` → `HISTORIA/Scripts/Python/construir_plano.py`
   - `unreal/exportar_catalogo.py` → `HISTORIA/Scripts/Python/exportar_catalogo.py`
2. Necesitan la clase C++ `CiudadSector`, que ya está en HISTORIA, y `historia_comun.py`.

## Cada vez que llega un plano

1. Guardar el plano en `HISTORIA/SourceAssets/Planos/plano_<ID>.json`.
2. Con el editor **cerrado**:
   ```
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File Tools/EjecutarPython.ps1 -Script Scripts/Python/construir_plano.py -Argumentos '{"plano": "SourceAssets/Planos/plano_O6.json"}'
   ```
3. Leer `Saved/Historia/ultimo_resultado.txt`: cuántos actores y copias, y los avisos (mallas que faltan, pendientes fuertes).
4. Sacar una captura cenital del asentamiento (`Scripts/Python/captura.py` o por MCP) y compararla con la imagen del editor (botón **Imagen**).
5. Decir al usuario qué probar:
   - abrir `L_GranContinente` e ir a la carpeta `GranContinente/Planos/<ID>` del Outliner;
   - comprobar que edificios, caminos, vallas y campos están donde los dibujó.

Todo lo construido lleva la etiqueta `Plano_<ID>`. Repetir el script borra lo anterior y lo vuelve a hacer.

**Git:** igual que la ciudad de la pagoda, si usa modelos de packs de Fab (que no van en Git), lo construido **no se sube**: cada PC lo construye y sale igual. El plano (`SourceAssets/Planos/*.json`) **sí** se sube. Lo lógico es añadir el paso a `Tools/PrepararCiudades.ps1`.

## Poner los modelos reales (catálogo)

Al principio el catálogo no tiene mallas y todo sale como cajas blancas del tamaño correcto. Para cambiarlas por los modelos de los packs:

1. Comprobar que los packs de la granja están añadidos desde Fab (`docs/PacksFab.md`): Stylized Farm House Kitbash, Medieval Farm Barn, FREE Animal Enclosures Pack, FREE Farm Paths and Stone Walls Kit y Low Poly Cow.
2. Listar sus modelos con medidas:
   ```
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File Tools/EjecutarPython.ps1 -Script Scripts/Python/exportar_catalogo.py -Modo Commandlet
   ```
   Sale `Saved/Historia/catalogo_mallas.json`.
3. Elegir, con el usuario, un modelo para cada entrada de `catalogos/granja.json` (de **este** repositorio): poner la `malla` y copiar sus `medidas` reales. Las piezas de valla se repiten a lo largo de su eje X, así que su medida X es el largo del tramo.
4. Subir el catálogo a este repositorio. El editor mostrará las plantas con el tamaño real.
5. Construir usando el catálogo nuevo (aunque el plano se guardara antes):
   ```
   ... -Argumentos '{"plano": "SourceAssets/Planos/plano_O6.json", "catalogo": "ruta/a/Unreal-map-builder/catalogos/granja.json"}'
   ```

Con `"solo_cajas": true` se construye todo con cajas, útil para revisar sitios y tamaños.

## Limitaciones de esta versión

- **Aplanar terreno** se guarda en el plano pero todavía no cambia el landscape: los edificios se apoyan en su punto más bajo.
- Los **caminos** sin malla salen como losas blancas planas. Falta pintarlos en el suelo del landscape o usar las piezas del kit de caminos.
- Los **animales** con esqueleto se ponen quietos, un actor por animal.
