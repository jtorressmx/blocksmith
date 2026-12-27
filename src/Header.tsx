import { Box, Settings, Star } from 'lucide-react';

import './header.css';

/** Navigate between the library and application preferences.
 * @param props Navigation context.
 * @param props.page Active library section or settings route.
 * @returns Header and primary navigation.
 */
export function Header({ page }: { page: string }) {
   return (
      <header className="top">
         <div className="wrap row">
            <a className="brand" href="#">
               <img src="/block.svg" width="36" height="40" alt="" />
               Blocksmith
            </a>
            <nav className="row grow" aria-label="Principal">
               {(
                  [
                     ['', 'Proyectos', Box],
                     ['favoritos', 'Favoritos', Star],
                     ['ajustes', 'Ajustes', Settings],
                  ] as const
               ).map(([path, title, Icon]) => (
                  <a key={path} href={'#' + path} aria-current={page === path ? 'page' : undefined}>
                     <Icon size={18} />
                     {title}
                  </a>
               ))}
            </nav>
         </div>
      </header>
   );
}
