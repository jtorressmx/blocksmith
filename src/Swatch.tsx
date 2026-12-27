import { Box } from 'lucide-react';
import { useState } from 'react';

import './swatch.css';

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
