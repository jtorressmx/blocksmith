import { ArrowLeft } from 'lucide-react';

/** Return to the construction gallery from the viewer or its loading and recovery screens.
 * @param props Navigation context.
 * @param props.variant Use an arrow in the header or show the loading shortcut.
 * @returns A labeled link to the project gallery.
 */
export function ProjectsLink({ variant }: { variant?: 'header' | 'loading' }) {
   const header = variant === 'header';
   const loading = variant === 'loading';
   return (
      <a
         href="#construcciones"
         className="projects-back"
         aria-label="Volver a Construcciones"
         title={loading ? undefined : 'Construcciones'}
         aria-keyshortcuts={loading ? 'Escape' : undefined}
      >
         <ArrowLeft size={header ? 22 : 18} aria-hidden="true" />
         {!header && <span>Construcciones</span>}
         {loading && <kbd aria-hidden="true">Esc</kbd>}
      </a>
   );
}
