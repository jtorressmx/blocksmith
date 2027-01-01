import { compareVersions, validateStrict } from 'compare-versions';

import type { Build, Corners, Point, ProjectMap, Zone } from './types.ts';

export const MIN_COORD = -32_768;
export const MAX_COORD = 32_767;
export const MAX_WAYPOINTS = 256;
export const emptyMap: ProjectMap = { format: 'blocksmith.map', version: 1, zones: [], points: [] };
const minimumRelease = '2.1.0';

/** Validate one exact Blocksmith release, excluding ranges and wildcards.
 * @param value Untrusted minimum version from a map or snapshot.
 * @returns Whether the value is a bounded semantic version.
 */
export function isAppVersion(value: unknown): value is string {
   return typeof value === 'string' && value.length <= 80 && validateStrict(value);
}

/** Check a file's release requirement before interpreting its format or modifying a project.
 * @param file Untrusted JSON input, possibly a legacy file without a minimum.
 * @param release Installed Blocksmith release.
 * @returns The declared minimum when present, or a user-facing compatibility error.
 */
export function mapRequirement(file: unknown, release: string) {
   if (!file || typeof file !== 'object' || !('minAppVersion' in file)) return {};
   const { minAppVersion } = file;
   if (!isAppVersion(minAppVersion))
      return {
         error: `Indica una versión válida de Blocksmith en «minAppVersion», por ejemplo ${minimumRelease}.`,
      };
   if (compareVersions(release, minAppVersion) < 0)
      return {
         error: `Este mapa requiere Blocksmith ${minAppVersion} o posterior. Tienes la versión ${release}. Actualiza Blocksmith para importarlo.`,
      };
   return { minAppVersion };
}

/** Describe a new portable file without lowering a stricter requirement from its source.
 * @param map Validated project map.
 * @returns The format, schema version and minimum Blocksmith release for export.
 */
export function mapHeader(map: ProjectMap) {
   const { format, version, minAppVersion } = map;
   return {
      format,
      version,
      minAppVersion:
         minAppVersion && compareVersions(minAppVersion, minimumRelease) >= 0
            ? minAppVersion
            : minimumRelease,
   };
}

/** Encode a portable map for browser and MCP downloads.
 * @param map Saved map, defaulting to an empty one for projects without places.
 * @returns Formatted .bsmap JSON without changing the stored snapshot.
 */
export function serializeMap(map: ProjectMap = emptyMap) {
   return JSON.stringify({ ...mapHeader(map), zones: map.zones, points: map.points }, null, 2);
}

/**
 * Normalize two inclusive corners in either order.
 * @param from First corner.
 * @param to Opposite corner.
 * @returns Sorted minimum and maximum coordinates plus total cell count.
 */
export function box(from: Point, to: Point) {
   const x0 = Math.min(from[0], to[0]);
   const x1 = Math.max(from[0], to[0]);
   const y0 = Math.min(from[1], to[1]);
   const y1 = Math.max(from[1], to[1]);
   const z0 = Math.min(from[2], to[2]);
   const z1 = Math.max(from[2], to[2]);
   return { x0, x1, y0, y1, z0, z1, total: (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) };
}

/** Test block cells and fractional entity positions against the same voxel boundaries.
 * @param area Normalized inclusive limits.
 * @param x East coordinate.
 * @param y Height.
 * @param z South coordinate.
 * @returns Whether the position belongs to the selection.
 */
export function inside(area: ReturnType<typeof box>, x: number, y: number, z: number) {
   return (
      x >= area.x0 &&
      x < area.x1 + 1 &&
      y >= area.y0 &&
      y < area.y1 + 1 &&
      z >= area.z0 &&
      z < area.z1 + 1
   );
}

/** Measure the tight enclosure of occupied positions.
 * @param blocks Sparse positions with palette references.
 * @returns The smallest corner and inclusive dimensions, all zero for an empty project.
 */
