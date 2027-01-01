import { terrain } from '../../../shared/layers.ts';
import type { SupportReview } from '../../../shared/types.ts';
import { complete } from '../../../shared/work.ts';
import { resources } from '../../game/resources/resources.ts';
import { parse, type State } from '../../game/states/state.ts';
import { supportIssue } from '../../game/states/support.ts';
import { groundFor } from '../../world/storage.ts';
import type { Blueprint } from '../geometry.ts';
import { neighbors, position } from '../limits.ts';

/**
 * Check a resolved project against real neighbors and its per-column terrain reference.
 * @param version Installed client for the project.
 * @param build Effective states and positions including generated companions.
 * @returns A total and at most twelve examples with correction guidance.
 */
export function reviewSupport(version: string, build: Blueprint & { id?: string }): SupportReview {
   return complete(supportSteps(version, build));
}

/** Check placement in batches so interactive reads can yield to the host event loop.
 * @param version Installed client for this snapshot.
 * @param build Resolved blocks and terrain reference.
 * @returns Interruptible steps producing the same review used by synchronous callers.
 */
export function* supportSteps(version: string, build: Blueprint & { id?: string }) {
   const review: SupportReview = { count: 0, examples: [] };
   if (!build.blocks.length) return review;
   const assets = resources(version);
   const states = build.palette.map((key) => parse(assets, key, build.workshop));
   const world = new Map<number, State>();
   let base = Infinity;
   for (const [i, cell] of build.blocks.entries()) {
      if (i && i % 4096 === 0) yield;
      const [x, y, z, index] = cell;
      base = Math.min(base, y);
      world.set(position(x, y, z), states[index]);
   }
   const ground = terrain(build.blocks, base, build.layers);
   const site =
      build.world && build.id
         ? groundFor({ id: build.id, version, world: build.world, excavated: build.excavated })
         : undefined;
   for (const [i, cell] of build.blocks.entries()) {
      if (i % 1024 === 0) yield;
      const [x, y, z, index] = cell;
      const state = states[index];
      const issue = supportIssue(
         state,
         neighbors(world, x, y, z, site?.state),
         !site && y === ground.floor(x, z)
      );
      if (!issue) continue;
      review.count++;
      if (review.examples.length < 12)
         review.examples.push({ id: state.entry.info.id, position: [x, y, z], issue });
   }
   return review;
}
