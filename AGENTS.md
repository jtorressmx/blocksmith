# Instrucciones para desarrollar Blocksmith

Empieza por la [guía de desarrollo](docs/desarrollo.md) para elegir la entrada del cambio y arrancar el entorno. Consulta [planos y mundos](docs/planos-y-mundos.md) o [taller y galería 3D](docs/taller-3d.md) según el flujo afectado.

## Dónde hacer los cambios

- Mantén las operaciones y la persistencia en `server/core/`. Haz que HTTP y MCP reutilicen el núcleo. Coloca la compatibilidad con bloques en `server/game/` y el acceso a partidas, la generación y el empaquetado de mundos en `server/world/`.
- Si cambia el contrato de una herramienta MCP, actualiza su esquema, descripción y el prompt que la explica. La [skill minecraft-architect](.agents/skills/minecraft-architect/SKILL.md) guía las construcciones dentro del producto. Comprueba la versión y las herramientas del proceso MCP que ejecuta el cliente.
- En el visor, carga la instantánea activa y reutiliza la paleta y los recursos de escena. Libera los recursos gráficos y de audio al desmontar la vista.

## Contratos que debes preservar

- **Planos.** Valida coordenadas, paleta y revisión. Conserva la atomicidad de los lotes y ejecuta `dryRun` sin escritura persistente. Recalcula las propiedades derivadas al cambiar los vecinos y respeta las propiedades explícitas e importadas. El visor, la guía, la inspección y la exportación usan los estados efectivos.
- **Minecraft.** Verifica con la edición y la versión exactas del proyecto. Usa los recursos locales de Java y el catálogo nativo correspondiente en Bedrock. Distingue un defecto de estado, geometría, colisión o luz. Conserva la lectura de formatos anteriores y la comprobación de versión de datos en Litematica. Indica las aproximaciones aplicadas.
- **Taller.** Mantén separados los borradores de sesión y las familias publicadas. Conserva los ID de piezas, eventos, marcadores y recursos. Valida la familia completa y publica sus recursos en la misma transacción, con la revisión esperada.

## Comprobación y entrega

- Ejecuta `npm run check` y `npm run lint` para cambios de código. Prueba por la entrada afectada con el caso más pequeño que reproduzca el cambio. Usa `MB_DATA_DIR` para aislar los datos de prueba. Comparte ese directorio entre la app y el MCP si verificas su integración.
- Indica la edición y la versión de Minecraft contrastadas cuando aplique, las comprobaciones realizadas y las pendientes. Mantén privados los secretos y los datos de entorno.
- Agrupa los cambios autorizados en commits revisables. Usa Conventional Commits en inglés, con un título de una línea. Conserva las versiones en commits ordinarios. Pide autorización explícita para publicar cambios, ramas o tags en un remoto.
