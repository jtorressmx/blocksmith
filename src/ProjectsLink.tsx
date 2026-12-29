import { ArrowLeft } from 'lucide-react';

/** Return to the project library from the viewer or its loading and recovery screens.
 * @param props Navigation context.
 * @param props.variant Use an arrow in the header, match pause actions or show the loading shortcut.
 * @returns A labeled link to the project gallery.
 */
export function ProjectsLink({ variant }: { variant?: 'header' | 'loading' | 'pause' }) {
   const header = variant === 'header';
   const loading = variant === 'loading';
   return (
      <a
         href="#"
         className={variant === 'pause' ? 'btn pause-back' : 'projects-back'}
         aria-label="Volver a mis proyectos"
         title={header || !variant ? 'Mis proyectos' : undefined}
         aria-keyshortcuts={loading ? 'Escape' : undefined}
      >
         <ArrowLeft size={header ? 22 : 18} aria-hidden="true" />
         {!header && <span>Mis proyectos</span>}
         {loading && <kbd aria-hidden="true">Esc</kbd>}
      </a>
   );
}
