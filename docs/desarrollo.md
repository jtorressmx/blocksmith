# Desarrollo de Blocksmith

Blocksmith es una aplicación local para preparar construcciones de Minecraft Java y Bedrock y revisar modelos 3D. La aplicación muestra bibliotecas y vistas previas. El servidor MCP permite que un asistente inspeccione, edite y revise el contenido mediante herramientas. Ambos comparten la biblioteca local.

- [Planos y mundos](planos-y-mundos.md) cubre edición, historial, mapas, vista en vivo y formatos de Minecraft.
- [Taller y galería 3D](taller-3d.md) cubre familias de modelos, publicación, medios y exportación.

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

- La versión de la aplicación vive en [package.json](../package.json). La del MCP y su contrato de almacenamiento viven en [mcp.json](../mcp.json). Para diagnosticar una conexión revisa el servidor que el cliente tiene configurado, la versión que anuncia al conectarse y las herramientas que enumera. Reconecta el cliente después de recompilar si aún usa una versión anterior. [Detección de compatibilidad](../desktop/agents/mcp-compatibility.ts)
- La [skill minecraft-architect](../.agents/skills/minecraft-architect/SKILL.md) contiene el flujo para construir dentro de Blocksmith. Si se modifica, comprueba su entrega por `get_design_guide`, `create_project.next` cuando se solicita la guía y el prompt `design_build`. El [empaquetado](../desktop/bundle.ts) la incluye en el MCP.
- Ejecuta `npm run check` y `npm run lint` para cambios de código. Usa Prettier sobre los archivos modificados. Comprueba además el flujo por su entrada real y un caso de error que pueda afectar datos o estado del usuario.
- Verifica con `npm run build` cuando cambie la interfaz compilada y con `npm run build:mcp` cuando cambie el paquete MCP. Abre la vista de escritorio si el cambio depende del protocolo nativo, un diálogo del sistema o la integración con un cliente.
