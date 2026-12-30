import { Box, Copy } from 'lucide-react';
import { useState } from 'react';

import { modelStyles, type ModelSummary } from '../shared/voxels.ts';
import type { Workspace } from './workspace.ts';

/** Display a revision-specific thumbnail or a placeholder when unavailable.
 * @param props Gallery data.
 * @param props.item Published model to illustrate.
 * @returns A decorative image for a named link or selection row.
 */
export function ModelIcon({ item }: { item: ModelSummary }) {
   const [failed, fail] = useState(false);
   const query = new URLSearchParams({ id: item.id, revision: String(item.revision) });
   return failed ? (
      <Box size={32} />
   ) : (
      <img loading="lazy" alt="" src={'/api/voxel-cover?' + query} onError={() => fail(true)} />
   );
}

/** Keep opening a model and copying its ID independently accessible.
 * @param props Gallery data and clipboard action.
 * @param props.item Summary of a single publication.
 * @param props.copy Copy with feedback and manual fallback.
 * @returns A thumbnail link and a copy button.
 */
export function ModelCard({ item, copy }: { item: ModelSummary; copy: Workspace['copyId'] }) {
   const label = item.name + ' · ' + modelStyles[item.style ?? 'free'];
   const action = 'Copiar ID de ' + label;
   return (
      <article className="card model-card">
         <div className="cover">
            <a className="preview" href={'#modelos/' + item.id} title={label} aria-label={label}>
               <ModelIcon item={item} />
            </a>
            <button
               className="model-copy"
               title={action}
               aria-label={action}
               onClick={() => void copy(item.id)}
            >
               <Copy size={16} />
            </button>
         </div>
      </article>
   );
}
