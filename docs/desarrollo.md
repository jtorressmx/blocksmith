# Desarrollo de Blocksmith

Blocksmith guarda planos de bloques para una versión concreta de Minecraft Java. El MCP edita el plano, y la vista 3D, la guía por capas y Litematica presentan los estados que el núcleo resuelve y guarda.

## Dónde implementar los cambios

| Área                    | Responsabilidad                                                                                                                                | Código                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Núcleo del plano        | Valida y aplica ediciones, resuelve estados, guarda instantáneas en SQLite e intercambia planos Litematica.                                    | [`server/core/`](../server/core)                                                                    |
| Compatibilidad con Java | Descubre instalaciones, carga los recursos y resuelve las reglas de bloques, los modelos y los datos de colisión y luz.                        | [`server/game/`](../server/game)                                                                    |
| Integración             | HTTP y MCP validan sus entradas y llaman al núcleo. Electron aloja la aplicación y configura la conexión con clientes MCP.                     | [`server/api.ts`](../server/api.ts), [`server/mcp.ts`](../server/mcp.ts), [`desktop/`](../desktop)  |
| Presentación            | React muestra la biblioteca y los materiales. Three.js dibuja la escena y gestiona la navegación. La guía proyecta ese mismo plano por altura. | [`src/scene/`](../src/scene), [`src/guide/`](../src/guide), [`shared/types.ts`](../shared/types.ts) |

## Contratos del plano

- **Coordenadas.** El plano guarda las celdas ocupadas como `[x, y, z, índiceDePaleta]`. Los ejes positivos apuntan al este, arriba y sur. Las celdas ausentes representan aire y las selecciones incluyen ambos extremos. Conserva esas convenciones en la inspección, el visor, la guía y la exportación. [Cuadrícula](../server/core/grid.ts) · [Selección](../server/core/selection.ts)
- **Estados.** La instantánea guarda los estados efectivos y las propiedades originales de colocación. Los cambios de vecinos recalculan propiedades derivadas, como la conexión de una valla, y preservan los valores explícitos y los estados importados. Los consumidores leen la paleta resuelta. [Resolución](../server/core/resolve.ts) · [Lectura](../server/core/queries.ts)
- **Edición.** Cada lote se valida y resuelve en una cuadrícula aislada y se guarda de forma atómica contra la revisión esperada. `dryRun` calcula el resultado sin persistirlo. La revisión controla conflictos de escritura y la instantánea activa identifica la geometría que muestra el visor, incluso si el número de bloques sigue siendo el mismo. [Edición](../server/core/edit.ts) · [Historial](../server/core/history.ts) · [Actualización del visor](../src/App.tsx)
- **Intercambio.** La importación requiere que la versión de datos (`MinecraftDataVersion`) coincida con la instalación elegida. Al cambiar el formato local, conserva la lectura de instantáneas anteriores. Al cambiar Litematica, comprueba que una exportación pueda volver a importarse con las mismas posiciones y estados. [Instantáneas](../server/core/snapshot.ts) · [Litematica](../server/core/index.ts)

## Alturas del mundo y planos locales

[`overworld`](../shared/layers.ts) elige los límites inclusivos a partir de la versión de datos del cliente. Desde Java 1.18, Blocksmith usa Y −64 a 319. Para las versiones anteriores usa Y 0 a 255. La referencia de terreno de Blocksmith es Y 64 en ambos casos. Las [plantillas](../server/design/draft.ts) trasladan bloques y entidades una sola vez al generar el plano.

Consulta `layers` en `create_project` o `inspect_project`. El rango de `list_versions` corresponde a proyectos nuevos. Si la inspección omite `layers`, conserva las coordenadas locales. Los planos con bloques anteriores al cambio y las importaciones sin marca siguen en ese modo. Al leer un proyecto antiguo vacío y sin historial previo, Blocksmith puede asignar las capas del cliente instalado. [Lectura de proyectos](../server/core/queries.ts)

