import type { z } from 'zod';

import { emptyMap } from '../../shared/map.ts';
import type { ProjectMap } from '../../shared/types.ts';
import { save } from './history.ts';
import { UserError } from './limits.ts';
import { type mapChanges, mapHeightWarnings, parseMap } from './map-schema.ts';
import { stored } from './queries.ts';

/** Merge complete place definitions by ID while keeping the original construction order.
 * @param map Current navigation file.
 * @param changes Batch of additions, replacements and deletions.
 * @param changes.zones Complete definitions for the zones being added or replaced.
 * @param changes.points Complete definitions for the points being added or replaced.
 * @param changes.remove Existing IDs to delete.
 * @returns A candidate file without modifying the current snapshot.
 */
function merge(
   map: ProjectMap,
   { zones = [], points = [], remove = [] }: z.infer<typeof mapChanges>
) {
   const ids = [...zones, ...points].map(({ id }) => id).concat(remove);
   if (!ids.length || new Set(ids).size !== ids.length)
      throw new UserError('Indica al menos un cambio y usa cada identificador una sola vez.');
   const areas = new Map(map.zones.map((entry) => [entry.id, entry]));
   const pins = new Map(map.points.map((entry) => [entry.id, entry]));
   for (const key of remove) {
      if (!areas.delete(key) && !pins.delete(key))
         throw new UserError('No existe el lugar que quieres eliminar. Consulta get_map.');
   }
   for (const zone of zones) areas.set(zone.id, zone);
   for (const point of points) pins.set(point.id, point);
   return { ...map, zones: [...areas.values()], points: [...pins.values()] };
}

/** Publish one map revision while retaining authored states, entities and guide progress.
 * @param id Target project identifier.
 * @param revision Last observed project revision.
 * @param source A complete map file or an incremental MCP batch.
 * @param source.file Untrusted file contents when replacing the map.
 * @param source.replaceExisting Whether replacement of existing places was authorized.
 * @param source.changes Validated definitions to merge when patching the map.
 * @param dryRun Validate and report changes without saving.
 * @returns Save status, project metadata, counts, replacement impact and height warnings.
 */
export function editMap(
   id: string,
   revision: number,
   source: { file: unknown; replaceExisting: boolean } | { changes: z.infer<typeof mapChanges> },
   dryRun = false
) {
   const {
      palette,
      blocks,
      inputs,
      layers,
      entities,
      guideRevision,
      map: current = emptyMap,
      ...info
   } = stored(id);
   if (info.revision !== revision)
      throw new UserError('El proyecto cambió. Vuelve a abrir el mapa antes de guardar.');
   const map = parseMap('file' in source ? source.file : merge(current, source.changes));
   const changed = JSON.stringify(current) !== JSON.stringify(map);
   const replacement =
      'file' in source && changed && (current.zones.length || current.points.length)
         ? { zones: current.zones.length, points: current.points.length }
         : undefined;
   if (!dryRun && replacement && 'file' in source && !source.replaceExisting)
      throw new UserError(
         'El proyecto ya tiene lugares. Confirma con el usuario antes de usar replaceExisting. Para cambios parciales usa edit_map.'
      );
   const saved = !dryRun && changed;
   const project = saved
      ? save(id, revision, {
           palette,
           blocks,
           inputs,
           layers,
           entities,
           map,
           guideRevision: guideRevision ?? info.snapshot,
        })
      : info;
   return {
      saved,
      changed,
      replacement,
      heightWarnings: mapHeightWarnings(map, layers),
      project: { ...project, layers },
      zones: map.zones.length,
      points: map.points.length,
   };
}
