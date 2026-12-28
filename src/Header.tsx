import { Box, Settings } from 'lucide-react';

import './header.css';

/** Navigate between the library and application preferences.
 * @param props Navigation context.
 * @param props.settings Whether the settings page is open.
 * @returns Header and primary navigation.
 */
export function Header({ settings }: { settings: boolean }) {
   return (
      <header className="top">
         <div className="wrap row">
            <a className="brand" href="#">
               <img src="/block.svg" width="36" height="40" alt="" />
               Blocksmith
            </a>
            <nav className="row grow" aria-label="Principal">
               {settings && (
                  <a href="#">
                     <Box size={18} />
                     Proyectos
                  </a>
               )}
               <a href="#ajustes" aria-current={settings ? 'page' : undefined}>
                  <Settings size={18} />
                  Ajustes
               </a>
            </nav>
         </div>
      </header>
   );
}
