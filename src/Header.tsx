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
 * @param props.projects Whether the main project gallery is selected.
 * @param props.onHome Optional callback returning projects to the first page without arguments.
 * @returns The brand, project navigation and settings shortcut.
 */
export function Header({ projects, onHome }: { projects?: boolean; onHome?: () => void }) {
   return (
      <header className="top">
         <div className="wrap row">
            <a
               className="brand"
               href="#"
               onClick={(event) => {
                  if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
                     onHome?.();
               }}
            >
               <img src="/block.svg" width="36" height="40" alt="" />
               Blocksmith
            </a>
            <nav aria-label="Principal">
               <a
                  className="library-projects"
                  href="#"
                  aria-current={projects ? 'page' : undefined}
               >
                  Mis proyectos
               </a>
               <SettingsLink />
            </nav>
         </div>
      </header>
   );
}
