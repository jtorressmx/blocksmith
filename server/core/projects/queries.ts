import { z } from 'zod';

import { biomeSource } from '../../../shared/biome-schema.ts';
import { worldLayers } from '../../../shared/layers.ts';
import { maxRadius } from '../../../shared/overworld.ts';
import { emptyMap } from '../../../shared/map.ts';
import type { Build, Project, ProjectMap } from '../../../shared/types.ts';
import { minecraftVersion } from '../../../shared/versions.ts';
import { installations } from '../../game/resources/installations.ts';
import { discover } from '../../live/registry.ts';
import { chunkList, groundFor } from '../../world/storage.ts';
import { currentSpace, database } from './database.ts';
import type { Blueprint } from '../geometry.ts';
import { Grid } from '../grid.ts';
import { UserError } from '../limits.ts';
import { resolveBuild } from '../editing/resolve.ts';
import { decode, snapshotHeader } from './snapshot.ts';

const origin = {
   chunks: chunkList.optional(),
   generated: z
      .int()
      .min(0)
      .max((2 * maxRadius) ** 2)
      .optional(),
   radius: z.int().min(1).max(maxRadius).optional(),
   x: z.int(),
   z: z.int(),
   target: z.tuple([z.int(), z.int()]).optional(),
};
const fragment = z.union([
   z.strictObject({ seed: z.string(), ...origin }),
   z.strictObject({ save: z.string(), ...origin }),
   biomeSource,
   z
      .strictObject({ ...origin, radius: z.int().positive().optional(), biomeMap: z.json() })
      .transform(() => undefined),
]);
const row = z.object({
   settings: z.string().nullable(),
   id: z.string(),
   name: z.string(),
   version: z.string(),
   created: z.int(),
   updated: z.int(),
   revision: z.int(),
   snapshot: z.int(),
   canUndo: z.int().transform(Boolean),
   count: z.int(),
   x: z.int(),
   y: z.int(),
   z: z.int(),
});

const latest = `FROM projects p
   JOIN snapshots s ON p.id=s.id AND s.sequence=(
      SELECT MAX(sequence) FROM snapshots WHERE id=p.id
   )`;
const columns = `p.*, (SELECT settings FROM overworlds WHERE id=p.id) AS settings, s.count, s.x, s.y, s.z, s.sequence AS snapshot,
   EXISTS (SELECT 1 FROM snapshots WHERE id=p.id AND sequence<s.sequence) AS canUndo`;

/**
 * Normalize database lengths to the shared project tuple.
 * @param record One project row with its active snapshot metadata.
 * @returns A public project summary with edition and release derived from the stored key.
 * Legacy biome maps without a terrain source are omitted from the summary.
 */
function summary(record: unknown): Project {
   if (!record) throw new UserError('El proyecto no existe.');
   const { x, y, z: depth, settings, ...project } = row.parse(record);
   const world = settings ? fragment.parse(JSON.parse(settings)) : undefined;
   return { ...project, world, ...minecraftVersion(project.version), size: [x, y, depth] };
}

const emptyLifetime = 60 * 60_000;

/** Collect inactive workspaces without terrain or blocks, guarding each decision against concurrent edits.
 * @param open Optional workspace currently open in a viewer.
 * @returns Nothing. Recent viewer and MCP activity extend a workspace's lifetime.
 */
function collectEmpty(open?: string): void {
   if (currentSpace()) return;
   const now = Date.now();
   const candidates = database
      .prepare(
         `SELECT p.id,p.revision,p.updated ${latest} WHERE s.count=0 AND p.updated<=? AND NOT EXISTS (SELECT 1 FROM retained_builds WHERE id=p.id) AND NOT EXISTS (SELECT 1 FROM overworlds WHERE id=p.id)`
      )
      .all(now - emptyLifetime / 2);
   for (const { id, revision, updated } of candidates) {
      if (typeof id !== 'string' || typeof updated !== 'number') continue;
      const active =
         id === open
            ? now
            : discover(id).reduce((last, endpoint) => Math.max(last, endpoint.active), updated);
      if (active > updated) {
         database
            .prepare('UPDATE projects SET updated=? WHERE id=? AND revision=? AND updated=?')
            .run(active, id, revision, updated);
      } else if (updated <= now - emptyLifetime) {
         database
            .prepare('DELETE FROM projects WHERE id=? AND revision=? AND updated=?')
            .run(id, revision, updated);
      }
   }
}

/** Reclaim interrupted work even with the gallery closed. No inputs.
 * @returns Nothing. Failed database operations are retried on the next sweep.
 */
function sweepEmpty(): void {
   try {
      collectEmpty();
   } catch {
      process.emitWarning('No se pudo limpiar la biblioteca. Se volverá a intentar.');
   }
}
setInterval(sweepEmpty, 60_000).unref();

