import { UserError } from '../core/limits.ts';
import { normalize } from '../game/index.ts';
import { beacon } from './beacon.ts';
import { bridge } from './bridge.ts';
import { cottage } from './cottage.ts';
import type { Seed } from './draft.ts';
import { shrine } from './shrine.ts';
import { tower } from './tower.ts';
import { windmill } from './windmill.ts';

const plans = new Map<string, () => Seed>([
   ['Cabaña del bosque', cottage],
   ['Torre de vigilancia', tower],
   ['Santuario del cerezo', shrine],
   ['Molino de viento', windmill],
   ['Puente de piedra', bridge],
   ['Faro de la costa', beacon],
]);
const materials = new Map<string, string[]>();

/** Enumerate only designs whose full palettes match this Java client.
 * @param version Installed version ID.
 * @returns Compatible template names in gallery order.
 */
export function templates(version: string) {
   const names: string[] = [];
   for (const [name, build] of plans) {
      const palette = materials.get(name) ?? build().palette;
      materials.set(name, palette);
      try {
         for (const value of palette) normalize(version, value);
         names.push(name);
      } catch (error) {
         if (!(error instanceof UserError)) throw error;
      }
   }
   return names;
}

/** Retrieve a fresh template.
 * @param name Display name or absent to start empty.
 * @returns New seed, undefined for an empty project.
 */
export function plan(name?: string) {
   if (!name) return;
   const generate = plans.get(name);
   if (!generate) throw new UserError('Elige una plantilla disponible.');
   return generate();
}
