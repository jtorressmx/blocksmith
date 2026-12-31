import { ChevronDown, FolderOpen, Plus } from 'lucide-react';
import { useState } from 'react';

import type { ProjectSpace, SpaceDirectory } from '@shared/spaces.ts';
import { message, openSpace, spaces } from '@/api/client.ts';
import { Dialog, Select } from '@/components/Controls.tsx';

/** Format the exact release for players.
 * @param target Catalog identifier.
 * @returns Edition and version.
 */
function label(target: string) {
   return target.replace('fabric:', 'Java Fabric ').replace('bedrock:', 'Bedrock ');
}

/** Show the project switcher shared by builds and the workshop.
 * @param props Page context.
 * @param props.space Active project or legacy library.
 * @returns Header trigger and a project selection or creation dialog.
 */
export function SpacePicker({ space }: { space: ProjectSpace | null }) {
   const [open, show] = useState(false);
   const [directory, setDirectory] = useState<SpaceDirectory>();
   const [creating, create] = useState(false);
   const [selection, select] = useState('');
   const [name, rename] = useState('');
   const [target, choose] = useState('');
   const [assign, setAssign] = useState(true);
   const [busy, save] = useState(false);
   const [error, fail] = useState('');
   /** Load fresh project choices. No inputs.
    * @returns Completion after displaying the list or a retryable error.
    */
   async function load() {
      show(true);
      fail('');
      setDirectory(undefined);
      select(space?.id ?? 'legacy');
      rename('');
      setAssign(true);
      try {
         const data = await spaces();
         setDirectory(data);
         create(!data.spaces.length);
         choose(data.targets[0]);
      } catch (e) {
         fail(message(e));
      }
   }
   /** Validate a selection and navigate. No inputs.
    * @returns Completion after navigation starts or an error is shown.
    */
   async function submit() {
      if (busy || !directory) return;
      const release = directory.targets.find((t) => t === target);
      if (!release) return;
      save(true);
      fail('');
      try {
         await openSpace(
            creating ? { name: name.trim(), target: release } : { id: selection, assign }
         );
      } catch (e) {
         fail(message(e));
         save(false);
      }
   }
   const assigned = directory?.spaces.find((s) => s.id === directory.assigned);
   return (
      <>
         <button
            className="space-picker"
            aria-haspopup="dialog"
            onClick={() => void load()}
            title={space?.name ?? 'Proyectos'}
         >
            <FolderOpen size={18} />
            <span>
               <strong>{space?.name ?? 'Proyectos'}</strong>
               <small>{space ? label(space.target) : 'Biblioteca anterior'}</small>
            </span>
            <ChevronDown size={16} />
         </button>
         {open && (
            <Dialog
               title={creating ? 'Nuevo proyecto' : 'Proyectos'}
               close={() => {
                  if (!busy) show(false);
               }}
            >
               {directory ? (
                  <form
                     className="stack"
                     onSubmit={(event) => {
                        event.preventDefault();
                        void submit();
                     }}
                  >
                     {creating ? (
                        <>
                           <label>
                              Nombre del proyecto
                              <input
                                 required
                                 maxLength={80}
                                 placeholder="Ej. Bosque de cempasúchil"
                                 value={name}
                                 onChange={(e) => rename(e.target.value)}
                              />
                           </label>
                           <label>
                              Versión de Minecraft
                              <Select label="Versión de Minecraft" value={target} change={choose}>
                                 {directory.targets.map((t) => (
                                    <option key={t} value={t}>
                                       {label(t)}
                                    </option>
                                 ))}
                              </Select>
                           </label>
                           <p className="muted">
                              Las construcciones y los modelos compartirán esta versión. Los nuevos
                              agentes trabajarán en este proyecto.
                           </p>
                        </>
                     ) : (
                        <>
                           <label>
                              Proyecto
                              <Select label="Proyecto" value={selection} change={select}>
                                 {directory.spaces.map((s) => (
                                    <option key={s.id} value={s.id}>
                                       {s.name} · {label(s.target)}
                                    </option>
                                 ))}
                                 <option value="legacy">Biblioteca anterior</option>
                              </Select>
                           </label>
                           <p className="muted">
                              Destino de nuevos agentes · {assigned?.name ?? 'Biblioteca anterior'}
                           </p>
                           {directory.assigned !== selection && (
                              <label className="space-assign">
                                 <input
                                    type="checkbox"
                                    checked={assign}
                                    onChange={(e) => setAssign(e.target.checked)}
                                 />
                                 Asignar también a nuevos agentes
                              </label>
                           )}
                        </>
                     )}
                     {error && <p role="alert">{error}</p>}
                     <div className="row space-actions">
                        <button
                           type="button"
                           className="btn"
                           disabled={busy}
                           onClick={() => {
                              create(!creating);
                              fail('');
                           }}
                        >
                           {creating ? (
                              'Ver proyectos'
                           ) : (
                              <>
                                 <Plus size={16} />
                                 Nuevo proyecto
                              </>
                           )}
                        </button>
                        <button
                           className="btn primary"
                           disabled={busy || (creating && !name.trim())}
                        >
                           {creating
                              ? 'Crear proyecto'
                              : assign && selection !== directory.assigned
                                ? 'Abrir y asignar'
                                : 'Abrir proyecto'}
                        </button>
                     </div>
                  </form>
               ) : error ? (
                  <p role="alert">{error}</p>
               ) : (
                  <p role="status">Cargando proyectos…</p>
               )}
            </Dialog>
         )}
      </>
   );
}
