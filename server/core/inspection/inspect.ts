import { box, cellKey, crop, inside } from '../../../shared/map.ts';
import { quantity } from '../../../shared/materials.ts';
import { buildTarget, cellIndex, terrainWidth } from '../../../shared/overworld.ts';
import type { Build, Point } from '../../../shared/types.ts';
import { installations } from '../../game/resources/installations.ts';
import { groundFor } from '../../world/storage.ts';
import { inspectBuild, recordInspection } from '../editing/edit.ts';
import { bounds } from '../geometry.ts';
import { Grid } from '../grid.ts';
import { UserError } from '../limits.ts';
import { findZone, resolvePoint } from '../editing/map-schema.ts';
import { flatSpans } from './review.ts';
import { reviewSupport } from './support.ts';

/** Sample terrain heights after excavation and before construction.
 * @param build Current draft or saved project with absolute world coordinates.
 * @returns A sparse height map including water and foliage, absent on flat projects.
 */
function profile(build: Build) {
   const ground = groundFor(build);
   if (!ground || !build.world) return;
   const { x, z } = build.world;
   const width = terrainWidth(build.world);
   const step = 8;
   const rows: (number | null)[][] = [];
   for (let south = 0; south < width; south += step) {
      const row: (number | null)[] = [];
      for (let east = 0; east < width; east += step) {
         let y = 319;
         while (y >= -64 && !ground.at(x + east, y, z + south)) y--;
         row.push(y < -64 ? null : y);
      }
      rows.push(row);
   }
   return {
      targetXZ: buildTarget(build.world),
      from: [x, -64, z],
      to: [x + width - 1, 319, z + width - 1],
      step,
      topYByZThenX: rows,
      excavatedCount: ground.excavated.size,
   };
}

/** Inspect exact terrain columns without mistaking a roof or a foundation for terrain.
 * @param id Project UUID.
 * @param columns Absolute X,Z pairs, defaulting to the requested build site.
 * @param previewId Optional provisional revision to inspect.
 * @param original Ignore preview excavations when true.
 * @param throughY Highest terrain layer to consider, inclusive.
 * @returns Ordered top cells and first non-fluid, non-aquatic-plant cells beneath them.
 */
