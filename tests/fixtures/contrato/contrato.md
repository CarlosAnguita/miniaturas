# Contrato de datos v1 — app de pintura de miniaturas

Repo público (solo código): `CarlosAnguita/miniaturas`, publicado en `https://carlosanguita.github.io/miniaturas/`.
Repo privado (datos y fotos): `CarlosAnguita/miniaturas-data`, rama `main`.

La app escribe en el repo privado con la API de GitHub y un token fine-grained que el usuario pega una vez en cada dispositivo. Un asistente externo («Pincelín») lee las solicitudes y escribe las respuestas. Ambos repos se construyen en paralelo: respeta exactamente nombres, rutas y tipos. Todo texto para el usuario va en español (es-ES).

## Convenciones
- Todos los JSON llevan `"schema_version": 1`.
- Fechas ISO 8601 con zona. IDs `[a-z0-9-]{3,64}`. Colores `#rrggbb`.
- Coordenadas normalizadas 0–1 sobre la foto ya orientada (origen arriba a la izquierda). Punto: `[x, y]`.
- `vista`: `"frontal"` | `"trasera"`.
- Forma (`forma`): `{ "vista": "frontal", "tipo": "elipse", "cx": 0.5, "cy": 0.3, "rx": 0.1, "ry": 0.1 }` o `{ "vista": "frontal", "tipo": "poligono", "puntos": [[x,y], ...] }` (mínimo 3).
- Campos marcados con `?` son opcionales. No se admiten campos desconocidos en las respuestas de Pincelín, pero la app debe ignorar campos desconocidos sin romperse.
- Fotos: JPEG reorientado, sin EXIF, lado mayor ≤ 1600 px y < 900 KB.

## Rutas
| Ruta | Escribe |
|---|---|
| `inventario.json` | app |
| `fotos/<id>.jpg` | app (inmutable) |
| `proyectos/<proyecto_id>.json` | app |
| `solicitudes/<solicitud_id>.json` | app (inmutable; se sube DESPUÉS de sus fotos) |
| `respuestas/<solicitud_id>.json` | Pincelín |

## inventario.json
`{ schema_version, actualizado, pinturas: [Pintura] }`
`Pintura = { id, nombre, marca?, color, tipo, notas? }`
`tipo`: `"acrilica" | "lavado" | "contrast" | "metalica" | "imprimacion" | "otra"`.

## proyectos/<id>.json
`{ schema_version, id, nombre, creado, actualizado, fotos: { frontal, trasera? } (rutas), solicitud_actual? (id), pasos_hechos: [paso_id], ajustes_zonas?: { <zona_id>: { nombre?, formas? } }, archivado? }`

## solicitudes/<id>.json
Común: `{ schema_version, id, tipo, creada, inventario: [Pintura] }` (copia del inventario en ese momento).

`tipo: "pinturas"` → `+ { fotos: [ruta, ...] (1–6), notas? }`

`tipo: "guia"` → `+ {
  proyecto_id, nombre,
  fotos: { frontal, trasera? },
  esquema: { descripcion?, colores: [{ rol: "dominante"|"secundario"|"acento"|"otro", color, donde? }], pide_propuesta: bool },
  luz: { azimut, elevacion, atajo?, temperatura: "calida"|"neutra"|"fria" },
  foco?: { vista, punto },
  marcas?: [{ vista, punto, texto }],
  notas?,
  revision_de?: solicitud_id,
  cambios?: string,
  zonas_corregidas?: [Zona]
}`
Luz, relativa a la figura y vista desde la foto frontal:
- `azimut` 0–359: 0 = desde el frente (desde la cámara frontal); 90 = desde la derecha de la foto frontal; 180 = desde detrás; 270 = desde la izquierda de la foto frontal. En la foto trasera izquierda y derecha se invierten.
- `elevacion` 0–90: 0 = horizontal, 90 = cenital.
- `atajo?`: `"cenital" | "tres_cuartos" | "lateral"`.
Si `pide_propuesta` es true y no hay colores, Pincelín propone el esquema.

## respuestas/<id>.json
Común: `{ schema_version, solicitud_id, tipo, creada, estado: "ok"|"error", mensaje? }`
Con `estado: "error"`, `mensaje` es obligatorio y no hay más campos.

`tipo: "pinturas"` → `+ { pinturas: [{ nombre?, marca?, color, tipo, confianza: "alta"|"media"|"baja", duda?, foto?, punto?, duplicada_de? (id del inventario) }] }`

`tipo: "guia"` → `+ {
  resumen,
  esquema: { explicacion, colores: [{ rol, color, nombre, donde? }] },
  foco?: { vista, punto, explicacion },
  zonas: [Zona],
  mapa_luz: { nota, luces: [forma], sombras: [forma] },
  avisos: [{ falta, alternativa }],
  pasos: [Paso] (mínimo 1)
}`
`Zona = { id, nombre, material: "armadura"|"tela"|"piel"|"metal"|"cuero"|"peana"|"otro", color?, formas: [forma] }`
`Paso = { id, fase: "imprimacion"|"base"|"sombras"|"tono_medio"|"luces"|"perfilado"|"foco"|"peana"|"otro", titulo, zonas: [zona_id] (vacío = toda la figura), resaltar?: "luces"|"sombras", pinturas: [{ partes: [{ pintura_id, proporcion }], resultado?, nota? }], donde, como, para_que, error_tipico, arreglo, cuando_parar }`
`partes`: 1 pintura, o 2 para una mezcla. `pintura_id` debe existir en el inventario de la solicitud. Si falta la pintura, se admite `partes: []` solo con `resultado` (color objetivo) y `nota` (qué color hace falta) obligatorios; la app muestra esa muestra marcada como pintura que falta. `pinturas` también puede ir vacío.

## Aviso a Pincelín
Workflow en el repo privado, solo en push a `main` con archivos NUEVOS `solicitudes/*.json`. Por cada uno envía POST JSON `{ "event": "solicitud", "repo": "CarlosAnguita/miniaturas-data", "solicitud_id", "tipo", "ruta" }` a la URL del secreto `PINCELIN_WEBHOOK_URL` con `Authorization: Bearer ${PINCELIN_WEBHOOK_KEY}`.
