import { Box, Boxes, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { LibraryProject } from '@shared/api.ts';
import { terrainChunks } from '@shared/overworld.ts';
import { ActivityBadge } from '@/viewer/LiveControls.tsx';
import type { DisplayMode } from '@/scene/display.ts';
import { projectThumbnail } from './thumbnails.ts';
import { constructionStatus } from '@/app/workspace.ts';

/** Display a project image while its gallery card is mounted.
 * @param props Preview source.
 * @param props.project Current library entry and advertised MCP activity.
 * @param props.display Lighting mode used to render and cache the thumbnail.
 * @param props.workspace Directory project for a cross-project thumbnail.
 * @returns A thumbnail, an empty project notice or the current session status.
 */
export function Preview({
   project,
   display,
   workspace,
}: {
   project: LibraryProject;
   display: DisplayMode;
   workspace?: string;
}) {
   const host = useRef<HTMLDivElement>(null);
   const chunks = terrainChunks(project.world);
   const [image, set] = useState<string>();
   const [repair, setRepair] = useState(false);
   useEffect(() => {
      const node = host.current;
      if (!node || (!project.count && !chunks)) return;
      let url: string | undefined;
      const controller = new AbortController();
      const { signal } = controller;
      const observer = new IntersectionObserver(
         (entries) => {
            if (!entries[0].isIntersecting) return;
            observer.disconnect();
            void projectThumbnail(
               project.id,
               project.snapshot,
               chunks,
               display,
               signal,
               repair,
               workspace
            )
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
   }, [project.id, project.snapshot, project.count, chunks, display, repair, workspace]);
   const status = constructionStatus(project.mcpStatus);
   const StatusIcon = project.mcpStatus ? Boxes : Box;
   return (
      <div className="preview" data-display={display} ref={host}>
         {!project.count && !project.world ? (
            <div className="construction" role="status" aria-atomic="true">
               <StatusIcon size={36} aria-hidden="true" />
               <strong>{status.title}</strong>
               {status.detail && <span>{status.detail}</span>}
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
         {!!project.count && status.working && <ActivityBadge detail={status.detail} />}
      </div>
   );
}
