# Desarrollo de Blocksmith

Blocksmith es una aplicación local para preparar construcciones de Minecraft Java y Bedrock y revisar modelos 3D. La aplicación muestra bibliotecas y vistas previas. El servidor MCP permite que un asistente inspeccione, edite y revise el contenido mediante herramientas. Ambos comparten la biblioteca local.

- [Planos y mundos](planos-y-mundos.md) cubre edición, historial, mapas, vista en vivo y formatos de Minecraft.
- [Taller y galería 3D](taller-3d.md) cubre familias de modelos, publicación, medios y exportación.
- [Versiones de mods y complementos](versiones-de-mods.md) detalla la compatibilidad de Fabric y Bedrock, las fuentes de cada catálogo y el alta de versiones.

## Arranque local

Usa Node.js 24.12 o posterior y npm desde la raíz. Instala las dependencias con `npm ci` cuando falten o cambie el lockfile. Los comandos disponibles están en [package.json](../package.json).

| Comando                                 | Uso                                                                                                                                |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                           | Abrir la versión web de desarrollo en `http://127.0.0.1:4317`.                                                                     |
| `npm run dev:desktop`                   | Abrir Electron con Vite para probar funciones nativas, como elegir carpetas o conectar clientes MCP.                               |
| `npm run mcp`                           | Lanzar el servidor fuente por entrada y salida estándar. El cliente MCP también puede ejecutar `node server/mcp.ts` desde la raíz. |
| `npm run build:mcp`                     | Generar el servidor MCP independiente en `.desktop/mcp/agent/mcp.mjs`.                                                             |
| `npm run build` y `npm start`           | Compilar la interfaz en `dist/` y servirla localmente.                                                                             |
| `npm run desktop` o `npm run installer` | Preparar en Windows x64 la aplicación desempaquetada o el instalador en `release/`.                                                |

Para probar sin tocar la biblioteca habitual, inicia los procesos con `MB_DATA_DIR` apuntando a un directorio de prueba. Usa el mismo directorio para la app y el MCP si deben compartir cambios. `MB_DATA_DIR=:memory:` sirve para un solo proceso. En Windows el perfil habitual está en `%LOCALAPPDATA%/Blocksmith/Data`. En otros sistemas, el servidor fuente usa `.data/`. [Selección del perfil](../server/storage.ts)

## Dónde empezar un cambio

| Si cambia…                                        | Empieza en…                                                                                                                                                                                                       |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Una pantalla, un control o una petición de la app | [src/App.tsx](../src/App.tsx) y [src/api/client.ts](../src/api/client.ts). El punto de entrada de React es [src/main.tsx](../src/main.tsx).                                                                       |
| La escena, la navegación o la guía por capas      | [src/viewer/Viewer.tsx](../src/viewer/Viewer.tsx), [src/scene/](../src/scene) y [src/guide/](../src/guide).                                                                                                       |
| Una ruta HTTP o un comando de la app              | [server/web/api.ts](../server/web/api.ts) y [server/web/commands.ts](../server/web/commands.ts). El navegador y Electron comparten el [manejador local](../server/web/handler.ts).                                |
| Una herramienta MCP                               | [server/mcp.ts](../server/mcp.ts) registra los módulos de herramientas. Revisa el esquema, la descripción y el [prompt](../server/mcp/prompt.ts) si cambia lo que debe enviar o esperar un cliente.               |
| Una operación o sus datos guardados               | [server/core/](../server/core) valida las operaciones y escribe en [SQLite](../server/core/projects/database.ts). Usa estas operaciones desde HTTP y MCP y comparte tipos de intercambio en [shared/](../shared). |
| Un bloque, un terreno o una plantilla             | Consulta [server/game/](../server/game) para recursos y reglas de bloques, [server/world/](../server/world) para partidas y terrenos, y [server/design/](../server/design) para plantillas.                       |
| Electron, empaquetado o conexión con clientes     | [desktop/main.ts](../desktop/main.ts), [desktop/package.ts](../desktop/package.ts) y [desktop/agents/mcp-install.ts](../desktop/agents/mcp-install.ts).                                                           |

El cliente web usa el servidor local de [server/start.ts](../server/start.ts). La app de escritorio usa `app://blocksmith` y atiende las acciones nativas en Electron. El MCP tiene su propio proceso y comparte datos con la app mediante el perfil local. Conserva las comprobaciones de origen, los límites de carga y los mensajes públicos de error en los puntos de entrada.

## Cambios en MCP y verificación

