import { Box, LoaderCircle, PackageOpen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { Project } from '../shared/types.ts';
import type { DisplayMode } from './scene/display.ts';
import { projectThumbnail } from './thumbnails.ts';

/** Display a project image while its gallery card is mounted.
 * @param props Preview source.
 * @param props.project Current library entry.
 * @param props.display Lighting mode used to render and cache the thumbnail.
 * @returns A decorative thumbnail or a readable status.
 */
export function Preview({ project, display }: { project: Project; display: DisplayMode }) {
   const host = useRef<HTMLDivElement>(null);
   const [image, set] = useState<string>();
   const [repair, setRepair] = useState(false);
   useEffect(() => {
      const node = host.current;
      if (!node || !project.count) return;
      let url: string | undefined;
      const controller = new AbortController();
      const { signal } = controller;
      const observer = new IntersectionObserver(
         (entries) => {
            if (!entries[0].isIntersecting) return;
            observer.disconnect();
            void projectThumbnail(project.id, project.snapshot, display, signal, repair)
               .then((png) => {
                  if (signal.aborted) return;
                  url = URL.createObjectURL(png);
                  set(url);
               })
               .catch(() => {
                  if (!signal.aborted) set('');
               });
         },
         { rootMargin: '140px' }
      );
      observer.observe(node);
      return () => {
         controller.abort();
         observer.disconnect();
         if (url) URL.revokeObjectURL(url);
      };
   }, [project.id, project.snapshot, project.count, display, repair]);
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
            <img
               alt=""
               src={image}
               onError={() => {
                  set(repair ? '' : undefined);
                  setRepair(true);
               }}
            />
         ) : (
            <>
               <Box size={28} />
               Vista previa no disponible
            </>
         )}
      </div>
   );
}
