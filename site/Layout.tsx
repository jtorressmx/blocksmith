import github from '@lobehub/icons-static-svg/icons/github.svg';
import { Download, Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import logo from '../public/block.svg';
import credits from '../public/lobehub-license.txt?url&no-inline';
import { projectLinks } from '../shared/github.ts';
import { release } from './release.ts';

const { repository } = projectLinks;
const releases = repository + '/releases/latest';

/** Render the shared home link. No inputs.
 * @returns The Blocksmith wordmark.
 */
function Brand() {
   return (
      <a className="brand" href="./#home">
         <img src={logo} alt="" width="30" height="33" />
         Blocksmith
      </a>
   );
}

/** Offer section navigation and a collapsible mobile menu.
 * @param props Navigation context.
 * @param props.page Current destination, defaulting to the homepage.
 * @returns A header that restores focus when dismissed from the keyboard.
 */
export function Header({ page = 'home' }: { page?: 'home' | 'docs' | 'examples' }) {
   const [open, toggle] = useState(false);
   const trigger = useRef<HTMLButtonElement>(null);
   useEffect(() => {
      const target = document.getElementById(location.hash.slice(1));
      target?.scrollIntoView({ behavior: 'instant' });
   }, []);
   return (
      <>
         <link rel="icon" href={logo} type="image/svg+xml" />
         <header>
            <nav
               className="wrap"
               aria-label="Principal"
               onKeyDown={(event) => {
                  if (event.key === 'Escape' && open) {
                     toggle(false);
                     trigger.current?.focus();
                  }
               }}
               onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) toggle(false);
               }}
               onClick={(event) => {
                  if (event.target instanceof Element && event.target.closest('a')) toggle(false);
               }}
            >
               <Brand />
               <button
                  ref={trigger}
                  className="menu"
                  aria-controls="links"
                  aria-expanded={open}
                  aria-label="Menú"
                  onClick={() => toggle(!open)}
               >
                  {open ? <X /> : <Menu />}
               </button>
               <div id="links" className={open ? 'open' : ''}>
                  <a href="./#home" aria-current={page === 'home' ? 'page' : undefined}>
                     Inicio
                  </a>
                  <a href="./blog.html" aria-current={page === 'docs' ? 'page' : undefined}>
                     Documentación
                  </a>
                  <a
                     href="./arbol-del-sol.html"
                     aria-current={page === 'examples' ? 'page' : undefined}
                  >
                     Ejemplos de uso
                  </a>
               </div>
               <a className="github" href={repository} aria-label="Blocksmith en GitHub">
                  <img src={github} alt="" width="21" height="21" />
               </a>
               <a className="button compact" href={releases}>
                  <Download size={17} /> Descargar
               </a>
            </nav>
         </header>
      </>
   );
}

/** Link to the public installer release. No inputs.
 * @returns A Windows download action.
 */
export function DownloadLink() {
   return (
      <a className="button" href={releases}>
         <Download size={20} />
         Descargar para Windows
      </a>
   );
}

/** Provide project and license links on each page. No inputs.
 * @returns The shared footer.
 */
export function Footer() {
   return (
      <footer>
         <div className="wrap">
            <Brand />
            <a href={repository}>GitHub</a>
            <a href={repository + '/releases'}>Versiones</a>
            <a href={repository + '/blob/v' + release.version + '/LICENSE'}>
               Licencia de uso no comercial
            </a>
            <a href={repository + '/blob/v2.2.0/LICENSE'}>Licencia de la v2.2.0</a>
            <a href={credits}>Créditos de los iconos</a>
            {import.meta.env.PROD && (
               <>
                  <a href="./licenses.txt">Dependencias</a>
                  <a href="./font-licenses.txt">Fuentes</a>
               </>
            )}
            <small>
               Blocksmith es una herramienta no oficial para Minecraft. Mojang y Microsoft no la
               aprueban ni están asociados con ella.
            </small>
         </div>
      </footer>
   );
}
