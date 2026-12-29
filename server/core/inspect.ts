import { box, cellKey, crop, inside } from '../../shared/map.ts';
import { quantity } from '../../shared/materials.ts';
import type { Point } from '../../shared/types.ts';
import { installations } from '../game/installations.ts';
import { inspectBuild, recordInspection } from './edit.ts';
import { bounds } from './geometry.ts';
import { Grid } from './grid.ts';
import { UserError } from './limits.ts';
import { findZone, resolvePoint } from './map-schema.ts';
import { flatSpans } from './review.ts';
import { reviewSupport } from './support.ts';

/**
 * Count exact block states and return a compact overview without local authorship.
 * @param id Project identifier.
 * @param offset First state in descending frequency order.
 * @param previewId Optional identifier of the draft to inspect.
 * @param zoneId Optional ID to scope quantities and bounds to a saved zone.
 * @returns Occupied bounds or the empty zone's origin, layer reference and paged material counts.
 */
export function inspect(id: string, offset: number, previewId?: string, zoneId?: string) {
   const build = inspectBuild(id, previewId);
   const zone = zoneId === undefined ? undefined : findZone(build.map, zoneId);
   const { blocks, palette, entities = [], map, ...details } = zone ? crop(build, zone) : build;
   delete details.agentPlaces;
   const counts = new Uint32Array(palette.length);
   const heights = offset === 0 ? new Set<number>() : undefined;
   for (const [, y, , index] of blocks) {
      counts[index]++;
      heights?.add(y);
   }
   const materials = palette
      .map((state, i) => ({ state, count: counts[i], items: counts[i] * quantity(state) }))
      .sort((a, b) => b.count - a.count);
   return {
      ...details,
      zone,
      map: map && { zones: map.zones.length, points: map.points.length },
      previewId,
      entities,
      support:
         !zone && installations().some((client) => client.id === details.version)
            ? reviewSupport(details.version, { blocks, palette, layers: details.layers })
            : undefined,
      min: zone && !blocks.length ? zone.from : bounds(blocks).min,
      occupiedY: heights && heights.size <= 384 ? [...heights].sort((a, b) => a - b) : undefined,
      occupiedLayerCount: heights?.size,
      flatSpans: offset === 0 ? flatSpans({ blocks, palette }) : undefined,
      states: materials.length,
      materials: materials.slice(offset, offset + 100),
   };
}

/**
 * Read one page of a box or probe exact cells without crediting them as area inspections.
 * @param id Project identifier.
 * @param from First selection corner unless using a zone.
 * @param to Opposite selection corner unless using a zone.
 * @param offset Number of matching cells already fetched for a box.
 * @param previewId Optional identifier of the draft to inspect.
 * @param zone Optional zone ID instead of explicit corners.
 * @param positions Absolute coordinates or map point IDs instead of a box.
 * @returns Up to 512 occupied placements or ordered probes including air, with layer and revision context.
 */
export function region(
   id: string,
   from: Point | undefined,
   to: Point | undefined,
   offset: number | undefined,
   previewId?: string,
   zone?: string,
   positions?: (Point | string)[]
) {
   const { revision, layers, blocks, palette, map } = inspectBuild(id, previewId);
   if (positions) {
      if (zone !== undefined || from || to || offset !== undefined)
         throw new UserError('Usa positions sin zona, esquinas ni offset.');
      const points = positions.map((stop) => resolvePoint(map, stop));
      const states = new Map(points.map((at) => [cellKey(...at), 'air']));
      for (const [x, y, z, index] of blocks) {
         const key = cellKey(x, y, z);
         if (states.has(key)) states.set(key, palette[index]);
      }
      const cells = points.map((at) => ({ at, state: states.get(cellKey(...at)) }));
      return { revision, previewId, layers, cells };
   }
   offset ??= 0;
   if (zone !== undefined && !from && !to) {
      ({ from, to } = findZone(map, zone));
   } else if (!from || !to || zone !== undefined) {
      throw new UserError('Indica una zona o las dos esquinas de la selección.');
   }
   const area = box(from, to);
   const page: typeof blocks = [];
   let total = 0;
   for (const block of blocks) {
      const [x, y, z] = block;
      if (!inside(area, x, y, z)) continue;
      if (total >= offset && page.length < 512) page.push(block);
      total++;
   }
   const selection = new Grid({ palette, blocks: page }).compact();
   if (previewId && !offset && total === page.length) recordInspection(previewId, area, false);
   return { revision, previewId, layers, total, ...selection };
}
