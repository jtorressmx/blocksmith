import { ArrowLeft } from 'lucide-react';

/** Return to the project library from loading, orbit or the pause menu.
 * @param props Navigation context.
 * @param props.variant Match pause actions or show the Escape shortcut during loading.
 * @returns A labeled link to the project gallery.
 */
export function ProjectsLink({ variant }: { variant?: 'loading' | 'pause' }) {
   const loading = variant === 'loading';
   return (
      <a
         href="#"
         className={variant === 'pause' ? 'btn pause-back' : 'projects-back'}
         aria-label="Volver a mis proyectos"
         aria-keyshortcuts={loading ? 'Escape' : undefined}
      >
         <ArrowLeft size={18} aria-hidden="true" />
         <span>Mis proyectos</span>
         {loading && <kbd aria-hidden="true">Esc</kbd>}
      </a>
   );
}
