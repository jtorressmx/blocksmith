import { ArrowLeft } from 'lucide-react';

import { viewerParent } from './workspace.ts';

/** Return to the parent gallery from the viewer or its loading and recovery screens.
 * @param props Navigation context.
 * @param props.variant Use an arrow in the header or show the loading shortcut.
 * @returns A labeled link to the project gallery.
 */
export function ProjectsLink({ variant }: { variant?: 'header' | 'loading' }) {
   const parent = viewerParent('build');
   const header = variant === 'header';
   const loading = variant === 'loading';
   return (
      <a
         href={parent.href}
         className="projects-back"
         aria-label={parent.label}
         title={loading ? undefined : parent.title}
         aria-keyshortcuts={loading ? 'Escape' : undefined}
      >
         <ArrowLeft size={header ? 22 : 18} aria-hidden="true" />
         {!header && <span>{parent.title}</span>}
         {loading && <kbd aria-hidden="true">Esc</kbd>}
      </a>
   );
}
