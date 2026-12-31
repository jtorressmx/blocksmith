import { BookOpen } from 'lucide-react';

import { SettingsLink } from '@/app/Header.tsx';
import { projectLink } from '@/app/workspace.ts';
import './viewer-navigation.css';

/** Provide direct access to the layer guide and settings.
 * @param props Project navigation.
 * @param props.projectId Identifier of the active project.
 * @param props.canOpenGuide Whether a nonempty model is ready and the map is closed.
 * @returns The guide and settings links.
 */
export function ViewerNavigation({
   projectId,
   canOpenGuide,
}: {
   projectId: string;
   canOpenGuide: boolean;
}) {
   return (
      <nav className="viewer-nav" aria-label="Simulador">
         <SettingsLink projectId={projectId} />
         <a
            className="guide-link"
            href={canOpenGuide ? projectLink(projectId) + '/guia' : undefined}
            aria-disabled={!canOpenGuide}
            aria-label="Guía de capas"
            title="Guía de capas"
         >
            <BookOpen size={19} aria-hidden="true" />
            <span>Guía de capas</span>
         </a>
      </nav>
   );
}
