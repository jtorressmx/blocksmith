import { FolderOpen, Settings } from 'lucide-react';

import type { ProjectSpace } from '@shared/spaces.ts';
import { SessionButton } from '@/settings/Sessions.tsx';
import { settingsLink } from './workspace.ts';
import './header.css';

/** Open the common settings page from either application header.
 * @param props Navigation context.
 * @param props.projectId Project to resume, omitted for the library.
 * @returns The live MCP shortcut and accessible settings link.
 */
export function SettingsLink({ projectId }: { projectId?: string }) {
   return (
      <div className="header-tools">
         <SessionButton />
         <a
            className="icon settings-trigger"
            href={settingsLink(projectId)}
            aria-label="Ajustes"
            title="Ajustes"
         >
            <Settings size={20} aria-hidden="true" />
         </a>
      </div>
   );
}

/** Present library navigation.
 * @param props Current gallery view.
 * @param props.space Open project, or null in the global libraries.
 * @param props.section Active library section, including its filters and detail views.
 * @param props.onHome Optional callback returning constructions to the first page without arguments.
 * @returns The brand, construction and workshop links and settings shortcut.
 */
export function Header({
   space,
   section,
   onHome,
}: {
   space: ProjectSpace | null;
   section: 'home' | 'projects' | 'content' | 'builds' | 'models';
   onHome?: () => void;
}) {
   return (
      <header className="top">
         <div className="wrap row">
            <a
               className="brand"
               href="/"
               aria-current={section === 'home' ? 'page' : undefined}
               aria-label="Blocksmith"
            >
               <img src="/block.svg" width="36" height="40" alt="" />
               <span>Blocksmith</span>
            </a>
            <nav aria-label="Principal">
               <a
                  href="/#proyectos"
                  aria-current={section === 'projects' ? 'page' : space ? 'location' : undefined}
               >
                  Proyectos
               </a>
               <a
                  href="/#construcciones"
                  aria-current={!space && section === 'builds' ? 'page' : undefined}
                  onClick={(event) => {
                     if (
                        !space &&
                        !event.ctrlKey &&
                        !event.metaKey &&
                        !event.shiftKey &&
                        !event.altKey
                     )
                        onHome?.();
                  }}
               >
                  Construcciones
               </a>
               <a
                  href="/#modelos"
                  aria-current={!space && section === 'models' ? 'page' : undefined}
               >
                  Modelos 3D
               </a>
            </nav>
            {space && (
               <a
                  className="current-space"
                  href="#contenido"
                  aria-current={section === 'content' ? 'page' : undefined}
                  title="Ver contenido del proyecto"
               >
                  <FolderOpen size={18} />
                  <span className="ellipsis">{space.name}</span>
               </a>
            )}
            <SettingsLink />
         </div>
      </header>
   );
}
