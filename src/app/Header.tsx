import { Settings } from 'lucide-react';

import type { ProjectSpace } from '@shared/spaces.ts';
import { SpacePicker } from './SpacePicker.tsx';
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
 * @param props.space Current project or previous library.
 * @param props.section Active library section, including its filters and detail views.
 * @param props.onHome Optional callback returning projects to the first page without arguments.
 * @returns The brand, construction and workshop links and settings shortcut.
 */
export function Header({
   space,
   section,
   onHome,
}: {
   space: ProjectSpace | null;
   section: 'projects' | 'models';
   onHome?: () => void;
}) {
   return (
      <header className="top">
         <div className="wrap row">
            <a
               className="brand"
               href="#"
               aria-label="Blocksmith"
               onClick={(event) => {
                  if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
                     onHome?.();
               }}
            >
               <img src="/block.svg" width="36" height="40" alt="" />
               <span>Blocksmith</span>
            </a>
            <SpacePicker space={space} />
            <nav aria-label="Principal">
               <a href="#" aria-current={section === 'projects' ? 'page' : undefined}>
                  Construcciones
               </a>
               <a href="#modelos" aria-current={section === 'models' ? 'page' : undefined}>
                  Modelos 3D
               </a>
            </nav>
            <SettingsLink />
         </div>
      </header>
   );
}
