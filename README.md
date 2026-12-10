# Unreal Map Builder

Editor web para diseñar los asentamientos del **Gran Continente** (proyecto de Unreal *HISTORIA*) sobre su terreno real, y construirlos después en Unreal tal cual se dibujaron.

**Abrir el editor:** https://misco23.github.io/Unreal-map-builder/

## Qué se puede hacer

- Ver el terreno real del asentamiento:
  - el mapa pintado del juego;
  - el relieve y las curvas de nivel cada 5 m;
  - el bosque actual;
  - el tamaño previsto del asentamiento.
- Colocar **edificios y objetos** (casa, granero, molino, silo, pozo, carro, vacas…) con su tamaño real y su orientación.
- Dibujar **caminos, vallas, muros y setos** punto a punto.
- Dibujar **zonas** que Unreal rellena solas: campos de trigo o maíz en filas, huertos, frutales, pastos con vacas y arboledas.
- Marcar zonas para **aplanar el terreno**.
- Ver la información de cada elemento:
  - el desnivel del terreno debajo (avisa si es mucho);
  - la superficie;
  - cuántas plantas o animales saldrán;
  - sus coordenadas en Unreal.
- Deshacer y rehacer. El trabajo se guarda solo en el navegador.
- **Guardar plano** descarga `plano_XX.json`, que es lo que se pasa a Unreal.

Los controles están en el botón **?** del editor.

## De aquí a Unreal

1. Diseña el asentamiento y pulsa **Guardar plano**.
2. Pásale el archivo al Claude Code de tu PC y pídele "construye este plano en Unreal".
   Él sigue [docs/INTEGRACION_UNREAL.md](docs/INTEGRACION_UNREAL.md):
   - copia el plano al proyecto HISTORIA;
   - ejecuta `unreal/construir_plano.py`;
   - comprueba el resultado.
3. Mientras un tipo de elemento no tenga su modelo de Fab asignado en el catálogo, en Unreal sale como una caja blanca de su tamaño.

## Contenido

| Ruta | Qué es |
|---|---|
| `index.html`, `js/`, `css/` | El editor (sin instalación: es una página web) |
| `datos/asentamientos.json` | Los 28 asentamientos y lugares del mapa; `preparado` indica cuáles se pueden abrir |
| `datos/<ID>/` | Datos de cada asentamiento, sacados de HISTORIA: alturas (`alturas.bin`, decímetros en int16), mapa pintado, colores del terreno y bosque |
| `catalogos/` | Qué se puede colocar en cada tipo de asentamiento, con medidas y (cuando lo haya) el modelo de Unreal |
| `herramientas/preparar_asentamiento.py` | Prepara los datos de otro asentamiento desde HISTORIA |
| `herramientas/ampliar_plano.py` | Amplía un pueblo sin cambiar su distribución (separa, agranda edificios y ensancha calles) y comprueba que nada choque |
| `unreal/construir_plano.py` | Script del editor de Unreal que construye un plano |
| `unreal/exportar_catalogo.py` | Script del editor de Unreal que lista los modelos de los packs con sus medidas |
| `docs/FORMATO_PLANO.md` | Formato del plano y del catálogo |
| `docs/INTEGRACION_UNREAL.md` | Pasos para construir un plano en Unreal |

## Preparar otro asentamiento

Los códigos (`O6`, `S3`, `E1`…) son los de `docs/Encargo_Mapa3D_GranContinente.md` en HISTORIA.

```
pip install opencv-python-headless numpy
python herramientas/preparar_asentamiento.py --historia RUTA/A/HISTORIA --id S3
```

Necesita los archivos de Git LFS de `SourceAssets/GranContinente/generado/` en HISTORIA (`git lfs pull`).
Si no están, se pueden pasar en otra carpeta con `--texturas`.
Después, en `js/main.js`, añade a `CATALOGO_POR_ASENTAMIENTO` qué catálogo usa.

## Probarlo en local

Los navegadores no dejan abrir el editor con doble clic en `index.html`, porque carga archivos de datos. Hace falta servirlo:

```
python -m http.server 8000
```

y abrir http://localhost:8000.