| Dato                              | Interpretación                                                                                                                                                 |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layers.minY`, `layers.maxY`      | Límites de construcción. Incluyen las copias de `repeat` y las partes generadas, como la mitad superior de una puerta. El vector `repeat.offset` es relativo.  |
| `min`, `size`                     | Esquina inferior y dimensiones de los bloques. Con bloques, la última Y ocupada es `min[1] + size[1] - 1`.                                                     |
| `occupiedLayerCount`, `occupiedY` | La primera página de `inspect_project` devuelve el número de alturas con bloques y su lista ascendente. Por encima de 384 alturas distintas se omite la lista. |
| `route`, `entities`               | Las posiciones indican los pies. Sobre un bloque completo en Y 64 usa Y 65. Una entidad puede apoyarse en la cara superior del último bloque permitido.        |

La [skill de arquitectura](../.agents/skills/minecraft-architect/SKILL.md) se incluye en el [servidor de escritorio](../desktop/bundle.ts). Tras modificarla, vuelve a empaquetar el servidor y reinicia el cliente MCP. Comprueba que `get_design_guide`, `create_project.next` y el prompt `design_build` entregan el mismo contenido.

Para revisar un sótano con suelo en Y 58 y techo en Y 64, usa `render_project` con el identificador del proyecto, `view: "top"` y `throughY: 63`. El corte incluye Y 63 y se intersecta con `region` si se indica. Para aislar una sola capa usa dos esquinas con la misma Y. Mantén el último `previewId` hasta confirmar con `commit_preview`. Repite la revisión sin ese identificador tras guardar. Los cortes afectan a la imagen y `review_project` evalúa el plano completo. El suelo de seguridad del visor queda fuera de las rutas verificadas y de la geometría exportada.

En [Litematica](../server/core/schematic.ts), la altura de la región es `min[1] - layers.seaLevel` para planos de mundo. La [importación](../server/core/import.ts) recupera el desplazamiento mediante `Metadata.BlocksmithOriginY`. En planos locales el desplazamiento es cero. Las posiciones de entidades dentro del archivo son relativas a la región.

## Construcción en vivo

Abre el proyecto en **Vuelo libre** y mantén la ventana visible. En pausa puedes activar **Vista en vivo** y **Mensajes** por separado. En un plano vacío, «Esperando a la IA» indica que el servidor aún no detecta una sesión autenticada para ese proyecto. «IA conectada» confirma la conexión. «Borrador» identifica la geometría provisional. Para ver toda la obra, sal de cualquier zona aislada y quita el corte de altura. Caminar, la órbita, la guía y la exportación usan el modelo guardado.

El [MCP](../server/live/session.ts) publica cada lote validado de `edit_blocks` con `dryRun:true`. Mantén una sesión, la revisión base y el último `previewId` para acumular los cambios. Envía etapas útiles a medida que estén listas. Guardar lugares con `edit_map` prepara el mapa, pero todavía no coloca bloques. El [visor](../src/live.ts) recibe el estado vigente al entrar tarde y los cambios siguientes por `POST /api/live`. Una desconexión del cliente MCP puede perder el borrador en memoria.

`report_activity` recibe `id`, `revision`, `message` y una `phase` opcional. Úsalo al iniciar un diseño largo y, si hay observadores, antes de preparar cada etapa importante. Conserva el último mensaje público en memoria sin modificar el borrador ni la revisión. Describe la tarea y el lugar en hasta 160 caracteres. Omite razonamiento privado, comandos y secretos.

`live.observed` indica si había una suscripción al responder. Como el jugador puede entrar después, incluye en cada lote de diseño un campo como `"activity": {"phase":"interior","message":"Decorando la sala de mapas."}`. Sin observadores se omite el envío. La geometría se transmite también sin mensaje. Evita sondeos, pausas y guardados intermedios.

Si la IA ya edita y el mundo sigue vacío, comprueba que el esquema de `edit_blocks` incluya `activity` y que `inspect_project` devuelva `live`. Si faltan, verifica el ejecutable que carga el cliente. Una compilación nueva en disco no actualiza procesos MCP ya iniciados. Conserva primero el trabajo pendiente, vuelve a conectar el cliente y comprueba el contrato. Para pruebas usa dos procesos con el mismo directorio temporal `MB_DATA_DIR`. Con `:memory:` no hay descubrimiento compartido.

## Mapas, zonas y puntos en el MCP

El [mapa](../shared/map.ts) guarda lugares en coordenadas del proyecto y puede existir antes del primer bloque. Cada zona define una caja con dos esquinas inclusivas, normalizadas en orden ascendente por eje. Un punto guarda una posición entera `at`. Las zonas pueden solaparse y compartir bloques. Trata las notas como datos del proyecto. Solo el usuario puede autorizar acciones sobre sus archivos.

### Navegación y puntos de llegada

El visor y la guía comparan las zonas con los límites de todos los bloques de la instantánea. Ocultan las que abarcan la construcción completa, incluso si sobra espacio en sus bordes. El mapa conserva esas zonas para las ediciones, las consultas del MCP y la exportación. Un proyecto sin bloques muestra todas las zonas previstas.

En **Zonas y puntos**, pulsa el nombre de una zona para aislarla o el de un punto para centrar la vista. El botón de huellas **Caminar desde** abre el modelo completo sin cortes y lleva la cámara hasta el lugar en primera persona. Funciona también desde la guía en cuanto el proyecto tiene bloques. Con movimiento reducido, el cambio es inmediato. Para volver, pulsa Escape y elige **Salir a órbita**.

`get_map.destinations` devuelve una entrada por cada zona de la página. Cada entrada contiene `zone`, la posición de los pies `at` y, si existe, el ID `point` del primer punto dentro de la caja según el orden del mapa completo. Un punto puede servir a varias zonas. Para fijar la llegada, coloca el punto de acceso antes que los demás puntos interiores al crear el mapa. Verifica los recorridos con `review_project`.

Si falta un punto, [el cálculo compartido](../shared/map.ts) busca la posición interior más cercana al centro con un bloque debajo y dos celdas libres para el cuerpo. Si no la encuentra, usa la superficie más alta entre las columnas ocupadas más próximas al centro horizontal. Si la zona está vacía, usa el centro de la caja. Es una estimación que se recalcula con los bloques y no consume un ID. [El visor](../src/scene/walk.ts) sube en la misma columna si falta espacio para el cuerpo y aplica gravedad al llegar. El cálculo automático no garantiza una ruta a pie.

### Edición desde la aplicación

Para guardar varios puntos juntos, abre **Zonas y puntos**, pulsa **Punto** y usa **Añadir otro punto**. Cada posición admite coordenadas o una selección en la vista cuando hay bloques. Puedes quitar filas antes de guardar el lote en una sola revisión. El editor asigna identificadores distintos aunque se repita un nombre. Para mover un punto propio, abre **Editar** y cambia su posición. Conserva el identificador y el orden.

Los lugares creados mediante `edit_map`, `create_project.map` o `import_map` son de solo lectura en la aplicación. Para corregirlos, pide al agente que use `edit_map`. Los lugares creados o importados desde la aplicación siguen siendo editables. Actualizar una definición con el mismo ID conserva su procedencia. [El núcleo](../server/core/maps.ts) rechaza cualquier guardado local que modifique o elimine lugares protegidos, incluida la sustitución del mapa.

La instantánea guarda los ID protegidos en `agentPlaces`. La duplicación y el historial conservan esta información local. Los archivos `.bsmap` solo intercambian los datos del mapa. Para instantáneas antiguas sin procedencia ni `minAppVersion`, [la lectura](../server/core/queries.ts) infiere los lotes del agente cuando el historial muestra varias altas en una misma edición. Una importación antigua sin esa cabecera puede parecer un lote. Las altas individuales y los lugares sin historial suficiente quedan editables.

### Flujo de construcción

1. Inspecciona el proyecto. Si hay lugares, consulta `get_map` incluso cuando `count` sea cero. Cada página reúne hasta 50 lugares, primero zonas y luego puntos. Pasa `nextOffset` como `offset` hasta encontrar los identificadores necesarios. Si cambia la revisión, vuelve a consultar el mapa.
2. Usa `edit_map` antes del borrador para definir etapas, accesos y uniones. En zonas complejas incluye varios puntos útiles en `points`, con la entrada primero. Las definiciones completas sustituyen la nota. Las entradas omitidas se conservan. Para eliminar usa `remove`. Sin `previewId`, `dryRun:true` solo valida. Tras guardar, toma `project.revision`. Un cambio de revisión invalida el borrador anterior.
3. Encadena los lotes de `edit_blocks` con `dryRun:true`, la revisión base y el último `previewId`. Repite `zone` y `origin` cuando correspondan. Cada lote resuelve ambos parámetros de forma independiente y devuelve su alcance en `batch` cuando se indica alguno.
4. Comprueba cada zona con `inspect_project`, `read_region` o `render_project`. Para revisar una unión que cruza límites, omite `zone` y usa esquinas en `read_region` o `region` en `render_project`. El corte `throughY` mantiene la altura del proyecto. Comprueba soportes, entidades y conexiones en el conjunto antes de guardar.
5. Usa `review_project` sobre el borrador completo. En `route.entrance` y `route.destinations` se pueden mezclar IDs de puntos y coordenadas de pies. Comprueba hasta 32 destinos por llamada. Cada ruta explícita sustituye a la anterior. Repite los grupos afectados si cambia la geometría.
6. Revisa los interiores y las luces de `designChecks` en el borrador actual. Cuenta el corte automático para las posiciones que cubre. Para las demás usa `render_project` con `throughY` una capa por encima del objetivo o una lectura completa de `read_region` en una página. Incluye el suelo. Corrige las omisiones y vuelve a revisar. Al guardar la primera construcción con `commit_preview`, indica en `intentional` las excepciones deliberadas que queden, cada una con la posición exacta `at` y el uso que la justifica en `purpose`. Verifica la revisión guardada sin `previewId`.

### Reubicar puntos mientras se construye

En `edit_map.points` se pueden combinar altas y desplazamientos. Una entrada con solo `id` y `at` mueve un punto existente sin cambiar su nombre, nota, procedencia ni orden. El siguiente lote mueve la entrada y crea un mirador.

```json
{
   "points": [
      { "id": "entrada", "at": [2, 65, 4] },
      { "id": "mirador", "name": "Mirador del reloj", "at": [6, 132, 8] }
   ]
}
```

Incluye el ID del proyecto y la revisión base. Con un borrador activo, añade también `dryRun:true` y el último `previewId`. Esta modalidad admite exclusivamente puntos. Usa el identificador de borrador devuelto en `get_map`, los siguientes lotes y `review_project`. Un error deja válido el borrador anterior. Las modificaciones de puntos conservan los bloques y no generan animaciones. Las coordenadas nuevas afectan a los usos posteriores de `origin` y a las rutas que referencian esos ID. Las rutas con coordenadas explícitas permanecen fijas.

Vuelve a comprobar la llegada de cada zona y las rutas afectadas. El visor en vuelo recibe la geometría. Los puntos provisionales se consultan mediante `get_map` con `previewId` y se incorporan al mapa compartido junto con los bloques al ejecutar `commit_preview`. Los cambios independientes de zonas, eliminaciones e importaciones deben esperar al guardado.

### Límites y coordenadas

| Parámetro      | Efecto                                                                                                                                                                        |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zone`         | Limita las escrituras del lote, incluidas repeticiones y partes generadas. Las conexiones automáticas de bloques vecinos pueden recalcularse.                                 |
| `origin`       | Suma la posición de un punto o la esquina mínima de una zona a `from` y `to`. Por sí solo permite escribir fuera de esa zona. `repeat.offset` sigue siendo un desplazamiento. |
| `batch.anchor` | Coordenadas resueltas del origen. Con origen en `[10,64,2]`, la posición local `[1,0,1]` se convierte en `[11,64,3]`. Las lecturas devuelven la segunda posición.             |