export function extent(blocks: Build['blocks']): { min: Point; size: Point } {
   if (!blocks.length) return { min: [0, 0, 0], size: [0, 0, 0] };
   let x0 = Infinity;
   let y0 = Infinity;
   let z0 = Infinity;
   let x1 = -Infinity;
   let y1 = -Infinity;
   let z1 = -Infinity;
   for (const [x, y, z] of blocks) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      z1 = Math.max(z1, z);
   }
   return { min: [x0, y0, z0], size: [x1 - x0 + 1, y1 - y0 + 1, z1 - z0 + 1] };
}

/** List distinct navigation scopes without removing saved zones from the map.
 * @param build Complete project snapshot, including plans without any blocks yet.
 * @returns Zones that leave at least one block outside, or all planned zones before building.
 */
export function navigationZones(build: Build) {
   const zones = build.map?.zones ?? [];
   if (!zones.length || !build.blocks.length) return zones;
   const { min, size } = extent(build.blocks);
   return zones.filter(({ from, to }) =>
      min.some((start, axis) => from[axis] > start || to[axis] < start + size[axis] - 1)
   );
}

/**
 * Index navigation cells including the headroom above the highest legal block.
 * @param x East coordinate.
 * @param y Block or body elevation.
 * @param z South coordinate.
 * @returns Collision-free numeric key including positions just outside the signed range.
 */
export function cellKey(x: number, y: number, z: number): number {
   return (y * 131072 + z) * 131072 + x;
}

const occupancy = new WeakMap<Build['blocks'], Set<number>>();

/** Resolve a zone's first saved stop or a central landing without creating a map entry.
 * @param build Full project, including points outside the current directory page.
 * @param zone Inclusive selection in project coordinates.
 * @returns A saved point or an estimated floor with headroom, surface or empty-zone center.
 */
export function zoneDestination(build: Build, zone: Zone): { at: Point; point?: string } {
   const area = box(zone.from, zone.to);
   const saved = build.map?.points.find(({ at }) => inside(area, ...at));
   if (saved) return { point: saved.id, at: saved.at };
   let occupied = occupancy.get(build.blocks);
   if (!occupied) {
      occupied = new Set<number>();
      for (const [x, y, z] of build.blocks) occupied.add(cellKey(x, y, z));
      occupancy.set(build.blocks, occupied);
   }
   const cx = (area.x0 + area.x1) / 2;
   const cz = (area.z0 + area.z1) / 2;
   const cy = (area.y0 + area.y1) / 2;
   let surface: Point = [Math.floor(cx), Math.floor(cy), Math.floor(cz)];
   let floor: Point | undefined;
   let nearest = Infinity;
   let best = Infinity;
   for (const [x, y, z] of build.blocks) {
      if (!inside(area, x, y, z)) continue;
      const distance = (x - cx) ** 2 + (z - cz) ** 2;
      if (distance < nearest || (distance === nearest && y >= surface[1])) {
         nearest = distance;
         surface = [x, Math.min(y + 1, MAX_COORD), z];
      }
      const score = distance + (y + 1 - cy) ** 2;
      if (y >= area.y1 || score >= best) continue;
      if (occupied.has(cellKey(x, y + 1, z)) || occupied.has(cellKey(x, y + 2, z))) continue;
      best = score;
      floor = [x, y + 1, z];
   }
   return { at: floor ?? surface };
}

/** Isolate an inclusive selection, retaining absolute positions and resolved block states.
 * @param build Complete snapshot, never mutated.
 * @param corners Selection in either order.
 * @param corners.from First corner.
 * @param corners.to Opposite corner.
 * @returns A compact view with its own palette, dimensions and population.
 */
export function crop(build: Build, { from, to }: Corners): Build {
   const area = box(from, to);
   const blocks: Build['blocks'] = [];
   const indices = new Map<number, number>();
   for (const [x, y, z, index] of build.blocks) {
      if (!inside(area, x, y, z)) continue;
      let local = indices.get(index);
      if (local === undefined) {
         local = indices.size;
         indices.set(index, local);
      }
      blocks.push([x, y, z, local]);
   }
   const entities = build.entities?.filter(({ position }) => inside(area, ...position));
   const palette = Array.from(indices.keys(), (index) => build.palette[index]);
   return {
      ...build,
      palette,
      blocks,
      entities,
      count: blocks.length,
      size: extent(blocks).size,
      support: undefined,
   };
}
