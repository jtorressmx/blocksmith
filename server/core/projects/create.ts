import { randomUUID } from 'node:crypto';

import type { Overworld } from '../../../shared/overworld.ts';
import type { Project } from '../../../shared/types.ts';
import { currentSpace, database, transaction } from './database.ts';
import { checkEntityHeights, checkFrames } from '../editing/entity-schema.ts';
import { type Blueprint, bounds } from '../geometry.ts';
import { UserError } from '../limits.ts';
import { project } from './queries.ts';
import { encode } from './snapshot.ts';

/**
 * Validate a display name without imposing file-system naming conventions.
 * @param name Proposed project name.
 * @returns A trimmed single-line label.
 */
export function projectName(name: string): string {
   const clean = name.trim();
   if (!clean || clean.length > 80 || /\p{Cc}/u.test(clean)) {
      throw new UserError('Escribe un nombre de 1 a 80 caracteres en una sola línea.');
   }
   return clean;
}

/**
 * Capture the exact geometry and encoded content for one immutable revision.
 * @param seed Validated and normalized block data.
 * @returns Count, dimensions and compressed payload for the snapshots table.
 */
export function snapshot(seed: Blueprint): [number, number, number, number, Buffer] {
   const { size } = bounds(seed.blocks);
   return [seed.blocks.length, ...size, encode(seed)];
}

/**
 * Validate figure heights and persist a new or imported project and its first snapshot atomically.
 * @param name Display name.
 * @param version Installed Minecraft identifier.
 * @param seed Validated and normalized initial build.
 * @param terrain Optional immutable Overworld payload and origin.
 * @returns The new project summary.
 */
export function insert(
   name: string,
   version: string,
   seed: Blueprint,
   terrain?: { world: Overworld; data: Uint8Array }
): Project {
   const space = currentSpace();
   if (space && space.version !== version)
      throw new UserError('Este proyecto requiere ' + space.target + '.');
   const id = randomUUID();
   const label = projectName(name);
   checkEntityHeights(seed.entities, seed.layers);
   checkFrames(version, seed.entities);
   const data = snapshot(seed);
   return transaction(() => {
      const now = Date.now();
      database
         .prepare('INSERT INTO projects VALUES(?,?,?,?,?,1)')
         .run(id, label, version, now, now);
      database.prepare('INSERT INTO snapshots VALUES(?,1,?,?,?,?,?)').run(id, ...data);
      if (terrain)
         database
            .prepare('INSERT INTO overworlds VALUES(?,?,?)')
            .run(id, JSON.stringify(terrain.world), terrain.data);
      return project(id);
   });
}
