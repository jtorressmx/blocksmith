import github from '@lobehub/icons-static-svg/icons/github.svg';
import { ArrowUpRight, Info } from 'lucide-react';

import { githubUser, projectLinks } from '../shared/github.ts';
import './about.css';

/** Present the project and its author in the settings panel.
 * @param props Application information.
 * @param props.version Release running in this window.
 * @returns Author and version details, the repository button and a noncommercial use notice.
 */
export function About({ version }: { version: string }) {
   return (
      <section className="settings-panel stack about" aria-labelledby="about-title">
         <header className="row">
            <img src="/block.svg" alt="" width={48} height={53} />
            <div>
               <h2 id="about-title">Acerca de Blocksmith</h2>
               <p className="muted">
                  Versión {version} · Desarrollado por{' '}
                  <a href={projectLinks.profile} target="_blank" rel="noopener noreferrer">
                     @{githubUser}
                     <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
               </p>
            </div>
         </header>
         <p className="muted">
            Diseña tus construcciones de Minecraft con ayuda de la IA o abre un plano que ya tengas.
            Antes de colocar el primer bloque, puedes recorrer tu diseño y ver cómo queda por
            dentro. Blocksmith te muestra qué materiales necesitas y te guía paso a paso para
            construirlo.
         </p>
         <a
            className="btn row"
            href={projectLinks.repository}
            target="_blank"
            rel="noopener noreferrer"
         >
            <img src={github} alt="" width={18} height={18} />
            Ver en GitHub
         </a>
         <small className="row muted about-notice">
            <Info size={16} aria-hidden="true" />
            Blocksmith es gratuito para uso no comercial.
         </small>
      </section>
   );
}