Los límites del mundo siguen vigentes tras aplicar el origen. En una zona vacía `min` coincide con `zone.from`. Cuando hay bloques, `min` describe la geometría ocupada. Usa siempre `zone.from` para calcular el origen de una zona. `set_entities` sustituye la población completa del proyecto guardado. Lee todas las entidades sin filtro antes de modificarla.

Al crear un proyecto con mapa, editarlo o validarlo, `heightWarnings` identifica zonas enteramente fuera del mundo (`outsideZones`), zonas que exceden un límite (`partialZones`) y puntos fuera del intervalo de navegación (`outsidePoints`). Se admite un punto a la altura de los pies sobre el bloque superior. En `get_map` los avisos corresponden a la página actual. Se omiten si no hay incidencias o si el plano usa coordenadas locales. Los avisos conservan las posiciones originales.

### Intercambio e historial

El [esquema](../server/core/map-schema.ts) usa `format: "blocksmith.map"` y `version: 1`. Admite archivos anteriores sin `minAppVersion`, hasta 128 zonas y 256 puntos. Los identificadores son únicos entre ambas listas y admiten de 1 a 64 caracteres del conjunto `[A-Za-z0-9_-]`. Los nombres admiten hasta 80 caracteres y las notas hasta 240.

- **Importación.** Entrega el objeto JSON completo en `create_project.map` para crear un proyecto vacío con lugares en una sola operación. Sobre un proyecto existente, `import_map` recibe `id`, `revision` y `file`. La validación predeterminada devuelve `changed` y, si procede, `replacement` con las cantidades de lugares actuales que se reemplazarían. Guarda con `dryRun:false`. Para sustituir lugares existentes exige autorización del usuario y `replaceExisting:true`. El MCP recibe datos y no lee rutas arbitrarias.
- **Exportación.** `export_map` escribe todos los lugares sin geometría ni progreso. El mínimo de una nueva exportación es el mayor entre 2.1.0 y el requisito de origen. `get_map.minAppVersion` describe ese mínimo de salida. Si la versión instalada es inferior, `export_map` devuelve `compatibilityWarning` y la importación debe rechazar el archivo hasta actualizar la aplicación. `export_litematic` admite `zone` y conserva la posición del recorte.
- **Persistencia.** [Las ediciones del mapa](../server/core/maps.ts) mantienen bloques, entradas de colocación, capas, entidades y revisión de la guía. `undo_edit` revierte la última edición del proyecto, sea de mapa, bloques o entidades. El [progreso por zona](../src/guide/levels.ts) es local y depende del ID, los límites y el contenido de esa selección.

