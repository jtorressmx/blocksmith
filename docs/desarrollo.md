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

## Fidelidad a Minecraft Java

Comprueba el comportamiento en la misma versión que usa el proyecto. Blocksmith lee estados de bloque, modelos y texturas del cliente instalado. Completa las propiedades y los datos físicos con el registro correspondiente cuando está disponible. Mantén la carga de esos recursos en la instalación local y documenta las aproximaciones cuando falten datos de la versión. [Recursos](../server/game/resources.ts) · [Catálogo](../server/game/catalog.ts) · [Registro](../server/game/registry.ts)

Cuando haya una diferencia con Java, identifica si nace en el estado guardado, el modelo, la colisión o la iluminación. Por ejemplo, una escalera mal orientada puede tener un `facing` incorrecto o una rotación mal aplicada al modelo. Corrige la capa que origina la diferencia y comprueba el resultado con la misma disposición de bloques en Java y en Blocksmith. Los fluidos y las conexiones de redstone se representan como estados del plano. [Modelos](../server/game/model.ts) · [Escena](../src/scene/world.ts)

## Verificación de cambios

Ejecuta `npm run check` y `npm run lint` cuando cambies código. Comprueba también el comportamiento en la entrada que utiliza el usuario, según el alcance del cambio.

- **Edición y persistencia.** Comprueba el lote desde el MCP y el caso de error pertinente, como una revisión obsoleta. Usa `MB_DATA_DIR=:memory:` para pruebas de un solo proceso o una biblioteca de prueba compartida para observar cómo se actualiza el visor tras una edición externa.
- **Bloques y visualización.** Reproduce el estado que cambió en un plano pequeño. Incluye los vecinos cuando afecten al estado. Revisa la variante en el visor y, según el cambio, también su colisión al caminar, su iluminación o su representación por capas.
- **Intercambio.** Exporta e importa un plano de prueba y compara su versión de datos, dimensiones, posiciones y paleta efectiva.
