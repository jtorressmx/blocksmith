import { ArrowLeft, ArrowUp, Check, Copy, Download, SquareTerminal } from 'lucide-react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import hero from '../examples/cempasuchil/bosque.jpg';
import world from '../examples/cempasuchil/bosque.mcworld?url&no-inline';
import wandCover from '../examples/cempasuchil/lanzapolen.bsmodel?cover';
import wand from '../examples/cempasuchil/lanzapolen.bsmodel?url&no-inline';
import butterflyCover from '../examples/cempasuchil/monarca.bsmodel?cover';
import butterfly from '../examples/cempasuchil/monarca.bsmodel?url&no-inline';
import grassCover from '../examples/cempasuchil/pasto-de-cempasuchil.bsmodel?cover';
import grass from '../examples/cempasuchil/pasto-de-cempasuchil.bsmodel?url&no-inline';
import paths from './assets/caminos.png';
import canopy from './assets/mapa-bosque.png';
import aerialPoster from './assets/mirador.jpg';
import aerial from './assets/mirador.mp4';
import trailPoster from './assets/senda.jpg';
import trail from './assets/senda.mp4';
import { Footer, Header } from './Layout.tsx';
import './styles.css';
import './forest.css';

const prompt =
   'Diseña la primera zona de La Ciudad del Sol. Crea un bosque de cempasúchil de 500 × 500 bloques para Minecraft Bedrock. ' +
   'Diseña un bloque de pasto con flores, mariposas monarca y una vara que lance polen. ' +
   'Traza caminos entre seis lagos dorados y planta un árbol gigante en el centro. ' +
   'Quiero llegar a pie desde la entrada hasta un mirador en la copa. Comprueba el recorrido y prepara el mundo para jugar.';

const resources = [
   {
      title: 'Pasto de cempasúchil',
      image: grassCover,
      file: grass,
      name: 'pasto-de-cempasuchil.bsmodel',
      text: 'El agente pintó pétalos sobre un cubo de 16 × 16 × 16. En los costados dejó la tierra a la vista. El paquete del mundo aplica esas texturas a los bloques de heno de los senderos.',
   },
   {
      title: 'Mariposa monarca',
      image: butterflyCover,
      file: butterfly,
      name: 'monarca.bsmodel',
      text: 'Separó las alas del cuerpo para animar el aleteo. Las franjas negras y las manchas claras mantienen la silueta visible incluso cuando la mariposa pasa frente a las flores naranjas.',
   },
   {
      title: 'Lanzapolen',
      image: wandCover,
      file: wand,
      name: 'lanzapolen.bsmodel',
      text: 'Dibujó la vara en diagonal para aprovechar los 16 × 16 píxeles del icono. Al usarla, el complemento dispara una esfera de polen que deja un destello al chocar.',
   },
];

const clips = [
   {
      title: 'La senda de las luciérnagas',
      src: trail,
      poster: trailPoster,
      description: 'La cámara avanza entre las luminarias hasta las raíces del árbol.',
   },
   {
      title: 'Sobre las copas',
      src: aerial,
      poster: aerialPoster,
      description: 'Un vuelo alrededor del árbol revela el mirador y los lagos entre las flores.',
   },
];

/** Present the single example request and a manual alternative to clipboard access. No inputs.
 * @returns A copyable prompt with accessible feedback.
 */
function Prompt() {
   const [status, setStatus] = useState<'ready' | 'copied' | 'manual'>('ready');
   /** Copy the entire request on explicit reader action. No inputs.
    * @returns A promise resolving after the button or fallback updates.
    */
   async function copy() {
      try {
         await navigator.clipboard.writeText(prompt);
         setStatus('copied');
      } catch {
         setStatus('manual');
      }
   }
   return (
      <section id="prompt">
         <div className="request">
            <div>
               <h2 className="label">
                  <SquareTerminal /> Prompt de ejemplo
               </h2>
               <button className="text-link" onClick={copy} aria-live="polite">
                  {status === 'copied' ? (
                     <>
                        <Check size={17} /> Copiado
                     </>
                  ) : (
                     <>
                        <Copy size={17} /> Copiar
                     </>
                  )}
               </button>
            </div>
            <blockquote>{prompt}</blockquote>
            {status === 'manual' && (
               <p role="status">Selecciona el texto del prompt y cópialo manualmente.</p>
            )}
         </div>
         <p>
            Este relato reconstruye cómo un agente podría resolver el encargo con los recursos del
            proyecto <b>Bosque de cempasúchil</b>. Puedes abrir los modelos en Blocksmith y probar
            el mundo en Bedrock.
         </p>
      </section>
   );
}

/** Compare the actual voxel canopy with the paths beneath it. No inputs.
 * @returns A map with a reversible layer control and the route milestones.
 */
