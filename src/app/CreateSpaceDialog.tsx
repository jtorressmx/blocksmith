import { useState } from 'react';

import type { SpaceTarget } from '@shared/spaces.ts';
import { message, openSpace } from '@/api/client.ts';
import { Dialog, Select } from '@/components/Controls.tsx';

/** Format a supported release for project controls.
 * @param target Exact catalog identifier.
 * @returns Edition, loader and game version.
 */
export function releaseLabel(target: SpaceTarget) {
   return target.replace('fabric:', 'Java Fabric ').replace('bedrock:', 'Bedrock ');
}

/** Create a project from the catalog on the projects page.
 * @param props Dialog context.
 * @param props.targets Current catalog identifiers.
 * @param props.close Dismiss this form without arguments.
 * @returns Name and release fields with inline feedback.
 */
export function CreateSpaceDialog({
   targets,
   close,
}: {
   targets: SpaceTarget[];
   close: () => void;
}) {
   const [name, rename] = useState('');
   const [target, choose] = useState<string>(targets[0]);
   const [busy, save] = useState(false);
   const [error, fail] = useState('');
   /** Create and open the selected release. No inputs.
    * @returns Completion after navigation starts or the error is shown.
    */
   async function submit() {
      const release = targets.find((t) => t === target);
      if (busy || !release || !name.trim()) return;
      save(true);
      fail('');
      try {
         await openSpace({ name: name.trim(), target: release });
      } catch (e) {
         fail(message(e));
         save(false);
      }
   }
   return (
      <Dialog
         title="Nuevo proyecto"
         close={() => {
            if (!busy) close();
         }}
      >
         <form
            className="stack"
            onSubmit={(event) => {
               event.preventDefault();
               void submit();
            }}
         >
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
                  {targets.map((t) => (
                     <option key={t} value={t}>
                        {releaseLabel(t)}
                     </option>
                  ))}
               </Select>
            </label>
            <p className="muted">
               Las construcciones y los modelos compartirán esta versión. Los nuevos agentes
               trabajarán en este proyecto.
            </p>
            {error && (
               <p className="error" role="alert">
                  {error}
               </p>
            )}
            <div className="actions">
               <button className="btn" type="button" disabled={busy} onClick={close}>
                  Cancelar
               </button>
               <button className="btn primary" disabled={busy || !name.trim()}>
                  {busy ? 'Creando…' : 'Crear proyecto'}
               </button>
            </div>
         </form>
      </Dialog>
   );
}
