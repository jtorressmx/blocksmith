import type { z } from 'zod';

import { emptyMap } from '../../../shared/map.ts';
import type { ProjectMap } from '../../../shared/types.ts';
import { save } from '../projects/history.ts';
import { UserError } from '../limits.ts';
import { type mapChanges, mapHeightWarnings, parseMap } from './map-schema.ts';
import { stored } from '../projects/queries.ts';

/** Preserve place creators across updates and prevent local edits to MCP creations.
 * @param next Validated replacement with unique IDs.
 * @param author Trusted caller that will own newly created places.
 * @param current Previously saved places, empty on project creation.
 * @param protectedIds IDs introduced by MCP in the previous snapshot.
 * @returns Surviving and newly created MCP place IDs in map order.
 */
export function agentPlaceIds(
   next: ProjectMap,
   author: 'app' | 'mcp',
   current: ProjectMap = emptyMap,
   protectedIds: string[] = []
) {
   const previous = new Map(
      [...current.zones, ...current.points].map((place) => [place.id, place])
   );
   const places = new Map([...next.zones, ...next.points].map((place) => [place.id, place]));
   const locked = new Set(protectedIds);
   if (author === 'app') {
      for (const id of locked) {
         if (JSON.stringify(previous.get(id)) !== JSON.stringify(places.get(id)))
            throw new UserError(
               'Solo tu agente puede modificar los lugares que creó. Para eliminar uno, usa Zonas y puntos.'
            );
      }
   }
   return [...places.keys()].filter(
      (id) => locked.has(id) || (author === 'mcp' && !previous.has(id))
   );
}

/** Merge place definitions and coordinate-only moves while keeping the original order.
 * @param map Current navigation file.
 * @param changes Batch of additions, replacements and deletions.
 * @param changes.zones Complete definitions for the zones being added or replaced.
 * @param changes.points New or replacement points, or existing IDs with coordinates only.
 * @param changes.remove Existing IDs to delete.
 * @returns A candidate file without modifying the current snapshot.
 */
export function mergePlaces(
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
   for (const { id, at, name, note } of points) {
      if (name !== undefined) {
         pins.set(id, { id, name, note, at });
         continue;
      }
      const previous = pins.get(id);
      if (!previous || note !== undefined)
         throw new UserError(
            'Para crear un punto o cambiar su nota, incluye el nombre. Para moverlo, usa solo el ID existente y la posición.'
         );
      pins.set(id, { ...previous, at });
   }
   return { ...map, zones: [...areas.values()], points: [...pins.values()] };
}

/** Publish one map revision while retaining authored states, entities and guide progress.
 * @param id Target project identifier.
 * @param revision Last observed project revision.
 * @param source A complete map file, a single confirmed removal or an incremental MCP batch.
 * @param source.remove ID explicitly selected for deletion in the app.
 * @param source.file Untrusted file contents when replacing the map.
 * @param source.author Trusted origin of a full file import. Incremental batches always use MCP.
 * @param source.replaceExisting Whether replacement of existing places was authorized.
 * @param source.changes Validated definitions to merge when patching the map.
 * @param dryRun Validate and report changes without saving.
 * @returns Save status, project metadata, counts, replacement impact and height warnings.
 */
export function editMap(
   id: string,
   revision: number,
   source:
      | { file: unknown; replaceExisting: boolean; author: 'app' | 'mcp' }
      | { remove: string }
      | { changes: z.infer<typeof mapChanges> },
   dryRun = false
) {
   const {
      palette,
      blocks,
      inputs,
      layers,
      entities,
      workshop,
      guideRevision,
      excavated,
      map: current = emptyMap,
      agentPlaces,
      ...info
   } = stored(id);
   if (info.revision !== revision)
      throw new UserError('El proyecto cambió. Vuelve a abrir el mapa antes de guardar.');
   const map = parseMap(
      'file' in source
         ? source.file
         : mergePlaces(current, 'remove' in source ? { remove: [source.remove] } : source.changes)
   );
   const creators = agentPlaceIds(
      map,
      'file' in source ? source.author : 'remove' in source ? 'app' : 'mcp',
      current,
      'remove' in source ? agentPlaces?.filter((id) => id !== source.remove) : agentPlaces
   );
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
           workshop,
           map,
           excavated,
           agentPlaces: creators,
           builtWithMcp: info.builtWithMcp,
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
