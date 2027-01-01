import claude from '@lobehub/icons-static-svg/icons/claude.svg';
import codex from '@lobehub/icons-static-svg/icons/codex.svg';
import cursor from '@lobehub/icons-static-svg/icons/cursor.svg';
import gemini from '@lobehub/icons-static-svg/icons/geminicli.svg';
import {
   ArrowDown,
   ArrowUpRight,
   Blocks,
   Box,
   Compass,
   Download,
   Layers,
   Map,
   Radio,
   WandSparkles,
} from 'lucide-react';
import { createRoot } from 'react-dom/client';

import butterflyCover from '../examples/cempasuchil/monarca.bsmodel?cover';
import butterfly from '../examples/cempasuchil/monarca.bsmodel?url&no-inline';
import nimboCover from '../examples/nimbo/nimbo.bsmodel?cover';
import nimbo from '../examples/nimbo/nimbo.bsmodel?url&no-inline';
import duckCover from '../examples/pato/pato-de-collar.bsmodel?cover';
import duck from '../examples/pato/pato-de-collar.bsmodel?url&no-inline';
import vscode from '../src/settings/vscode.svg';
import { BuildDemo } from './BuildDemo.tsx';
import { DownloadLink, Footer, Header } from './Layout.tsx';
import { release } from './release.ts';
import { Showcase } from './Showcase.tsx';
import { Sketch } from './Sketch.tsx';
import './styles.css';

const clients = [
   ['Codex', codex],
   ['Claude', claude],
   ['Cursor', cursor],
   ['VS Code', vscode],
   ['Gemini CLI', gemini],
];
const models = [
   { name: 'Pato de collar', cover: duckCover, file: duck },
   { name: 'Nimbo', cover: nimboCover, file: nimbo },
   { name: 'Mariposa monarca', cover: butterflyCover, file: butterfly },
];
const features = [
   {
      icon: Compass,
      title: 'Recorre tu construcción',
      text: 'Gira la vista, entra a pie o atraviesa paredes en vuelo libre. Oculta las plantas superiores para ver las habitaciones de abajo.',
   },
   {
      icon: Map,
      title: 'Organiza el plano por zonas',
      text: 'Divide el proyecto en zonas, marca puntos de referencia y comparte el mapa en un archivo .bsmap.',
   },
   {
      icon: Layers,
      title: 'Construye paso por paso',
      text: 'Consulta cuántos bloques necesitas de cada material, marca las capas que completes o exporta el plano a Litematica.',
   },
];
const creationTools = [
   {
      icon: Radio,
      title: 'Construcción en vivo',
      text: 'Activa la vista en vivo en vuelo libre para ver cómo tu asistente coloca los bloques. Revisa el borrador antes de guardarlo.',
   },
   {
      icon: Box,
      title: 'Mundos de Java y Bedrock',
      text: 'Usa una copia de tu terreno o genera uno a partir de una semilla. Según la versión, puedes exportar mundos en .zip o .mcworld y estructuras en .litematic o .mcstructure.',
   },
   {
      icon: Blocks,
      title: 'Mods y complementos',
      text: 'Personaliza el comportamiento de bloques y criaturas. Exporta los proyectos compatibles como mods de Fabric o complementos de Bedrock.',
   },
];

/** List representative assistant integrations. No inputs.
 * @returns The supported client strip.
 */
function Integrations() {
   return (
      <section className="agents" id="agents" aria-label="Integraciones">
         <div className="wrap">
            <div className="clients">
               <span>Funciona con</span>
               {clients.map(([name, image]) => (
                  <strong key={name}>
                     <img src={image} alt="" width="28" height="28" />
                     {name}
                  </strong>
               ))}
               <span>y otros más</span>
            </div>
         </div>
      </section>
   );
}

/** Present construction tools and workshop downloads. No inputs.
 * @returns The illustrated overview and downloadable workshop examples.
 */
