import { Box, LoaderCircle, PackageOpen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { Project } from '../shared/types.ts';
import { read } from './client.ts';

const cache = new Map<string, string>();
let pending = Promise.resolve();

/** Generate thumbnails on demand with a single GPU queue and bounded cache.
 * @param props Preview source.
 * @param props.project Current library entry.
 * @returns A decorative thumbnail or a readable status.
 */
export function Preview({ project }: { project: Project }) {
   const host = useRef<HTMLDivElement>(null);
   const key = project.id + ':' + project.revision;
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
                  const data = cache.get(key) ?? (await thumbnail(await read(project.id)));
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
   }, [project.id, project.count, key, image]);
   return (
      <div className="preview" ref={host}>
         {!project.count ? (
            <>
               <PackageOpen size={35} />
               Proyecto vacío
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
