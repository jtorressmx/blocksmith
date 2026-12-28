import { terrain } from '../../shared/layers.ts';
import type { SupportReview } from '../../shared/types.ts';
import { resources } from '../game/resources.ts';
import { parse, type State } from '../game/state.ts';
import { supportIssue } from '../game/support.ts';
import type { Blueprint } from './geometry.ts';
import { neighbors, position } from './limits.ts';

/**
 * Check a resolved project against real neighbors and its per-column terrain reference.
 * @param version Installed client for the project.
 * @param build Effective states and positions including generated companions.
 * @returns A total and at most twelve examples with correction guidance.
 */
export function reviewSupport(version: string, build: Blueprint): SupportReview {
   const review: SupportReview = { count: 0, examples: [] };
   if (!build.blocks.length) return review;
   const assets = resources(version);
   const states = build.palette.map((key) => parse(assets, key));
   const world = new Map<number, State>();
   let base = Infinity;
   for (const [x, y, z, index] of build.blocks) {
      base = Math.min(base, y);
      world.set(position(x, y, z), states[index]);
   }
   const ground = terrain(build.blocks, base, build.layers);
   for (const [x, y, z, index] of build.blocks) {
      const state = states[index];
      const issue = supportIssue(state, neighbors(world, x, y, z), y === ground.floor(x, z));
      if (!issue) continue;
      review.count++;
      if (review.examples.length < 12)
         review.examples.push({ id: state.entry.info.id, position: [x, y, z], issue });
   }
   return review;
}
