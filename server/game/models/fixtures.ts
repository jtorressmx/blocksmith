import { directions, offsets, opposite, sturdy, type Neighbor } from '../states/neighbors.ts';
import type { State } from '../states/state.ts';

export const mounts =
   /(?:_wall_(?:torch|sign|banner|skull|head|fan)|^wall_torch|^ladder|^tripwire_hook|^cocoa)$/;

/**
 * Identify fixtures whose orientation or pairing can be inferred from nearby placements.
 * @param id Unqualified block identifier.
 * @returns Whether the fixture needs the ordered support and pairing pass.
 */
export function fixture(id: string): boolean {
   return (
      id.endsWith('_door') ||
      id.endsWith('chest') ||
      id === 'lantern' ||
      id === 'soul_lantern' ||
      mounts.test(id)
   );
}

/**
 * Select a mounting face, pair a chest with one compatible neighbor, or swing adjacent doors apart.
 * @param state Block with placement overrides intact.
 * @param near Lookup receiving relative east, height and south coordinates.
 * @returns Inferred placement fields, leaving unrelated blocks untouched.
 */
export function orientFixture(state: State, near: Neighbor): State['fields'] {
   const { id, fields, explicit } = state;
   if (id === 'lantern' || id === 'soul_lantern') {
      const above = near(0, 1, 0);
      const below = near(0, -1, 0);
      const supported = sturdy(below, 'up', [7, 7, 9, 9]) || !!below?.id.match(/_(?:wall|fence)$/);
      const hanging =
         !supported && (sturdy(above, 'down', [7, 7, 9, 9]) || !!above?.id.endsWith('chain'));
      return { hanging: String(hanging) };
   }
   if (mounts.test(id)) {
      for (const side of directions) {
         const [x, z] = offsets[side];
         const backing = near(-x, 0, -z);
         if (id === 'cocoa') {
            if (backing?.id.match(/jungle_(?:wood|log)$/)) return { facing: opposite(side) };
         } else if (sturdy(backing, side)) return { facing: side };
      }
      return {};
   }
   const facing = directions.find((side) => side === fields.facing);
   if (!facing) return {};
   const right = directions[(directions.indexOf(facing) + 1) % 4];
   const [dx, dz] = offsets[right];
   const a = near(-dx, 0, -dz);
   const b = near(dx, 0, dz);
   if (id.endsWith('_door')) {
      const lower = near(0, -1, 0);
      if (fields.half === 'upper' && lower?.id === id && lower.fields.half === 'lower')
         return {
            facing: lower.fields.facing,
            hinge: lower.fields.hinge,
            open: lower.fields.open,
            powered: lower.fields.powered,
         };
      const leftDoor = a?.id === id && a.fields.facing === facing;
      const rightDoor = b?.id === id && b.fields.facing === facing;
      if (leftDoor !== rightDoor) return { hinge: leftDoor ? 'right' : 'left' };
      const leftSupport = Number(sturdy(a, right)) + Number(sturdy(near(-dx, 1, -dz), right));
      const rightSupport =
         Number(sturdy(b, opposite(right))) + Number(sturdy(near(dx, 1, dz), opposite(right)));
      return { hinge: rightSupport > leftSupport ? 'right' : 'left' };
   }
   if (!fields.type || explicit.type) return {};
   const pairs = [
      [a, 'right', 'left'],
      [b, 'left', 'right'],
   ] as const;
   for (const [other, type, partner] of pairs)
      if (other?.id === id && other.fields.facing === facing && other.fields.type === partner)
         return { type };
   for (const [other, type] of pairs)
      if (
         other?.id === id &&
         other.fields.facing === facing &&
         other.fields.type === 'single' &&
         !other.explicit.type
      )
         return { type };
   return {};
}
