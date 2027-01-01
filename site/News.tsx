import { ChevronDown } from 'lucide-react';

import { release, releaseNotes } from './release.ts';

const history = [
   [
      '2.20.0',
      'Un solo mod de Fabric para bloques, herramientas y criaturas, con vetas de minerales y pruebas en un servidor temporal.',
      'fabric',
   ],
   [
      '2.19.0',
      'Proyectos por versión de Minecraft, bocetos de inventario y modelos del taller dentro de las construcciones.',
      'proyectos',
   ],
   [
      '2.18.0',
      'Mods para Fabric y complementos de Bedrock con bloques, criaturas y acciones ligadas a sus animaciones.',
      'mods',
   ],
   [
      '2.17.0',
      'Intercambio de modelos en formato .bsmodel y seguimiento de la actividad del asistente en la galería.',
      'galeria',
   ],
   [
      '2.16.0',
      'Taller 3D con variantes, texturas por cara, secuencias de animación, sonido y efectos.',
      'taller',
   ],
   [
      '2.15.0',
      'Versiones independientes del servidor MCP y distinción entre asistentes configurados y sesiones activas.',
      'proyectos',
   ],
   [
      '2.14.0',
      'Selección de regiones en partidas guardadas y carga de terreno adicional en una construcción existente.',
      'mundos',
   ],
   [
      '2.13.0',
      'Controles de iluminación para diferenciar la luz del cielo y la que emiten los bloques.',
      'graficos',
   ],
   ['2.12.0', 'Exportación de mundos de Java y Bedrock con base plana o en el vacío.', 'mundos'],
   ['2.11.0', 'Corrientes, cascadas, natación, hojas que caen y humo en el visor.', 'graficos'],
   [
      '2.10.0',
      'Terreno de Bedrock a partir de semillas o de regiones de una partida local.',
      'mundos',
   ],
   [
      '2.9.0',
      'Proyectos de Bedrock, estructuras .mcstructure y tres construcciones de ejemplo para esta edición.',
      'mundos',
   ],
   [
      '2.8.0',
      'Vista superior, buscador de lugares y acceso al ID de la construcción desde la biblioteca y el visor.',
      'zonas',
   ],
   ['2.7.0', 'Guía con esquina de inicio, orientación y búsqueda de materiales por capa.', 'guia'],
   [
      '2.6.0',
      'Paletas de materiales, patrones giratorios y perfiles para tejados curvos.',
      'asistente',
   ],
   [
      '2.5.0',
      'Inspección en primera persona con control de la hora y el clima desde el asistente.',
      'visor',
   ],
   ['2.4.0', 'Mensajes sobre la etapa de construcción durante el vuelo libre.', 'directo'],
   ['2.3.0', 'Vista en vivo del borrador, incluso antes de colocar el primer bloque.', 'directo'],
   [
      '2.2.1',
      'Actualización de la información de descarga, sin cambios en las herramientas.',
      'biblioteca',
   ],
];

/** Present the published release and its MCP upgrade instructions. No inputs.
 * @returns Linked release highlights and a collapsible chronological index.
 */
export function News() {
   return (
      <section id="novedades">
         <span className="label">Novedades</span>
         <h2>
            Blocksmith {release.version} y MCP {release.mcp}
         </h2>
         <p>
            Ya puedes{' '}
            <a href={releaseNotes}>descargar Blocksmith {release.version} para Windows x64</a>. Esta
            versión incluye el servidor MCP {release.mcp} y permite trabajar con Minecraft Java y
            Bedrock.
         </p>
         <dl>
            <dt>Mapas de biomas y objetos de Fabric</dt>
            <dd>
               Elige el relieve y el tamaño de un <a href="#mundos">mapa de bioma</a> antes de
               exportarlo como mundo jugable. En el taller puedes probar cómo responde un objeto al
               interactuar con él o al pasar el tiempo. Pruébalo con el{' '}
               <a href="#horno">horno de patatas</a>.
            </dd>
            <dt>Marcos, sombras y cortes en el visor</dt>
            <dd>
               En Java puedes conservar los marcos al{' '}
               <a href="#planos">importar y exportar con Litematica</a>. Ajusta el suavizado de
               bordes y las <a href="#graficos">sombras solares</a> o corta el plano justo al{' '}
               <a href="#nivel">nivel del mar</a>, incluso entre capas ocupadas.
            </dd>
            <dt>Texturas y revisión de modelos con MCP</dt>
            <dd>
               Pide al asistente que <a href="#texturas">genere y combine texturas</a> y te muestre
               cómo quedan sobre un bloque. También puede comparar bocetos y revisar la silueta, las
               colisiones y las animaciones antes de <a href="#taller">publicar el modelo</a>.
            </dd>
         </dl>
         <p className="upgrade">
            <b>Si ya usas Blocksmith</b>, actualiza el MCP de cada asistente que comparta tu
            biblioteca. Esta versión usa el formato de almacenamiento {release.storage}.{' '}
            <a href="#proyectos">Cómo actualizar las conexiones</a>
         </p>
         <details>
            <summary>
               Historial de la v2.2.1 a la v{history[0][0]} <ChevronDown size={18} />
            </summary>
            <ol>
               {history.map(([version, change, topic]) => (
                  <li key={version}>
                     <a href={'#' + topic}>
                        <b>v{version}</b>
                        <span>{change}</span>
                     </a>
                  </li>
               ))}
            </ol>
         </details>
      </section>
   );
}
