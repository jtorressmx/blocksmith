import { Box, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { BlockInfo } from '../shared/types.ts';
import { catalog, message } from './client.ts';
import { CopyField } from './Connect.tsx';
import { Dialog, SearchBox, Select } from './Controls.tsx';
import { fold, number, type Workspace } from './workspace.ts';
import './blocks.css';

/** Display the first frame of the model's original texture.
 * @param props Block selection.
 * @param props.version Installed client.
 * @param props.id Namespaced block or state.
 * @returns A swatch or neutral symbol for invisible models.
 */
export function Swatch({ version, id }: { version: string; id: string }) {
   const [missing, hide] = useState(false);
   return missing ? (
      <Box size={24} />
   ) : (
      <img
         className="swatch"
         alt=""
         loading="lazy"
         src={'/api/texture?' + new URLSearchParams({ version, state: id })}
         onError={() => hide(true)}
      />
   );
}

/** Generate canonical state syntax from the exact installation's supported values.
 * @param props Inspector details.
 * @param props.block Selected registry entry.
 * @param props.version Installed release.
 * @param props.close Dismiss callback without arguments.
 * @returns Property selectors and a copyable command argument.
 */
function StateDialog({
   block,
   version,
   close,
}: {
   block: BlockInfo;
   version: string;
   close: () => void;
}) {
   const [state, change] = useState(block.defaults);
   const values = Object.keys(state)
      .sort()
      .map((k) => k + '=' + state[k]);
   const id = block.id + (values.length ? '[' + values.join(',') + ']' : '');
   return (
      <Dialog title={block.name} close={close}>
         <div className="row">
            <Swatch key={id} version={version} id={id} />
            Minecraft Java {version}
         </div>
         {Object.entries(block.properties).map(([name, choices]) => (
            <label key={name}>
               {name}
               <select
                  value={state[name]}
                  onChange={(e) => change({ ...state, [name]: e.target.value })}
               >
                  {choices.map((c) => (
                     <option key={c}>{c}</option>
                  ))}
               </select>
            </label>
         ))}
         <CopyField key={id} label="Estado para el agente" text={id} />
      </Dialog>
   );
}

/** Browse a localized registry and inspect supported properties.
 * @param props Application data.
 * @param props.app Installation selection and settings.
 * @returns Paginated catalog for the current installation.
 */
export function Blocks({ app }: { app: Workspace }) {
   const [all, set] = useState<BlockInfo[]>();
   const [error, fail] = useState('');
   const [query, search] = useState('');
   const [limit, increase] = useState(60);
   const [details, inspect] = useState<BlockInfo>();
   const { version } = app;
   useEffect(() => {
      let active = true;
      if (version)
         void catalog(version)
            .then((entries) => {
               if (active) set(entries);
            })
            .catch((e) => {
               if (active) fail(message(e));
            });
      return () => {
         active = false;
      };
   }, [version]);
   const needle = fold(query).replaceAll('_', ' ');
   const results = all?.filter((b) =>
      fold(b.name + ' ' + b.id.replaceAll('_', ' ')).includes(needle)
   );
   return (
      <main className="wrap catalog stack">
         <h1>Catálogo de bloques</h1>
         {!version ? (
            <div className="center">
               <p>Instala un cliente de Minecraft Java para explorar sus bloques.</p>
               <button className="btn primary" onClick={() => app.show({ kind: 'settings' })}>
                  Configurar Java
               </button>
            </div>
         ) : (
            <>
               <div className="row library-bar">
                  <SearchBox
                     label="Buscar por nombre o ID..."
                     value={query}
                     change={(q) => {
                        search(q);
                        increase(60);
                     }}
                  />
                  <div className="row">
                     <span className="muted">{results && number(results.length) + ' bloques'}</span>
                     <Select label="Versión instalada" value={version} change={app.choose}>
                        {app.config.versions.map((v) => (
                           <option key={v.id} value={v.id}>
                              Java {v.id}
                           </option>
                        ))}
                     </Select>
                  </div>
               </div>
               {error ? (
                  <p className="error">{error}</p>
               ) : !results ? (
                  <LoaderCircle className="spin" />
               ) : !results.length ? (
                  <p>Sin coincidencias en Java {version}.</p>
               ) : (
                  <div className="block-grid">
                     {results.slice(0, limit).map((b) => (
                        <button key={b.id} onClick={() => inspect(b)}>
                           <Swatch version={version} id={b.id} />
                           <span className="grow">
                              {b.name}
                              <small className="ellipsis">{b.id}</small>
                           </span>
                        </button>
                     ))}
                  </div>
               )}
               {results && limit < results.length && (
                  <button className="btn" onClick={() => increase(limit + 60)}>
                     Mostrar más bloques
                  </button>
               )}
            </>
         )}
         {details && (
            <StateDialog block={details} version={version} close={() => inspect(undefined)} />
         )}
      </main>
   );
}
