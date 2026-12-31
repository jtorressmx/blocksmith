import { Box } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { Build } from '@shared/types.ts';
import './swatch.css';

/** Display a shaded block preview when its label becomes visible.
 * @param props Block selection.
 * @param props.build Project supplying the model palette.
 * @param props.state Namespaced block or exact state.
 * @returns A decorative isometric image or neutral symbol for unavailable models.
 */
export function Swatch({ build, state }: { build: Build; state: string }) {
   const host = useRef<HTMLSpanElement>(null);
   const [preview, setPreview] = useState<{ state: string; image: string }>();
   useEffect(() => {
      const node = host.current;
      if (!node) return;
      let active = true;
      const observer = new IntersectionObserver(([entry]) => {
         if (!entry.isIntersecting || !active) return;
         observer.disconnect();
         void import('@/scene/rendering/blockPreview.ts')
            .then(({ blockPreview }) => (active ? blockPreview(build, state) : ''))
            .catch(() => '')
            .then((image) => {
               if (active) setPreview({ state, image });
            });
      });
      observer.observe(node);
      return () => {
         active = false;
         observer.disconnect();
      };
   }, [build, state]);
   const image = preview?.state === state ? preview.image : undefined;
   return (
      <span className="swatch" ref={host} aria-hidden="true">
         {image ? <img alt="" src={image} /> : image === '' && <Box size={24} />}
      </span>
   );
}
