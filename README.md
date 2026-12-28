<p align="center">
  <img src="public/block.svg" width="80" height="88" alt="Icono de Blocksmith">
</p>

<h1 align="center">Blocksmith</h1>

<p align="center">
  <strong>Diseña construcciones para Minecraft Java con tu agente de IA.</strong><br>
  Recorre el modelo en 3D y sigue el plano por capas o expórtalo a Litematica.
</p>

<p align="center">
  <a href="https://github.com/jtorressmx/blocksmith/releases"><img src="https://img.shields.io/github/downloads/jtorressmx/blocksmith/total?label=Descargas&amp;color=398338" alt="Descargas de Blocksmith"></a>
  <a href="https://github.com/jtorressmx"><img src="https://img.shields.io/badge/GitHub-jtorressmx-24292f?logo=github&amp;logoColor=white" alt="jtorressmx en GitHub"></a>
</p>

<p align="center">
  <strong>Windows x64</strong> · <a href="https://github.com/jtorressmx/blocksmith/releases/download/v1.0.0/Blocksmith-Setup-1.0.0-x64.exe">Descargar instalador</a> · <a href="https://github.com/jtorressmx/blocksmith/releases/tag/v1.0.0">v1.0.0</a>
</p>

## Interfaz

| Sección                   | Qué puedes hacer                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| **Proyectos y Favoritos** | Crea una construcción, importa un archivo `.litematic` o guarda tus proyectos favoritos. |
| **Materiales**            | Busca los bloques del proyecto por nombre o ID y consulta cuántos necesitas.             |
| **Ajustes**               | Personaliza los controles, el idioma de los bloques y los conectores MCP de tus agentes. |
| **Vista 3D**              | Gira el modelo, camina por su interior o atraviesa paredes en vuelo libre.               |
| **Guía por capas**        | Sigue el plano nivel a nivel y marca cada capa al completarla.                           |

Para cargar los bloques y las texturas originales, inicia al menos una vez la versión de Minecraft Java que quieras usar desde el Launcher.

## Desarrollo

Con Node.js 24.12 o posterior, ejecuta `npm ci` y `npm run dev` desde la raíz. Usa `npm run dev:desktop` para abrir la versión de Electron en desarrollo y `npm run mcp` para iniciar el servidor MCP por stdio.

Consulta la arquitectura, los contratos del plano y las comprobaciones para contribuir en la [guía de desarrollo](docs/desarrollo.md).
