# Planos y mundos

[Guía de desarrollo](desarrollo.md)

Un plano contiene bloques de construcción, lugares y entidades. Un proyecto puede incluir además una zona de terreno de Minecraft. El visor, la guía y los formatos de salida usan los estados de bloque resueltos para la versión elegida.

## Del borrador al plano guardado

1. Usa el identificador exacto de versión de `list_versions`. Los proyectos Java conservan sus identificadores históricos. Los de Bedrock usan el prefijo `bedrock:`. [Versiones](../shared/versions.ts) · [Instalaciones y catálogo](../server/game/resources/installations.ts)
2. El núcleo valida coordenadas, materiales y límites del lote. Conserva las propiedades de colocación y vuelve a calcular los estados efectivos al cambiar el entorno, por ejemplo las conexiones de una valla. Respeta los valores explícitos y los estados importados. [Edición](../server/core/editing/edit.ts) · [Resolución de estados](../server/core/editing/resolve.ts)
3. `edit_blocks` con `dryRun:true` permite revisar cambios sin escribir. En la misma sesión usa la revisión guardada y encadena el último `previewId`. `commit_preview` guarda el lote completo o devuelve un error. Una revisión obsoleta invalida el borrador. [Operaciones MCP](../server/mcp/edit-tools.ts)
4. La revisión detecta conflictos de escritura. La instantánea activa identifica el contenido que se carga en el visor, incluso al deshacer una edición o si la cantidad de bloques sigue igual. Conserva la lectura de instantáneas anteriores al cambiar el almacenamiento. [Historial](../server/core/projects/history.ts) · [Instantáneas](../server/core/projects/snapshot.ts) · [Visor](../src/viewer/Viewer.tsx)

## Coordenadas, mapas y guía

- X crece hacia el este, Y hacia arriba y Z hacia el sur. Una celda guarda sus coordenadas y el índice de paleta. Las celdas ausentes son aire para la geometría del plano. Las selecciones incluyen ambas esquinas y las posiciones de rutas y entidades indican los pies. [Cuadrícula](../server/core/grid.ts) · [Selección](../server/core/selection.ts)
- `layers` indica las alturas del proyecto. En Java 1.18 y posteriores y en Bedrock se usa Y −64 a 319. En Java anterior se usa Y 0 a 255. La referencia de terreno es Y 64. Si `layers` falta, conserva las coordenadas locales de ese plano. Valida también las repeticiones y las partes generadas. [Alturas](../shared/layers.ts) · [Lectura de proyectos](../server/core/projects/queries.ts)
- El mapa puede existir antes del primer bloque. `zone` limita las escrituras de un lote y `origin` traslada las coordenadas de colocación. Los desplazamientos de repetición siguen siendo relativos. Las lecturas, los cortes y las rutas usan las coordenadas del proyecto. [Herramientas del mapa](../server/mcp/map-tools.ts) · [Edición MCP](../server/mcp/edit-tools.ts)
- Conserva los ID y la procedencia de zonas y puntos. Los lugares añadidos por MCP están protegidos frente a cambios desde la app. El primer punto dentro de una zona es su llegada preferida. Si falta, se estima con la geometría disponible. Verifica el recorrido por separado. [Mapas](../server/core/editing/maps.ts) · [Llegadas](../shared/map.ts)
- Con un borrador activo, `edit_map` puede incorporar altas o movimientos de puntos con `dryRun:true` y el último `previewId`. Los demás cambios del mapa se hacen mediante un guardado independiente. `.bsmap` intercambia lugares. La guía conserva su progreso por proyecto o zona. [Esquema del mapa](../server/core/editing/map-schema.ts) · [Progreso de la guía](../src/guide/levels.ts)

## Vista en vivo

El MCP envía los lotes aceptados del borrador a la app por `/api/live`. El visor los muestra en vuelo libre con **Vista en vivo** activada. La órbita, el modo caminar, la guía y la exportación usan el plano guardado. Los borradores viven en la sesión MCP y se pueden perder al desconectarla. [Publicación](../server/live/session.ts) · [Suscripción](../src/viewer/useLive.ts)

`report_activity` y `activity` en `edit_blocks` envían descripciones públicas de la etapa. Se mantienen en memoria sin cambiar la revisión del plano. Si un borrador válido no aparece, revisa el proyecto, la revisión, el modo del visor y la versión del MCP conectado. Para reproducir el flujo usa dos procesos con el mismo `MB_DATA_DIR` de prueba.

## Fidelidad al juego y formatos

**Bloques.** En Java consulta los recursos de la versión exacta instalada. Para Bedrock, usa el catálogo de la versión elegida y sus estados nativos. La vista de Bedrock puede aprovechar modelos Java locales y materiales aproximados. Al investigar un defecto, contrasta por separado el estado, el modelo visible, la colisión y la iluminación. [Recursos Java](../server/game/resources/resources.ts) · [Catálogo Bedrock](../server/game/resources/bedrock.ts)

**Estructuras.** El núcleo importa y exporta `.litematic` para Java y `.mcstructure` para Bedrock. Java exige la misma `MinecraftDataVersion` al importar. En Litematica, un plano con `layers` guarda la altura relativa al nivel de referencia y conserva su origen mediante `BlocksmithOriginY`. Al exportar una zona, comprueba la posición del recorte y sus estados al volver a importarla. [Entrada y salida](../server/core/index.ts) · [Litematica](../server/core/schematics/schematic.ts) · [Estructuras Bedrock](../server/core/schematics/structure.ts)

**Terreno.** `server/world/` lee una selección de chunks de una partida o la genera a partir de una semilla en las versiones anunciadas por la app. El proyecto guarda su propia copia del terreno y aplica encima los bloques y excavaciones. La generación Java requiere la instalación indicada y Java 25. Para generar terreno Bedrock se usa Bedrock Dedicated Server. Las versiones admitidas y los tipos de origen disponibles se consultan en el código. [Preparación y generación](../server/world/generate.ts) · [Almacenamiento del terreno](../server/world/storage.ts)

**Mundos completos.** El servidor exporta la revisión guardada como `.zip` para Java o `.mcworld` para Bedrock, según la versión. El archivo empaqueta los datos del proyecto, con el terreno del proyecto, una base plana o el vacío según la opción elegida, sin modificar la partida de origen. La exportación comprueba la revisión antes y después de preparar el archivo. [Plan de exportación](../server/world/plan.ts) · [Exportador](../server/world/export.ts)

## Comprobaciones por cambio

| Área                  | Prueba corta                                                                                                                                                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Edición o historial   | Prueba un lote y después una revisión obsoleta o una coordenada inválida. Comprueba que se conserva la última instantánea válida.                                                                                             |
| Bloques o guía        | Reproduce la variante y sus vecinos con un plano mínimo en la misma edición y versión. Comprueba la representación afectada y registra las aproximaciones.                                                                    |
| Zonas o alturas       | Revisa una zona con llegada, un corte `throughY` y una parte generada que exceda el límite. Verifica el resultado en la guía o el visor.                                                                                      |
| Intercambio o terreno | Reimporta un archivo de prueba. Compara coordenadas, estados y posición de entidades cuando el formato las admita. Para mundos completos, abre el archivo en la edición compatible y comprueba la zona y la posición inicial. |
