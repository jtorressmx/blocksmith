import { ArrowUp, BookOpen, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { chapters } from './chapters.tsx';
import { DownloadLink, Footer, Header } from './Layout.tsx';
import { News } from './News.tsx';
import { release } from './release.ts';
import { Screenshot } from './Screenshot.tsx';
import './styles.css';
import './blog.css';

/** Keep chapter links aligned with reading progress and direct URLs. No inputs.
 * @returns The grouped table of contents.
 */
function Contents() {
   const [active, setActive] = useState('');
   const [expanded, setExpanded] = useState(false);
   const index = useRef<HTMLElement>(null);
   useEffect(() => {
      const panel = index.current;
      const current = panel?.querySelector('a[aria-current]');
      if (!panel || !current || panel.scrollHeight <= panel.clientHeight) return;
      const link = current.getBoundingClientRect();
      const bounds = panel.getBoundingClientRect();
      if (link.top < bounds.top || link.bottom > bounds.bottom) {
         panel.scrollTop += link.top - bounds.top - panel.clientHeight / 2;
      }
   }, [active]);
   useEffect(() => {
      const headings = document.querySelectorAll<HTMLElement>('.story section');
      /** Track the last heading crossing the upper third of the viewport. No inputs.
       * @returns Nothing.
       */
      function update() {
         let id = '';
         for (const section of headings) {
            if (section.getBoundingClientRect().top > window.innerHeight / 3) break;
            id = section.id;
         }
         setActive(id);
      }
      update();
      window.addEventListener('scroll', update, { passive: true });
      window.addEventListener('resize', update);
      return () => {
         window.removeEventListener('scroll', update);
         window.removeEventListener('resize', update);
      };
   }, []);
   return (
      <aside ref={index} aria-label="Índice del artículo" className="contents">
         <button
            className="index-toggle"
            aria-expanded={expanded}
            aria-controls="article-links"
            onClick={() => setExpanded(!expanded)}
         >
            Índice de la guía <ChevronDown size={18} />
         </button>
         <div id="article-links">
            <a
               className="news-link"
               href="#novedades"
               aria-current={active === 'novedades' ? 'location' : undefined}
            >
               Novedades e historial
            </a>
            {chapters.map(({ name, topics }) => (
               <div key={name}>
                  <h2 className="label">{name}</h2>
                  <ol>
                     {topics.map((topic) => (
                        <li key={topic.id}>
                           <a
                              href={'#' + topic.id}
                              aria-current={active === topic.id ? 'location' : undefined}
                           >
                              {topic.name}
                           </a>
                        </li>
                     ))}
                  </ol>
               </div>
            ))}
         </div>
      </aside>
   );
}

/** Present the guide and release history. No inputs.
 * @returns The Spanish learning page with shared site navigation.
 */
function Blog() {
   return (
      <>
         <Header page="docs" />
         <main className="blog">
            <article>
               <div className="cover">
                  <div className="wrap">
                     <span className="label">
                        <BookOpen /> Documentación
                     </span>
                     <h1>
                        Qué puedes hacer
                        <br /> con <em>Blocksmith</em>
                     </h1>
                     <p>
                        Prepara los bloques de Java o Bedrock, sigue la construcción de un molino y
                        descubre cómo llevar tus diseños a Minecraft.
                     </p>
                     <a href="#novedades" className="text-link">
                        Novedades de la v{release.version} y MCP {release.mcp}
                     </a>
                  </div>
               </div>
               <div className="reading wrap" id="indice">
                  <Contents />
                  <div className="story">
                     {chapters.map(({ name, topics }) => (
                        <div key={name}>
                           {topics.map((topic) => (
                              <section id={topic.id} key={topic.id}>
                                 <div className="topic-links">
                                    <span className="label">{name}</span>
                                    {topic.id !== 'bloques' && (
                                       <a href="#indice">
                                          Índice <ArrowUp size={16} />
                                       </a>
                                    )}
                                 </div>
                                 <h2>{topic.title}</h2>
                                 {topic.body}
                                 {topic.image && <Screenshot topic={topic} />}
                              </section>
                           ))}
                        </div>
                     ))}
                     <News />
                     <div className="actions">
                        <DownloadLink />
                        <a className="text-link" href="#indice">
                           Volver al índice <ArrowUp size={18} />
                        </a>
                     </div>
                  </div>
               </div>
            </article>
         </main>
         <Footer />
      </>
   );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Blog />);
