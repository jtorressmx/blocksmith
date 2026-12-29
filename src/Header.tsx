import { Settings } from 'lucide-react';

import { settingsLink } from './workspace.ts';
import './header.css';

/** Open the common settings page from either application header.
 * @param props Navigation context.
 * @param props.projectId Project to resume, omitted for the library.
 * @returns An icon link with an accessible label.
 */
export function SettingsLink({ projectId }: { projectId?: string }) {
   return (
      <a
         className="icon settings-trigger"
         href={settingsLink(projectId)}
         aria-label="Ajustes"
         title="Ajustes"
      >
         <Settings size={20} aria-hidden="true" />
      </a>
   );
}

/** Present library navigation.
 * @param props Current gallery view.
 * @param props.favorites Whether only favorite projects are visible.
 * @param props.onHome Returns the gallery to its first page without arguments.
 * @returns The brand, project navigation and settings shortcut.
 */
export function Header({ favorites, onHome }: { favorites: boolean; onHome: () => void }) {
   return (
      <header className="top">
         <div className="wrap row">
            <a
               className="brand"
               href="#"
               onClick={(event) => {
                  if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
                     onHome();
               }}
            >
               <img src="/block.svg" width="36" height="40" alt="" />
               Blocksmith
            </a>
            <nav aria-label="Principal">
               <a
                  className="library-projects"
                  href="#"
                  aria-current={favorites ? undefined : 'page'}
               >
                  Mis proyectos
               </a>
               <SettingsLink />
            </nav>
         </div>
      </header>
   );
}
