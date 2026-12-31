import { Upload } from 'lucide-react';
import { useState } from 'react';

import { modelProjectExtension } from '@shared/model-project.ts';
import type { ModelSummary } from '@shared/voxels.ts';

import { message, uploadModelProject } from '@/api/client.ts';
import { Dialog } from '@/components/Controls.tsx';

/** Choose a workshop archive and import its full model family.
 * @param props Dialog actions.
 * @param props.close Dismiss the dialog with no inputs.
 * @param props.saved Receive the newly published model.
 * @returns A file picker with an explicit import action and inline errors.
 */
export function ModelImportDialog({
   close,
   saved,
}: {
   close: () => void;
   saved: (model: ModelSummary) => void;
}) {
   const [file, select] = useState<File>();
   const [busy, pending] = useState(false);
   const [error, fail] = useState('');

   /** Keep the dialog visible while the local service is committing. No inputs.
    * @returns Nothing.
    */
   function dismiss(): void {
      if (!busy) close();
   }

   /** Send the selected project and report the published copy. No inputs.
    * @returns Completion after a successful import or an inline error.
    */
   async function save(): Promise<void> {
      if (!file || busy) return;
      pending(true);
      fail('');
      try {
         saved(await uploadModelProject(file));
      } catch (error) {
         fail(message(error));
      } finally {
         pending(false);
      }
   }

   return (
      <Dialog title="Importar proyecto de taller" close={dismiss}>
         <form
            className="stack"
            onSubmit={(event) => {
               event.preventDefault();
               void save();
            }}
         >
            <label>
               Archivo .bsmodel
               <input
                  type="file"
                  accept={modelProjectExtension}
                  disabled={busy}
                  required
                  onChange={(event) => {
                     select(event.currentTarget.files?.[0]);
                     fail('');
                  }}
               />
            </label>
            <p className="muted">Se añadirá un modelo independiente a la galería.</p>
            {error && (
               <p className="error" role="alert">
                  {error}
               </p>
            )}
            <div className="actions">
               <button type="button" className="btn" disabled={busy} onClick={dismiss}>
                  Cancelar
               </button>
               <button className="btn primary" disabled={!file || busy}>
                  <Upload size={16} /> {busy ? 'Importando…' : 'Importar proyecto'}
               </button>
            </div>
         </form>
      </Dialog>
   );
}
