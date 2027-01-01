import { useState } from 'react';

import bedrockLibrary from './assets/libreria-bedrock.jpg';
import javaLibrary from './assets/libreria-java.jpg';
import { Screenshot } from './Screenshot.tsx';

const java = {
   name: 'la librería de Java',
   image: javaLibrary,
   width: 728,
   height: 517,
   alt: 'Ajustes de Minecraft Java con la carpeta del juego, el idioma y las versiones instaladas.',
   caption:
      'La ruta de la imagen es un ejemplo. Cada fila indica cuántos tipos de bloque reconoce Blocksmith en esa versión.',
};

const bedrock = {
   name: 'la librería de Bedrock',
   image: bedrockLibrary,
   width: 728,
   height: 574,
   alt: 'Librería de Bedrock con tres versiones incluidas y el servidor opcional para generar terreno por semilla.',
   caption:
      'Aunque el servidor diga «Sin instalar», los bloques de las versiones incluidas ya están disponibles.',
};

/** Explain the local source of each edition's blocks and how to verify it. No inputs.
 * @returns Edition-specific setup steps with a matching settings screenshot.
 */
export function BlockGuide() {
   const [edition, select] = useState('Java');
   return (
      <>
         <p>
            Imagina que quieres rodear el molino con una valla de roble. ¿Cómo sabe tu asistente qué
            vallas puedes usar y cómo las dibuja Blocksmith en el visor? Ambos consultan la{' '}
            <b>librería</b>, un catálogo de los bloques disponibles en tu versión de Minecraft.
            Elige tu edición para ver de dónde sale ese catálogo y cómo configurarlo.
         </p>
         <fieldset className="edition-picker">
            <legend>¿Qué edición de Minecraft usas?</legend>
            {['Java', 'Bedrock'].map((name) => (
               <label key={name}>
                  <input
                     type="radio"
                     name="edition"
                     checked={edition === name}
                     onChange={() => select(name)}
                  />
                  Minecraft {name}
               </label>
            ))}
         </fieldset>
         {edition === 'Java' ? (
            <>
               <p>
                  Blocksmith lee los bloques, modelos y texturas de tu instalación de{' '}
                  <b>Minecraft Java</b>. Si ya tienes el juego en la carpeta habitual, suele
                  encontrarlo automáticamente.
               </p>
               <ol className="setup-steps">
                  <li>
                     Abre <b>Minecraft Launcher</b>, inicia la versión que quieres usar y espera a
                     que aparezca el menú principal. Ya puedes cerrar el juego.
                  </li>
                  <li>
                     En Blocksmith, abre <b>Ajustes → Librería → Minecraft Java</b>. Pulsa{' '}
                     <b>Actualizar</b> y busca tu versión en <b>Versiones instaladas</b>.
                  </li>
                  <li>
                     Si falta, revisa <b>Carpeta de Minecraft</b>. Elige la carpeta que contiene{' '}
                     <code>versions</code>. En Windows suele ser <code>%APPDATA%\.minecraft</code>.
                     Si cambiaste la ubicación, pulsa <b>Guardar ruta</b>.
                  </li>
               </ol>
               <Screenshot topic={java} />
            </>
         ) : (
            <>
               <p>
                  Blocksmith ya incluye los catálogos de <b>Minecraft Bedrock</b>. Puedes trabajar
                  con sus bloques sin instalar Java ni buscar los archivos del juego.
               </p>
               <ol className="setup-steps">
                  <li>
                     Abre <b>Ajustes → Librería → Minecraft Bedrock</b>.
                  </li>
                  <li>
                     Busca tu versión en <b>Versiones incluidas</b>. A la derecha aparece la
                     cantidad de tipos de bloque que reconoce la aplicación.
                  </li>
                  <li>
                     Si solo vas a diseñar un plano, ya puedes empezar. El servidor opcional solo
                     hace falta para <a href="#mundos">generar terreno a partir de una semilla</a>.
                  </li>
               </ol>
               <Screenshot topic={bedrock} />
            </>
         )}
         <p>
            En <b>Proyectos → Nuevo proyecto</b>, elige la misma versión que usas en tu partida.
            Para comprobar la configuración, abre una construcción de esa versión y apunta a un
            bloque. El visor te mostrará su nombre y sus coordenadas. Si hay varios idiomas
            disponibles, elige el que prefieras en <b>Ajustes → Librería → Idioma de los bloques</b>
            .
         </p>
         <p>
            La librería te dice qué piezas existen. Cuando tengas tu plano, consulta la{' '}
            <a href="#materiales">lista de materiales</a> para saber cuántas necesitas reunir en tu
            partida.
         </p>
         <p>
            ¿Qué pasa cuando colocas dos vallas juntas? En el apartado técnico puedes{' '}
            <a href="#proceso-bloques">probar cómo se conectan</a>.
         </p>
      </>
   );
}

/** Illustrate the two neighboring fence states used in the technical walkthrough. No inputs.
 * @returns A toggleable front elevation with the corresponding Java connection properties.
 */
