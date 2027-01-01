import { Box, Boxes, FolderOpen } from 'lucide-react';
import type { LibraryProject } from '@shared/api.ts';
import { terrainChunks } from '@shared/overworld.ts';
import type { ProjectSpace } from '@shared/spaces.ts';
import { versionLabel } from '@shared/versions.ts';
import type { ModelSummary } from '@shared/voxels.ts';
import { spaceLink } from '@/api/client.ts';
import { number, projectLink, type Workspace } from '@/app/workspace.ts';
import type { ModelLibrary } from '@shared/model-libraries.ts';
import { ModelIcon, ModelActions } from '@/workshop/ModelCard.tsx';
import { Preview } from './Preview.tsx';

/** Describe the main contents of a workshop family, including active previews.
 * @param item Published model or provisional activity.
 * @returns Compact status or available media counts.
 */
function modelDetail(item: ModelSummary) {
   if (item.temporary) return 'En creación';
   if (item.activity) return 'En edición';
   const media = [
      [item.animationCount, 'animación', 'animaciones'],
      [item.soundCount, 'sonido', 'sonidos'],
      [item.effectCount, 'efecto', 'efectos'],
   ] as const;
   return (
      media
         .flatMap(([count, one, many]) =>
            count ? [number(count) + ' ' + (count === 1 ? one : many)] : []
         )
         .join(' · ') || (item.stage === 'sketch' ? 'Boceto' : 'Terminado')
   );
}

export type ContentEntry = (
   { type: 'build'; item: LibraryProject } | { type: 'model'; item: ModelSummary }
) & { space?: ProjectSpace | null };

/** Render links and thumbnails in the workspace that owns each item.
 * @param props Gallery context.
 * @param props.entries Filtered and sorted items with optional ownership labels.
 * @param props.app Preview and display settings.
 * @param props.groupId Open library to restore after viewing a model.
 * @param props.libraries Supply only inside the owning project to enable editing.
 * @param props.label Accessible section name.
 * @returns Responsive cards with scoped links, or activity-only previews for drafts.
 */
export function ContentGrid({
   entries,
   app,
   label,
   libraries,
   groupId,
}: {
   groupId?: string;
   libraries?: ModelLibrary[];
   entries: ContentEntry[];
   app: Workspace;
   label: string;
}) {
   return (
      <ul className="workspace-grid" aria-label={label}>
         {entries.map((entry) => {
            const build = entry.type === 'build' ? entry.item : undefined;
            const item = entry.item;
            const chunks = terrainChunks(build?.world);
            const detail =
               entry.type === 'model'
                  ? modelDetail(entry.item)
                  : !entry.item.count && chunks
                    ? number(chunks) + (chunks === 1 ? ' chunk' : ' chunks')
                    : number(entry.item.count) + (entry.item.count === 1 ? ' bloque' : ' bloques');
            const path =
               entry.type === 'build'
                  ? projectLink(entry.item.id)
                  : entry.item.temporary
                    ? undefined
                    : '#modelos/' + entry.item.id + (groupId ? '/' + groupId : '');
            const workspace = entry.space?.id;
            const href = workspace && path ? spaceLink(workspace, path.slice(1)) : path;
            const Element = href ? 'a' : 'div';
            return (
               <li className="card" key={(workspace ?? 'legacy') + entry.type + item.id}>
                  <Element href={href} className="workspace-tile" title={item.name}>
                     <div className="cover">
                        {entry.type === 'build' ? (
                           <Preview
                              key={entry.item.snapshot + ':' + chunks + ':' + app.renderMode}
                              workspace={workspace}
                              project={entry.item}
                              display={app.renderMode}
                           />
                        ) : (
                           <div className="preview workspace-model">
                              <ModelIcon
                                 workspace={workspace}
                                 key={entry.item.revision}
                                 item={entry.item}
                              />
                           </div>
                        )}
                     </div>
                     <div className="tile-caption">
                        <h3>{item.name}</h3>
                        {entry.space !== undefined && (
                           <span
                              className="owner ellipsis"
                              title={entry.space?.name ?? 'Sin proyecto'}
                           >
                              <FolderOpen size={14} />
                              {entry.space?.name ?? 'Sin proyecto'}
                              {build && ' · ' + versionLabel(build.version)}
                           </span>
                        )}
                        <p>
                           {build ? <Boxes size={16} /> : <Box size={16} />}
                           {build ? (build.world ? 'Mundo' : 'Construcción') : 'Modelo 3D'}
                           <span aria-hidden="true">·</span>
                           {detail}
                        </p>
                     </div>
                  </Element>
                  {libraries && entry.type === 'model' && !entry.item.temporary && (
                     <ModelActions
                        key={entry.item.revision}
                        item={entry.item}
                        app={app}
                        libraries={libraries}
                     />
                  )}
               </li>
            );
         })}
      </ul>
   );
}
