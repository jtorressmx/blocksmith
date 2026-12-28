import { z } from 'zod';

import type { Build, Project } from '../../shared/types.ts';
import { database } from './database.ts';
import { UserError } from './limits.ts';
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
 * @param inspection Allow a read-only block projection of snapshots carrying extra metadata.
 * @returns The project's current build.
 */
export function read(id: string, inspection = false): Build {
   const record = database.prepare(`SELECT ${columns}, s.data ${latest} WHERE p.id=?`).get(id);
   const info = summary(record);
   const data = z.instanceof(Uint8Array).parse(record?.data);
   return { ...info, ...decode(data, info.count, inspection) };
}
