import { z } from 'zod';

const bars = { red: 'field_5784', blue: 'field_5780', purple: 'field_5783', green: 'field_5785' };
const sounds = {
   crit: 'field_15016',
   blaze: 'field_14970',
   chime: 'field_26980',
   teleport: 'field_14879',
};
const particles = {
   crit: 'field_11205',
   flame: 'field_11240',
   soul: 'field_23114',
   cloud: 'field_11204',
};

export const hostileSpec = z.strictObject({
   damage: z.number().min(0.1).max(2048).describe('Base melee damage in health points.'),
   range: z.number().min(2).max(128).describe('Target follow range in blocks.'),
   experience: z
      .int()
      .min(0)
      .max(1000)
      .describe('Base XP points on eligible kills, subject to native drops.'),
   bossBar: z.enum(['red', 'blue', 'purple', 'green']).optional(),
   hitSound: z.enum(['crit', 'blaze', 'chime', 'teleport']).optional(),
   hitParticle: z.enum(['crit', 'flame', 'soul', 'cloud']).optional(),
});
export type Hostile = z.infer<typeof hostileSpec>;

/** Generate tracking and successful hit hooks for a hostile creature.
 * @param spec Validated melee, health display and feedback choices.
 * @returns Java members with only server-side effects.
 */
export function hostileMethods(spec: Hostile) {
   const bar = spec.bossBar
      ? `
      private final class_3213 bar = new class_3213(method_5476(),class_1259$class_1260.${bars[spec.bossBar]},class_1259$class_1261.field_5795);

      /** Start showing this creature's health.
       * @param player Newly tracking player. No return value.
       */
      @Override public void method_5837(class_3222 player) {
         super.method_5837(player);
         bar.method_5408(method_6032()/method_6063());
         bar.method_14088(player);
      }
      /** Remove the display.
       * @param player Former tracking player. No return value.
       */
      @Override public void method_5742(class_3222 player) {
         super.method_5742(player);
         bar.method_14089(player);
      }
      /** Synchronize the fraction on the server. No inputs or return value. */
      @Override protected void method_5958() {
         super.method_5958();
         bar.method_5408(method_6032()/method_6063());
      }`
      : '';
   if (!spec.hitSound && !spec.hitParticle) return bar;
   return (
      bar +
      `
      /** Emit feedback only after a successful melee hit.
       * @param target Attacked entity.
       * @return Native result of the melee attack.
       */
      @Override public boolean method_6121(class_1297 target) {
         boolean hit = super.method_6121(target);
         if(hit && method_37908() instanceof class_3218 server) {
            ${spec.hitSound ? `method_5783(class_3417.${sounds[spec.hitSound]},1f,1f);` : ''}
            ${spec.hitParticle ? `server.method_14199(class_2398.${particles[spec.hitParticle]},target.method_23317(),target.method_23318()+0.5,target.method_23321(),8,0.25,0.25,0.25,0.04);` : ''}
         }
         return hit;
      }`
   );
}