export function terrainColumns(
   id: string,
   columns?: [number, number][],
   previewId?: string,
   original = false,
   throughY = 319
) {
   const build = inspectBuild(id, previewId);
   const { world, revision } = build;
   const ground = groundFor(original ? { id, world, version: build.version } : build);
   if (!world || !ground) throw new UserError('El proyecto no tiene un fragmento de terreno.');
   const targetXZ = buildTarget(world);
   const samples = (columns ?? [targetXZ]).map(([x, z]) => {
      if (cellIndex(world, x, throughY, z) < 0)
         throw new UserError('La columna X ' + x + ', Z ' + z + ' queda fuera del terreno.');
      let top;
      for (let y = throughY; y >= -64; y--) {
         const state = ground.at(x, y, z, 'region');
         if (!state) continue;
         top ??= { y, state };
         if (
            !/^minecraft:(?:(?:flowing_)?(?:water|lava)|kelp|kelp_plant|seagrass|tall_seagrass|bubble_column)(?:\[|\+|$)/.test(
               state
            )
         )
            return { x, z, top, bed: { y, state }, depth: top.y - y };
      }
      return { x, z, top: top ?? null, bed: null, depth: null };
   });
   return { revision, previewId, targetXZ, original, throughY, samples };
}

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
   const {
      blocks,
      palette,
      entities = [],
      map,
      workshop,
      ...details
   } = zone ? crop(build, zone) : build;
   delete details.agentPlaces;
   delete details.excavated;
   const counts = new Uint32Array(palette.length);
   const heights = offset === 0 ? new Set<number>() : undefined;
   for (const [, y, , index] of blocks) {
      counts[index]++;
      heights?.add(y);
   }
   const materials = palette
      .map((state, i) => {
         const asset = workshop?.[state.split('[')[0]];
         return {
            state,
            count: counts[i],
            items: counts[i] * quantity(state),
            ...(asset && { name: asset.name, model: asset.model }),
         };
      })
      .sort((a, b) => b.count - a.count);
   return {
      ...details,
      terrain: !zone && !offset && build.world ? profile(build) : undefined,
      zone,
      map: map && { zones: map.zones.length, points: map.points.length },
      previewId,
      entities,
      support:
         !zone && installations().some((client) => client.id === details.version)
            ? reviewSupport(details.version, build)
            : undefined,
      min: zone && !blocks.length ? zone.from : bounds(blocks).min,
      occupiedY: heights && heights.size <= 384 ? [...heights].sort((a, b) => a - b) : undefined,
      occupiedLayerCount: heights?.size,
      flatSpans: offset === 0 ? flatSpans({ blocks, palette }) : undefined,
      states: materials.length,
      materials: materials.slice(offset, offset + 100),
      nextOffset: offset + 100 < materials.length ? offset + 100 : undefined,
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
 * @param layer Combined view, authored geometry, exposed base or untouched original terrain.
 * @returns Up to 512 placements with the model first, or labeled probes including air.
 */
export function region(
   id: string,
   from: Point | undefined,
   to: Point | undefined,
   offset: number | undefined,
   previewId?: string,
   zone?: string,
   positions?: (Point | string)[],
   layer: 'scene' | 'model' | 'terrain' | 'original' = 'scene'
) {
   const build = inspectBuild(id, previewId);
   const { revision, layers, map, world } = build;
   const baseOnly = layer === 'terrain' || layer === 'original';
   if (baseOnly && !world) throw new UserError('El proyecto no tiene un fragmento de terreno.');
   const blocks = baseOnly ? [] : build.blocks;
   const palette = baseOnly ? [] : build.palette;
   const ground =
      layer === 'model'
         ? undefined
         : groundFor(layer === 'original' ? { id, world, version: build.version } : build);
   if (positions) {
      if (zone !== undefined || from || to || offset !== undefined)
         throw new UserError('Usa positions sin zona, esquinas ni offset.');
      const points = positions.map((stop) => resolvePoint(map, stop));
      const states = new Map<number, string | undefined>(
         points.map((at) => [cellKey(...at), undefined])
      );
      for (const [x, y, z, index] of blocks) {
         const key = cellKey(x, y, z);
         if (states.has(key)) states.set(key, palette[index]);
      }
      const cells = points.map((at) => {
         const block = states.get(cellKey(...at));
         const base = ground?.at(...at, 'probe');
         const source = block
            ? 'model'
            : base
              ? 'terrain'
              : world && ground && cellIndex(world, ...at) < 0
                ? 'outside'
                : 'empty';
         return { at, state: block ?? base ?? 'air', ...(world && { source }) };
      });
      return { revision, previewId, layers, layer, cells };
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
   const modelCount = world ? page.length : undefined;
   const keys = palette.slice();
   if (world && ground) {
      const width = terrainWidth(world);
      const occupied = new Set(blocks.map(([x, y, z]) => cellKey(x, y, z)));
      const ids = new Map<string, number>();
      for (let y = Math.max(-64, area.y0); y <= Math.min(319, area.y1); y++)
         for (let z = Math.max(world.z, area.z0); z <= Math.min(world.z + width - 1, area.z1); z++)
            for (
               let x = Math.max(world.x, area.x0);
               x <= Math.min(world.x + width - 1, area.x1);
               x++
            ) {
               const state = ground.at(x, y, z, 'region');
               if (!state || occupied.has(cellKey(x, y, z))) continue;
               if (total >= offset && page.length < 512) {
                  const index = ids.get(state) ?? keys.push(state) - 1;
                  ids.set(state, index);
                  page.push([x, y, z, index]);
               }
               total++;
            }
   }
   const selection = new Grid({ palette: keys, blocks: page }).compact();
   if (!baseOnly && previewId && !offset && total === page.length)
      recordInspection(previewId, area, false);
   return {
      revision,
      previewId,
      layers,
      layer,
      total,
      modelCount,
      ...selection,
      nextOffset: offset + page.length < total ? offset + page.length : undefined,
   };
}