function ForestMap() {
   const [visible, showTrees] = useState(true);
   return (
      <section id="mapa" className="forest-map">
         <div>
            <span className="label">02 / El mapa</span>
            <h2>Un camino hasta la copa</h2>
            <p>
               «Quiero llegar a pie» cambió el diseño del árbol. Entre los 59 653 bloques del plano,
               el agente dejó libre un pasillo entre las raíces y trazó una escalera alrededor del
               tronco.
            </p>
            <p>
               Antes de guardar el plano, comprobó dos trayectos desde la entrada. El primero llega
               al pie de la escalera. El segundo termina en el mirador, <b>60 bloques más arriba</b>
               .
            </p>
            <p>
               Después distribuyó 810 árboles alrededor del claro. Oculta las copas para ver los
               tres caminos circulares y los puentes que cruzan los seis lagos.
            </p>
         </div>
         <figure>
            <img
               src={visible ? canopy : paths}
               width="500"
               height="500"
               loading="lazy"
               alt={
                  visible
                     ? 'Bosque visto desde arriba con el mirador en el centro y seis lagos dorados.'
                     : 'Terreno sin arbolado con tres anillos de senderos y ramales hacia los lagos.'
               }
            />
            <figcaption>
               500 × 500 bloques
               <button className="text-link" onClick={() => showTrees(!visible)}>
                  {visible ? 'Ocultar árboles' : 'Mostrar árboles'}
               </button>
            </figcaption>
         </figure>
      </section>
   );
}

/** Tell the Bedrock project story in the order of the original design exercise. No inputs.
 * @returns An illustrated article with local model files, map, clips and a playable world.
 */
function ForestStory() {
   return (
      <>
         <Header page="examples" />
         <main>
            <article className="forest" id="inicio">
               <div className="forest-cover">
                  <img
                     src={hero}
                     alt="El Árbol del Sol se alza sobre un bosque de flores naranjas."
                     width="1760"
                     height="990"
                  />
                  <div className="wrap">
                     <a className="text-link" href="./blog.html">
                        <ArrowLeft size={18} /> Documentación
                     </a>
                     <span className="label">Ejemplo de uso</span>
                     <h1>La Ciudad del Sol</h1>
                     <p>
                        Del prompt al mundo. Explora el Bosque de cempasúchil, la primera zona de
                        muestra, y sube al mirador del Árbol del Sol.
                     </p>
                  </div>
               </div>
               <div className="wrap narrative">
                  <div className="story-links" role="navigation" aria-label="Apartados del relato">
                     <a href="#prompt">Prompt</a>
                     <a href="#recursos">Recursos</a>
                     <a href="#mapa">Mapa</a>
                     <a href="#videos">Videos</a>
                     <a href="#mundo">Mundo</a>
                  </div>
                  <Prompt />
                  <section id="recursos">
                     <span className="label">01 / Los recursos</span>
                     <h2>Una flor, tres modelos</h2>
                     <p>
                        El agente empezó por el color de los pétalos. Usó ese naranja en la hierba,
                        en las alas de la monarca y en la punta de la vara. Descarga cada pieza para
                        examinarla en el <a href="./blog.html#galeria">taller de Blocksmith</a>.
                     </p>
                     <div className="columns resources">
                        {resources.map(({ title, image, file, name, text }) => (
                           <div key={name}>
                              <a
                                 href={file}
                                 download={name}
                                 aria-label={'Descargar ' + title + ' en formato .bsmodel'}
                              >
                                 <img src={image} alt="" loading="lazy" />
                                 <h3>
                                    {title} <Download size={19} />
                                 </h3>
                              </a>
                              <p>{text}</p>
                           </div>
                        ))}
                     </div>
                  </section>
                  <ForestMap />
                  <section id="videos">
                     <span className="label">03 / El recorrido</span>
                     <h2>Del sendero al cielo</h2>
                     <p>
                        Estos dos clips recrean el recorrido en 3D a partir de los bloques del
                        proyecto. Los colores y las formas son aproximados. En el juego también
                        verás las mariposas y los efectos del polen.
                     </p>
                     <div className="films">
                        {clips.map(({ title, src, poster, description }) => (
                           <figure key={src}>
                              <video
                                 controls
                                 playsInline
                                 preload="none"
                                 poster={poster}
                                 src={src}
                                 aria-label={title}
                                 width="864"
                                 height="486"
                              />
                              <figcaption>
                                 <h3>{title}</h3>
                                 <p>{description}</p>
                                 <a
                                    className="text-link"
                                    href={src}
                                    download
                                    aria-label={'Descargar video de ' + title}
                                 >
                                    Descargar video <Download size={16} />
                                 </a>
                              </figcaption>
                           </figure>
                        ))}
                     </div>
                  </section>
                  <section id="mundo">
                     <span className="label">04 / Minecraft Bedrock 1.26.70</span>
                     <h2>Recorre el bosque a tu ritmo</h2>
                     <p>
                        Esta descarga incluye el bosque y el Árbol del Sol. Abre el archivo{' '}
                        <b>.mcworld</b> con Minecraft Bedrock para importar el mundo y sus
                        complementos. Al entrar, sigue las luces y busca la escalera a la derecha
                        del tronco.
                     </p>
                     <a className="button" href={world} download="bosque.mcworld">
                        <Download size={19} /> Descargar el bosque
                     </a>
                  </section>
                  <div className="story-return">
                     <a className="text-link" href="./blog.html">
                        <ArrowLeft size={17} /> Documentación
                     </a>
                     <a className="text-link" href="#inicio">
                        Volver arriba <ArrowUp size={17} />
                     </a>
                  </div>
               </div>
            </article>
         </main>
         <Footer />
      </>
   );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<ForestStory />);
