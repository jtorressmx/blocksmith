import { Box, LoaderCircle, PackageOpen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { Project } from '../shared/types.ts';
import { read } from './client.ts';
import type { DisplayMode } from './scene/display.ts';

const cache = new Map<string, string>();
let pending = Promise.resolve();

/** Generate thumbnails on demand with a single GPU queue and bounded cache.
 * @param props Preview source.
 * @param props.project Current library entry.
 * @param props.display Lighting mode used to render and cache the thumbnail.
 * @returns A decorative thumbnail or a readable status.
 */
export function Preview({ project, display }: { project: Project; display: DisplayMode }) {
   const host = useRef<HTMLDivElement>(null);
   const key = project.id + ':' + project.snapshot + ':' + display;
   const [image, set] = useState(() => cache.get(key));
   useEffect(() => {
      const node = host.current;
      if (!node || !project.count || image !== undefined) return;
      let active = true;
      const observer = new IntersectionObserver(
         (entries) => {
            if (!entries[0].isIntersecting) return;
            observer.disconnect();
            pending = pending
               .then(async () => {
                  if (!active) return;
                  const { thumbnail } = await import('./scene/preview.ts');
                  const data = cache.get(key) ?? (await thumbnail(await read(project.id), display));
                  if (cache.size >= 42) {
                     const first = cache.keys().next().value;
                     if (first) cache.delete(first);
                  }
                  cache.set(key, data);
                  if (active) set(data);
               })
               .catch(() => {
                  if (active) set('');
               });
         },
         { rootMargin: '140px' }
      );
      observer.observe(node);
      return () => {
         active = false;
         observer.disconnect();
      };
   }, [project.id, project.count, key, display, image]);
   return (
      <div className="preview" data-display={display} ref={host}>
         {!project.count ? (
            <>
               <PackageOpen className="construction-icon" size={35} aria-hidden="true" />
               <span>En construcción</span>
            </>
         ) : image === undefined ? (
            <LoaderCircle className="spin" />
         ) : image ? (
            <img alt="" src={image} />
         ) : (
            <>
               <Box size={28} />
               Vista previa no disponible
            </>
         )}
      </div>
   );
}
