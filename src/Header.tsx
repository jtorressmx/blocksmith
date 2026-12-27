import { Blocks, Box, ChevronDown, PlugZap, Settings, Star } from 'lucide-react';

import type { Workspace } from './workspace.ts';
import './header.css';

/** Provide top-level navigation and access to local integrations.
 * @param props Current app state.
 * @param props.app Shared workspace actions and release.
 * @param props.page Active library section.
 * @returns Header and primary navigation.
 */
export function Header({ app, page }: { app: Workspace; page: string }) {
   return (
      <header className="top">
         <div className="wrap row">
            <a className="brand" href="#">
               <img src="/block.svg" width="36" height="40" alt="" />
               Blocksmith
            </a>
            <nav className="row">
               {(
                  [
                     ['', 'Proyectos', Box],
                     ['favoritos', 'Favoritos', Star],
                     ['bloques', 'Bloques', Blocks],
                  ] as const
               ).map(([path, title, Icon]) => (
                  <a key={path} href={'#' + path} aria-current={page === path ? 'page' : undefined}>
                     <Icon size={18} />
                     {title}
                  </a>
               ))}
            </nav>
            <div className="row tools">
               <button
                  className="version"
                  title="Versiones instaladas"
                  onClick={() => app.show({ kind: 'settings' })}
               >
                  <i className={app.version ? 'online' : ''} />
                  {app.version ? 'Java ' + app.version : 'Sin instalación'}
                  <ChevronDown size={15} />
               </button>
               <button
                  className="btn mcp"
                  aria-label="Conectar MCP"
                  onClick={() => app.show({ kind: 'mcp' })}
               >
                  <PlugZap size={18} />
                  <span>
                     <span className="wide">Conectar </span>MCP
                  </span>
               </button>
               <button
                  className="icon"
                  aria-label="Configuración"
                  title="Configuración"
                  onClick={() => app.show({ kind: 'settings' })}
               >
                  <Settings size={21} />
               </button>
            </div>
         </div>
      </header>
   );
}
