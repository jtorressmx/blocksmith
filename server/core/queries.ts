import { z } from 'zod';

import { overworld } from '../../shared/layers.ts';
import type { Build, Project } from '../../shared/types.ts';
import { installations } from '../game/installations.ts';
import { database } from './database.ts';
import type { Blueprint } from './geometry.ts';
import { Grid } from './grid.ts';
import { UserError } from './limits.ts';
import { resolveBuild } from './resolve.ts';
import { decode } from './snapshot.ts';

const row = z.object({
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
const columns = `p.*, s.count, s.x, s.y, s.z, s.sequence AS snapshot,
   EXISTS (SELECT 1 FROM snapshots WHERE id=p.id AND sequence<s.sequence) AS canUndo`;

/**
 * Normalize database lengths to the shared project tuple.
 * @param record One project row with its active snapshot metadata.
 * @returns A public project summary.
 */
function summary(record: unknown): Project {
   if (!record) throw new UserError('El proyecto no existe.');
   const { x, y, z, ...project } = row.parse(record);
   return { ...project, size: [x, y, z] };
}

/**
 * List recent projects without loading block payloads. No inputs.
 * @returns All summaries in stable recency order.
 */
export function list(): Project[] {
   return database
      .prepare(`SELECT ${columns} ${latest} ORDER BY p.updated DESC,p.rowid DESC`)
      .all()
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

/**
 * Load a consistent metadata and block snapshot with one SQL query.
 * @param id Project identifier.
 * @returns Current geometry and private inputs, upgrading only unused blank projects to world layers.
 */
export function stored(id: string): Build & Blueprint {
   const record = database.prepare(`SELECT ${columns}, s.data ${latest} WHERE p.id=?`).get(id);
   const info = summary(record);
   const data = z.instanceof(Uint8Array).parse(record?.data);
   const seed = decode(data, info.count);
   if (seed.guideRevision && seed.guideRevision > info.snapshot) delete seed.guideRevision;
   const blank = !seed.layers && !info.count && !info.canUndo;
   if (!seed.inputs || blank) {
      const client = installations().find((entry) => entry.id === info.version);
      if (client && blank) seed.layers = overworld(client.dataVersion);
      if (client && !seed.inputs)
         return { ...info, ...seed, ...resolveBuild(info.version, seed, true) };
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