function Features() {
   return (
      <>
         <section className="wrap section" id="features">
            <span className="label">
               <Layers />
               Funciones
            </span>
            <h2>Del plano a la construcción</h2>
            <div className="overview">
               <BuildDemo />
               <div className="list">
                  {features.map(({ icon: Icon, title, text }) => (
                     <article key={title}>
                        <Icon />
                        <div>
                           <h3>{title}</h3>
                           <p>{text}</p>
                        </div>
                     </article>
                  ))}
               </div>
            </div>
            <a className="text-link" href="./blog.html">
               Explora la documentación <ArrowUpRight size={18} />
            </a>
         </section>
         <section className="workshop" id="creations">
            <div className="wrap section">
               <span className="label">
                  <Blocks />
                  Modelos descargables
               </span>
               <h2>Creaciones del taller 3D</h2>
               <p>
                  Descarga un modelo y ábrelo en <b>Modelos 3D → Importar modelo</b>. Prueba nuevas
                  texturas, crea variantes y sincroniza las animaciones con sonidos y efectos.
               </p>
               <div className="columns models">
                  {models.map(({ name, cover, file }) => (
                     <a key={name} href={file} download={name + '.bsmodel'}>
                        <img src={cover} alt="" loading="lazy" width="560" height="400" />
                        <div>
                           <strong>{name}</strong>
                           <small>.bsmodel</small>
                           <Download size={19} />
                        </div>
                     </a>
                  ))}
               </div>
               <div className="columns">
                  {creationTools.map(({ icon: Icon, title, text }) => (
                     <article key={title}>
                        <Icon />
                        <h3>{title}</h3>
                        <p>{text}</p>
                     </article>
                  ))}
               </div>
               <a className="text-link" href="./blog.html#galeria">
                  Aprende a usar el taller 3D <ArrowUpRight size={18} />
               </a>
            </div>
         </section>
      </>
   );
}

/** Connect the public download to the first build. No inputs.
 * @returns The page with release-specific guidance and license links.
 */
function Site() {
   return (
      <div id="home">
         <Header />
         <main>
            <section className="hero wrap">
               <div className="intro">
                  <span className="label">
                     <Box />
                     Diseño y construcción 3D
                  </span>
                  <h1>
                     Construye en
                     <br />
                     Minecraft <em>con IA.</em>
                  </h1>
                  <p>
                     Describe lo que quieres construir y explora el resultado en 3D. Sigue la guía
                     paso por paso o lleva tu diseño directamente a Minecraft.
                  </p>
                  <div className="actions">
                     <DownloadLink />
                     <a className="button secondary" href="#creations">
                        Ver modelos <ArrowDown size={18} />
                     </a>
                  </div>
                  <small>
                     Gratis <span>·</span> Windows x64 <span>·</span>{' '}
                     <a href="./blog.html#novedades">Novedades de la v{release.version}</a>
                  </small>
               </div>
               <Showcase />
            </section>
            <Integrations />
            <Features />
            <section className="wrap section start" id="how-it-works">
               <span className="label">
                  <WandSparkles />
                  Cómo funciona
               </span>
               <h2>Empieza con una idea</h2>
               <ol className="columns">
                  <li>
                     <Sketch step="plot" />
                     <h3>Crea tu proyecto</h3>
                     <p>
                        Elige Java o Bedrock y la versión de Minecraft al crear el proyecto. Si usas
                        Java, abre el juego al menos una vez para cargar sus texturas.
                     </p>
                  </li>
                  <li>
                     <Sketch step="plan" />
                     <h3>Conecta tu asistente</h3>
                     <p>
                        Abre <b>Ajustes → Crear con IA</b>, elige tu aplicación de IA y reiníciala.
                        Pega el ID del proyecto en el chat.
                     </p>
                  </li>
                  <li>
                     <Sketch step="build" />
                     <h3>Describe tu construcción</h3>
                     <p>
                        Prueba con «Diseña una cabaña en el bosque con una chimenea de piedra y un
                        puente sobre el arroyo». Recorre la cabaña y pide los cambios que quieras.
                     </p>
                  </li>
               </ol>
               <DownloadLink />
            </section>
         </main>
         <Footer />
      </div>
   );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Site />);
