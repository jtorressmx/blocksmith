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

## Fidelidad a Minecraft Java

Comprueba el comportamiento en la misma versión que usa el proyecto. Blocksmith lee estados de bloque, modelos y texturas del cliente instalado. Completa las propiedades y los datos físicos con el registro correspondiente cuando está disponible. Mantén la carga de esos recursos en la instalación local y documenta las aproximaciones cuando falten datos de la versión. [Recursos](../server/game/resources.ts) · [Catálogo](../server/game/catalog.ts) · [Registro](../server/game/registry.ts)

Cuando haya una diferencia con Java, identifica si nace en el estado guardado, el modelo, la colisión o la iluminación. Por ejemplo, una escalera mal orientada puede tener un `facing` incorrecto o una rotación mal aplicada al modelo. Corrige la capa que origina la diferencia y comprueba el resultado con la misma disposición de bloques en Java y en Blocksmith. Los fluidos y las conexiones de redstone se representan como estados del plano. [Modelos](../server/game/model.ts) · [Escena](../src/scene/world.ts)

## Verificación de cambios

Ejecuta `npm run check` y `npm run lint` cuando cambies código. Comprueba también el comportamiento en la entrada que utiliza el usuario, según el alcance del cambio.

- **Edición y persistencia.** Comprueba el lote desde el MCP y el caso de error pertinente, como una revisión obsoleta. Usa `MB_DATA_DIR=:memory:` para pruebas de un solo proceso o una biblioteca de prueba compartida para observar cómo se actualiza el visor tras una edición externa.
- **Bloques y visualización.** Reproduce el estado que cambió en un plano pequeño. Incluye los vecinos cuando afecten al estado. Revisa la variante en el visor y, según el cambio, también su colisión al caminar, su iluminación o su representación por capas.
- **Capas.** Prueba un sótano conectado por escaleras, un corte en una altura vacía y bloques en ambos extremos del rango. Compara `occupiedY` con la guía. Verifica que una repetición fuera de rango deje intactos el proyecto y el último borrador válido.
- **Intercambio.** Exporta e importa un plano de mundo y uno local. Compara sus alturas, versión de datos, dimensiones, posiciones de entidades y estados efectivos.