## Fidelidad a Minecraft Java

Comprueba el comportamiento en la misma versión que usa el proyecto. Blocksmith lee estados de bloque, modelos y texturas del cliente instalado. Completa las propiedades y los datos físicos con el registro correspondiente cuando está disponible. Mantén la carga de esos recursos en la instalación local y documenta las aproximaciones cuando falten datos de la versión. [Recursos](../server/game/resources.ts) · [Catálogo](../server/game/catalog.ts) · [Registro](../server/game/registry.ts)

Cuando haya una diferencia con Java, identifica si nace en el estado guardado, el modelo, la colisión o la iluminación. Por ejemplo, una escalera mal orientada puede tener un `facing` incorrecto o una rotación mal aplicada al modelo. Corrige la capa que origina la diferencia y comprueba el resultado con la misma disposición de bloques en Java y en Blocksmith. Los fluidos y las conexiones de redstone se representan como estados del plano. [Modelos](../server/game/model.ts) · [Escena](../src/scene/world.ts)

## Verificación de cambios

Ejecuta `npm run check` y `npm run lint` cuando cambies código. Comprueba también el comportamiento en la entrada que utiliza el usuario, según el alcance del cambio.

- **Edición y persistencia.** Comprueba el lote desde el MCP y el caso de error pertinente, como una revisión obsoleta. Usa `MB_DATA_DIR=:memory:` para pruebas de un solo proceso o una biblioteca de prueba compartida para observar cómo se actualiza el visor tras una edición externa.
- **Bloques y visualización.** Reproduce el estado que cambió en un plano pequeño. Incluye los vecinos cuando afecten al estado. Revisa la variante en el visor y, según el cambio, también su colisión al caminar, su iluminación o su representación por capas.
- **Capas.** Prueba un sótano conectado por escaleras, un corte en una altura vacía y bloques en ambos extremos del rango. Compara `occupiedY` con la guía. Verifica que una repetición fuera de rango deje intactos el proyecto y el último borrador válido.
- **Intercambio.** Exporta e importa un plano de mundo y uno local. Compara sus alturas, versión de datos, dimensiones, posiciones de entidades y estados efectivos.
- **Zonas.** En la [cabaña](../server/design/cottage.ts), comprueba la ruta desde `entrada` a `cofres` y `hogar`. Compara las capas de cada zona con `occupiedY` y la geometría de su exportación. Prueba una puerta que sobresalga de una zona y una importación incompatible. Ambas deben conservar intacto el proyecto.
