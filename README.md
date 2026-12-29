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
  <strong>Blocksmith v2.2.0 para Windows x64</strong><br>
  <a href="https://github.com/jtorressmx/blocksmith/releases/download/v2.2.0/Blocksmith-Setup-2.2.0-x64.exe">Descargar instalador</a> · <a href="https://github.com/jtorressmx/blocksmith/releases/latest">Ver la última versión en GitHub</a>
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

## Construir por alturas

Abre **Ajustes → Crear con IA**, conecta tu aplicación y reiníciala. La conexión incluye la guía de arquitectura. Puedes pedirle algo como «Crea una casa junto al mar con una bodega seis bloques más abajo y una escalera desde la cocina».

En los proyectos nuevos, Blocksmith propone **Y 64** para los bloques del terreno. Si la planta baja tiene el suelo en Y 64, los pies quedan en Y 65 y el suelo de esa bodega en Y 58. Puedes construir directamente por debajo del terreno. El suelo virtual evita caídas fuera de la construcción y queda fuera de la lista de materiales y de la exportación. Construye pisos y escaleras reales para recorrer el plano en Minecraft.

En la vista 3D, abre **Capa superior** y escribe la altura que quieres dejar visible. Para ver la bodega desde arriba, corta justo debajo del techo. Al abrir la guía desde el corte, empezarás en la última capa ocupada visible. La guía omite las capas vacías.

Los proyectos anteriores con bloques y los planos importados sin la referencia de Blocksmith conservan sus coordenadas. Al exportar un proyecto nuevo a Litematica, el punto de colocación corresponde a Y 64 del plano. Los sótanos quedan debajo de ese punto.

## Organizar una construcción por zonas

Puedes pedirle a la IA «Divide el castillo en murallas, patio y torre. Marca la entrada y el acceso a la torre. Construye solo el patio y deja espacio para conectar las otras zonas». Después puedes referirte a cada lugar por su nombre.

En **Zonas y puntos**, selecciona una zona para aislarla o un punto para visitar esa posición. La guía registra por separado las capas completadas de cada zona. La plantilla **Cabaña del bosque** incluye tres etapas y puntos junto al porche, los cofres y la chimenea.

Para compartir la distribución, exporta el mapa `.bsmap`. Incluye los nombres, las coordenadas y las notas de todos los lugares. Revisa las anotaciones si quieres mantener alguna ubicación en secreto. Para compartir los bloques de una zona o de todo el proyecto, exporta un `.litematic`.

Los mapas nuevos requieren **Blocksmith 2.1.0** como mínimo para importarlos. Puedes crear un proyecto vacío a partir de un mapa compatible o reemplazar los lugares de un proyecto existente. Los bloques y las entidades se conservan. El archivo de mapa no incluye el progreso de la guía.

## Licencia

Puedes usar, estudiar, modificar y compartir gratuitamente el código propio de Blocksmith solo con fines no comerciales. Esta condición también se aplica a los forks y sus derivados. El titular se reserva la monetización del proyecto, incluidas las donaciones y los patrocinios. Consulta la [licencia de uso no comercial de Blocksmith](LICENSE).

Las copias distribuidas previamente bajo la GNU GPL v3 conservan los permisos de esa licencia. Las dependencias y los recursos de terceros conservan sus propias licencias y avisos.

Las versiones oficiales se publican en el repositorio de Blocksmith. Las compilaciones de terceros no deben presentarse como versiones oficiales.

## Contribuciones

Por el momento, Blocksmith no acepta contribuciones externas.
