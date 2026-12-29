import { Box, Boxes, LoaderCircle, Radio } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { LibraryProject } from '../shared/api.ts';
import type { DisplayMode } from './scene/display.ts';
import { projectThumbnail } from './thumbnails.ts';
import { constructionStatus } from './workspace.ts';

/** Display a project image while its gallery card is mounted.
 * @param props Preview source.
 * @param props.project Current library entry and advertised MCP activity.
 * @param props.display Lighting mode used to render and cache the thumbnail.
 * @returns A decorative thumbnail or a readable status.
 */
export function Preview({ project, display }: { project: LibraryProject; display: DisplayMode }) {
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
   const status = constructionStatus(project.mcpStatus);
   return (
      <div className="preview" data-display={display} ref={host}>
         {!project.count ? (
            <div className="construction" role="status" aria-atomic="true">
               <Boxes size={36} aria-hidden="true" />
               <strong>{status.title}</strong>
               <span>{status.detail}</span>
            </div>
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
         {!!project.count && project.mcpStatus === 'drafting' && (
            <span className="draft-status" role="status" title={status.title}>
               <Radio size={16} aria-hidden="true" />
               <span>
                  <span>Construyendo con </span>MCP
               </span>
            </span>
         )}
      </div>
   );
}