- Pon `node` como ejecutable y la ruta absoluta a `server/mcp.ts` o al paquete `.desktop/mcp/agent/mcp.mjs` como argumento. Para el perfil instalado usa el lanzador que registra Blocksmith. La conexión por `stdio` usa la salida estándar como canal JSON-RPC. El SDK TypeScript v2 sirve MCP 2026-07-28 y conserva el inicio con `initialize` para clientes de la familia 2025. [Transporte y negociación de versiones del SDK](https://ts.sdk.modelcontextprotocol.io/v2/protocol-versions)
- La versión de la aplicación vive en [package.json](../package.json). La versión del MCP y el contrato de almacenamiento están en [mcp.json](../mcp.json). Compara la versión completa que anuncia el proceso en `server/discover` o `initialize` y su inventario en `tools/list` con la compilación prevista. El sufijo identifica la compilación y el contrato. [Detección de compatibilidad](../desktop/agents/mcp-compatibility.ts)
- Al arrancar, Blocksmith revisa las conexiones locales que gestiona. En desarrollo, el observador recompila al detectar cambios y el arranque automático publica el paquete verificado en el lanzador fijo del checkout. El perfil se migra una vez. Después, cada conexión nueva carga el paquete reciente desde la misma ruta. Las conexiones abiertas conservan su compilación y borradores hasta que el cliente cierre ese canal. [Actualización de perfiles](../desktop/agents/index.ts)
- `npm run dev:desktop` genera la entrada de desarrollo. `npm run build:mcp` genera el archivo independiente en `.desktop/mcp/agent/mcp.mjs`.
- El indicador de escritorio representa trabajo reciente. `set_session_task` muestra un resumen breve por proyecto o modelo. Enumerar herramientas o leer la guía deja la conexión en espera. El indicador se retira al publicar un modelo, guardar un borrador o terminar la actividad con `title:null`. También caduca tras un minuto de inactividad. El cliente puede reutilizar la conexión `stdio` y sus borradores mientras mantenga abierto el canal. Al cerrar el canal se retiran sus recursos en vivo. [Transporte stdio](https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio)
- El texto técnico de las respuestas válidas lleva audiencia `assistant`. El cliente decide cómo mostrar esa anotación. Las imágenes, el audio y los mensajes de error mantienen sus canales. [Contenido de herramientas MCP](https://modelcontextprotocol.io/specification/2026-07-28/server/tools#tool-result)
- Mantén breves las instrucciones de conexión. Publica los detalles como recursos `blocksmith://guides/{topic}` y mediante `get_design_guide` para clientes que exponen herramientas. `build` es el tema predeterminado y usa la skill minecraft-architect. `review` detalla las comprobaciones, `worlds` cubre terreno y archivos y `workshop` cubre modelos y medios. Comprueba que `create_project.next` incluya la guía cuando corresponda y que `design_build` combine el tema `build` con el encargo. El empaquetado incluye las guías y sus cambios actualizan la huella. [Skill minecraft-architect](../.agents/skills/minecraft-architect/SKILL.md) · [Empaquetado](../desktop/bundle.ts)
- Conserva nombres y validación de herramientas en ambas revisiones. Los esquemas repetidos de `preview_model` y `edit_effect` usan referencias locales en 2026-07-28. Los clientes anteriores reciben las definiciones incluidas en cada campo. Valida un argumento válido y uno inválido en ambos casos. Usa errores de herramienta accionables y deja las imágenes y el audio en bloques nativos. [Herramientas MCP](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- Ejecuta `npm run check` y `npm run lint` para cambios de código. Usa Prettier sobre los archivos modificados. Comprueba además el flujo por su entrada real y un caso de error que pueda afectar datos o estado del usuario.
- Verifica con `npm run build` cuando cambie la interfaz compilada y con `npm run build:mcp` cuando cambie el paquete MCP. Abre la vista de escritorio si el cambio depende del protocolo nativo, un diálogo del sistema o la integración con un cliente.

## Uso eficiente por flujo

| Tarea                       | Consultas y operaciones                                                                                                                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Examinar un plano existente | Usa su UUID en `inspect_project`. Si falta, búscalo con `list_projects.query` y una página pequeña mediante `limit`. Lee lugares con `get_map` y celdas con `read_region.positions`. Sigue `nextOffset` únicamente para obtener más resultados.                                                  |
| Construir o rediseñar       | Carga la skill o el tema `build` una vez. Usa `guide:false` si la guía ya está en contexto. Conserva una conexión para encadenar el `previewId`, revisa las zonas afectadas y guarda con la revisión esperada. Si el guardado se interrumpe, inspecciona la revisión antes de volver a escribir. |
| Trabajar con terreno        | Carga `worlds` y consulta las fuentes disponibles para la versión exacta. Usa `inspect_world_area` para elegir el recorte e `inspect_terrain` para las columnas que cambian el diseño.                                                                                                           |
| Editar una familia 3D       | Carga `workshop`. Inspecciona la familia, conserva el último borrador y usa los editores parciales de animación, sonido o efectos para cambios aislados. Revisa el medio afectado antes de publicar.                                                                                             |

En una sesión dedicada a inspección, puedes limitar las herramientas visibles desde el cliente. En Codex, `enabled_tools` admite, por ejemplo, `list_projects`, `inspect_project`, `get_map`, `read_region` y `render_project`. Deja disponible el catálogo completo cuando la sesión abarque construcción y taller. [Configuración MCP de Codex](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
