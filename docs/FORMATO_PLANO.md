# Formato del plano (`plano_XX.json`)

Es el archivo que descarga el botón **Guardar plano**. Lleva todo lo necesario para construir el asentamiento en Unreal: el sitio, los elementos y las entradas del catálogo que usan.

## Coordenadas

- Metros desde el **centro del asentamiento** (`asentamiento.centro_rel_cm`, que se mide desde la esquina del landscape).
- **X hacia el este, Y hacia el sur**: los mismos ejes que Unreal.
- `giro` en grados: es el *yaw* de Unreal. Con 0, el modelo mira hacia +X (este); con 90, hacia +Y (sur).
- En Unreal: `posición (cm) = esquina del Landscape + centro_rel_cm + (x, y) × 100`. La esquina se lee siempre del actor Landscape real.

## Estructura

```json
{
  "formato": "unreal-map-builder/plano",
  "version": 1,
  "asentamiento": { "id": "O6", "nombre": "Granja y posada del lago", "centro_rel_cm": [1814830.2, 2377718.7], "suelo_m": 37.9 },
  "catalogo": { "id": "granja", "elementos": [ /* solo las entradas que se usan */ ] },
  "elementos": [ /* ver abajo */ ]
}
```

## Elementos

| `tipo` | Campos | Qué es |
|---|---|---|
| `edificio` | `ref`, `x`, `y`, `giro`, `escala`, `nombre`? | Un edificio. Se apoya en el punto más bajo del terreno bajo su planta y se hunde 20 cm |
| `objeto` | igual que `edificio` | Objeto suelto: pozo, carro, animal, árbol… |
| `linea` | `ref`, `puntos` [[x, y], …], `ancho`? (caminos), `cerrada`? (vallas) | Camino, valla, muro o seto |
| `zona` | `ref`, `puntos`, `giro` (dirección de las filas), `densidad` (1 = normal) | Zona que Unreal rellena sola (campos, pastos, arboledas) |
| `terreno` | `modo: "aplanar"`, `puntos`, `altura` (m sobre el mar), `borde` (m de transición) | Zona donde el suelo debe quedar llano. **Aún no se aplica en Unreal** |

`ref` es el `id` de una entrada del catálogo.

## Catálogo (`catalogos/<id>.json`)

| Campo | Para qué |
|---|---|
| `id`, `nombre`, `color` | Identificador, nombre en el editor y color en el plano |
| `categoria` | `edificio`, `objeto`, `linea`, `zona` o `pieza` (las piezas no salen en la paleta: rellenan vallas y zonas) |
| `medidas` | `[ancho X, fondo Y, alto]` en metros. Si hay malla, las reales (de `exportar_catalogo.py`) |
| `malla` | Ruta del modelo en Unreal (`/Game/...`). `null`: Unreal pone una caja de ese tamaño |
| `modo` (líneas) | `camino` (losas a lo ancho, `ancho` en m) o `valla` (repite la `pieza` a lo largo) |
| `relleno` (zonas) | `{"modo": "filas", "ref", "entre_filas", "paso"}` o `{"modo": "disperso", "ref", "por_hectarea"}`; `null` = solo marca el suelo |
| `colision`, `distancia_m` (piezas) | Opcionales. Por defecto chocan y se ven siempre las piezas de más de 3 m de alto; las bajas no chocan y desaparecen a 400 m |
