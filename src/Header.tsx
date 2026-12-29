import { Settings } from 'lucide-react';

import './header.css';

/** Present library navigation. No inputs.
 * @returns The library header with the brand and a link to settings.
 */
export function Header() {
   return (
      <header className="top">
         <div className="wrap row">
            <a className="brand" href="#">
               <img src="/block.svg" width="36" height="40" alt="" />
               Blocksmith
            </a>
            <nav aria-label="Principal">
               <a
                  className="icon settings-trigger"
                  href="#ajustes"
                  aria-label="Ajustes"
                  title="Ajustes"
               >
                  <Settings size={20} aria-hidden="true" />
               </a>
            </nav>
         </div>
      </header>
   );
}