function FenceExample() {
   const [joined, setJoined] = useState(false);
   return (
      <figure className="fence-example">
         <svg
            viewBox="0 0 360 132"
            role="img"
            aria-label={
               joined
                  ? 'Dos postes unidos por dos travesaños'
                  : 'Un poste sin conexiones y un espacio libre a su derecha'
            }
         >
            {[0, 1].map((index) => (
               <g key={index} transform={'translate(' + (60 + index * 120) + ' 6)'}>
                  <rect
                     width="120"
                     height="120"
                     fill="none"
                     stroke="var(--border)"
                     strokeDasharray="4 4"
                  />
                  {(!index || joined) && (
                     <>
                        <rect x="45" width="30" height="120" fill="#b8824c" />
                        <path fill="#daaa6c" d="M45 0h7v120h-7zM61 14h4v31h-4zM57 74h4v36h-4z" />
                        <path fill="#825133" d="M69 0h6v120h-6zM55 37h4v21h-4z" />
                     </>
                  )}
               </g>
            ))}
            {joined &&
               [14, 59].map((y) => (
                  <g key={y}>
                     <rect x="135" y={y} width="90" height="22" fill="#ba8650" />
                     <rect x="135" y={y} width="90" height="5" fill="#e2b87c" />
                     <rect x="135" y={y + 18} width="90" height="4" fill="#825133" />
                  </g>
               ))}
         </svg>
         <figcaption aria-live="polite">
            <code>east={String(joined)}</code>
            <code>{joined ? 'west=true' : 'Aire'}</code>
         </figcaption>
         <button className="button compact" onClick={() => setJoined(!joined)}>
            {joined ? 'Quitar la segunda valla' : 'Añadir otra valla'}
         </button>
      </figure>
   );
}

/** Connect the block catalog, stored palette and effective placement to the exported result. No inputs.
 * @returns A technical example with expandable explanations for each processing stage.
 */
export function BlockProcess() {
   return (
      <>
         <p>
            Imagina una valla de roble junto al molino. Sola se ve como un poste. Si colocas otra al
            este, aparecen dos travesaños. El <b>tipo de bloque</b> sigue siendo el mismo. Lo que
            cambia es su <b>estado</b>, el conjunto de propiedades que describe cómo está colocado.
         </p>
         <FenceExample />
         <p>
            En este esquema de Java, <code>east</code> indica si el primer poste se conecta hacia la
            derecha y <code>west</code> si el segundo se conecta hacia la izquierda. Así llega
            Blocksmith a ese resultado.
         </p>
         <div className="block-process">
            <details>
               <summary>1. Identificar la edición y la versión</summary>
               <p>
                  En Java, Blocksmith busca los archivos <code>.jar</code> dentro de{' '}
                  <code>versions</code> y lee <code>version.json</code> para identificar la versión
                  real del juego. En Bedrock consulta el catálogo incluido que corresponde a la
                  versión elegida.
               </p>
            </details>
            <details>
               <summary>2. Construir el catálogo de bloques</summary>
               <p>
                  En Java, los archivos de <code>assets/minecraft/blockstates</code> permiten
                  identificar los bloques disponibles. En Bedrock, las tablas de la edición indican
                  qué combinaciones de propiedades admite cada bloque. El nombre que ves puede
                  cambiar con el idioma, pero el identificador de la valla sigue siendo{' '}
                  <code>minecraft:oak_fence</code>.
               </p>
            </details>
            <details>
               <summary>3. Validar la colocación y calcular las conexiones</summary>
               <p>
                  Cuando el asistente propone colocar un bloque, Blocksmith comprueba el material,
                  sus propiedades y las coordenadas. Luego revisa las casillas vecinas. Si las dos
                  vallas se pueden unir, activa la conexión este de la primera y la oeste de la
                  segunda. Respeta las propiedades que se fijaron expresamente o se importaron con
                  el plano.
               </p>
            </details>
            <details>
               <summary>4. Dibujar el modelo en el visor</summary>
               <p>
                  El estado determina qué partes se ven. En Java, el visor combina la geometría del
                  poste y los travesaños con las texturas locales. En Bedrock puede aprovechar
                  recursos de Java si están disponibles o aproximar algunos materiales. El catálogo
                  de Bedrock sigue determinando qué estados son válidos.
               </p>
            </details>
            <details>
               <summary>5. Guardar, contar y exportar</summary>
               <p>
                  El plano guarda los estados en una paleta. Cada posición apunta a una entrada de
                  esa paleta. Las dos vallas tienen conexiones distintas, pero para construirlas
                  necesitas dos vallas de roble. La guía usa el plano guardado y la exportación
                  escribe los estados correspondientes en <code>.litematic</code> para Java o{' '}
                  <code>.mcstructure</code> para Bedrock.
               </p>
            </details>
         </div>
         <p>
            <a href="#bloques">Volver a la configuración de los bloques</a>
         </p>
      </>
   );
}