/** Find visible builds to fill remaining project cover slots.
 * @param slots Number of unused cells in the four-item cover.
 * @returns Recent nonempty builds, including preloaded terrain.
 */
export function buildPreviews(slots: number): Project[] {
   if (slots <= 0) return [];
   return database
      .prepare(
         `SELECT ${columns} ${latest} WHERE s.count>0 OR EXISTS (SELECT 1 FROM overworlds WHERE id=p.id) ORDER BY p.updated DESC,p.rowid DESC LIMIT ?`
      )
      .all(Math.min(slots, 4))
      .map(summary);
}

/** List builds and preloaded worlds without reading their block payloads.
 * @param open Optional workspace currently open in a viewer, including an empty one.
 * @returns Visible summaries in stable recency order.
 */
export function list(open?: string): Project[] {
   collectEmpty(open);
   return database
      .prepare(
         `SELECT ${columns} ${latest} WHERE ? OR s.count>0 OR p.id=? OR EXISTS (SELECT 1 FROM retained_builds WHERE id=p.id) OR EXISTS (SELECT 1 FROM overworlds WHERE id=p.id) ORDER BY p.updated DESC,p.rowid DESC`
      )
      .all(currentSpace() ? 1 : 0, open ?? null)
      .map(summary);
}

/**
 * Find the latest project summary.
 * @param id Project identifier.
 * @returns Metadata and current dimensions, or an error for a missing project.
 */
export function project(id: string): Project {
   return summary(database.prepare(`SELECT ${columns} ${latest} WHERE p.id=?`).get(id));
}

/** Infer pre-authorship MCP batches from retained history without rewriting old snapshots.
 * @param project Active project with at least one previous snapshot.
 * @param map Current legacy map with no export header.
 * @returns IDs added together in a single edit, excluding templates and individual additions.
 */
function legacyAgentPlaces(project: Project, map: ProjectMap) {
   const history = database.prepare(
      'SELECT count,data FROM snapshots WHERE id=? AND sequence<? ORDER BY sequence DESC'
   );
   const pending = new Set([...map.zones, ...map.points].map(({ id }) => id));
   const inferred: string[] = [];
   for (const row of history.iterate(project.id, project.snapshot)) {
      const { tables } = snapshotHeader(
         z.instanceof(Uint8Array).parse(row.data),
         z.int().parse(row.count)
      );
      const previous = tables.map ?? emptyMap;
      if (previous.minAppVersion) break;
      const existing = new Set([...previous.zones, ...previous.points].map(({ id }) => id));
      const added = [...pending].filter((id) => !existing.has(id));
      if (added.length > 1) inferred.push(...added);
      for (const id of added) pending.delete(id);
      if (!pending.size) break;
   }
   return inferred;
}

/**
 * Load a consistent snapshot and recover authorship for older map batches when possible.
 * @param id Project identifier.
 * @returns Current geometry and private inputs, resolving legacy automatic orientations on read.
 */
export function stored(id: string): Build & Blueprint {
   const record = database.prepare(`SELECT ${columns}, s.data ${latest} WHERE p.id=?`).get(id);
   const info = summary(record);
   const data = z.instanceof(Uint8Array).parse(record?.data);
   const { oriented, ...seed } = decode(data, info.count);
   if (seed.map && !seed.agentPlaces && !seed.map.minAppVersion && info.canUndo)
      seed.agentPlaces = legacyAgentPlaces(info, seed.map);
   if (seed.guideRevision && seed.guideRevision > info.snapshot) delete seed.guideRevision;
   const blank = !seed.layers && !info.count && !info.canUndo;
   const refresh =
      !oriented &&
      seed.inputs?.some((key, i) =>
         [...seed.palette[i].matchAll(/(?:\[|,)(facing|rotation|face)=/g)].some(
            ([, field]) => !key.includes(field + '=')
         )
      );
   if (!seed.inputs || blank || refresh) {
      const client = installations().find((entry) => entry.id === info.version);
      if (client && blank) seed.layers = worldLayers(client);
      if (client && !seed.inputs)
         return { ...info, ...seed, ...resolveBuild(info.version, seed, true) };
      if (client && refresh) {
         const authored = new Grid(seed).compact(true);
         const resolved = resolveBuild(
            info.version,
            { ...seed, ...authored },
            false,
            groundFor({ ...info, ...seed })
         );
         return { ...info, ...seed, ...resolved };
      }
   }
   return { ...info, ...seed };
}

/**
 * Expose only effective states, merging equal entries even if their instructions differ.
 * @param id Project identifier.
 * @returns The resolved build shared by inspection, display and export.
 */
export function read(id: string): Build {
   const { inputs, ...build } = stored(id);
   if (!inputs || new Set(build.palette).size === build.palette.length) return build;
   return { ...build, ...new Grid(build).compact() };
}
