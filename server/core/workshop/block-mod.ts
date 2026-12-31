import { PNG } from 'pngjs';
import { z } from 'zod';

import { localId } from '../../../shared/animation-schema.ts';
import {
   blockCommands,
   blockFilename,
   blockProblem,
   type BlockRequest,
   blockSpec,
   type ModTarget,
} from '../../../shared/block-mod.ts';
import { type Cuboid, surface } from '../../../shared/cuboids.ts';
import type { Side } from '../../../shared/faces.ts';
import { checkDesign, modelTarget, selectModel } from './model-schema.ts';
import { readModel, readModelSnapshot } from './models.ts';
import { bedrockAddon, supportsBedrock } from '../../game/mods/bedrock.ts';
import { fabricApi, fabricMod, fabricProfiles } from '../../game/mods/fabric.ts';
import { bedrockInstallations } from '../../game/resources/bedrock.ts';
import { UserError } from '../limits.ts';

export const blockRequest = modelTarget.extend({
   target: z.string().min(1).max(80).describe('Exact id from list_mod_targets.'),
   variantId: localId.optional(),
   stateId: localId.optional(),
   spec: blockSpec,
});

/** List only supported native Bedrock catalogs. No inputs.
 * @returns Targets with the catalog key and unprefixed engine release.
 */
function bedrockTargets(): ModTarget[] {
   return bedrockInstallations()
      .filter(({ release }) => supportsBedrock(release))
      .map(({ id, edition, release }) => ({ id, edition, version: release }));
}

/** Return public targets without disclosing loader paths. No inputs.
 * @returns Installed Fabric profiles followed by available Bedrock catalogs.
 */
export function modTargets(): ModTarget[] {
   return [...fabricProfiles().map(({ target }) => target), ...bedrockTargets()];
}

/** Paint each face separately so the game can tile adjacent blocks and generate mipmaps.
 * @param box One validated solid 16³ cuboid.
 * @param palette Effective colors including the selected variant and state.
 * @returns Six opaque unshaded PNGs in outward face order.
 */
function blockTextures(box: Cuboid, palette: Record<string, string>): Record<Side, Uint8Array> {
   const colors = new Map(
      Object.entries(palette).map(([key, hex]) => [key, Number.parseInt(hex.slice(1) + 'ff', 16)])
   );
   /** Encode one face using its individual artwork or the cuboid's base color.
    * @param side Outward direction.
    * @returns Lossless native texture bytes.
    */
   function paint(side: Side) {
      const { width, height, rows } = surface(box, side);
      const image = new PNG({ width, height });
      for (let y = 0; y < height; y++)
         for (let x = 0; x < width; x++) {
            const rgba = colors.get(rows?.[y][x] ?? box.color);
            if (rgba === undefined)
               throw new UserError('La textura usa un color que falta en la paleta.');
            image.data.writeUInt32BE(rgba, 4 * (y * width + x));
         }
      return PNG.sync.write(image);
   }
   return {
      up: paint('up'),
      down: paint('down'),
      east: paint('east'),
      west: paint('west'),
      north: paint('north'),
      south: paint('south'),
   };
}

/** Compile one reviewed appearance into an installable block without changing the game or gallery.
 * @param request Validated revision, appearance, exact target and block properties.
 * @param request.id Published family UUID.
 * @param request.revision Expected gallery revision.
 * @param request.target Exact local profile or catalog ID.
 * @param request.spec Validated block identity and gameplay settings.
 * @param request.variantId Selected variant, defaulting to the original appearance.
 * @param request.stateId Optional compatible condition.
 * @returns Archive bytes, runtime requirements, identity and opt-in test commands.
 */
export async function exportBlock(request: BlockRequest) {
   const { id, revision, target: targetId, spec, variantId, stateId } = request;
   const model = readModel(id, revision);
   const { design, variant, state } = selectModel(model, { variantId, stateId });
   const issue = blockProblem(model, design);
   if (issue) throw new UserError(issue);
   const { cuboids, palette } = checkDesign(design);
   if (!cuboids) throw new UserError('Selecciona un bloque de Minecraft con caras pintadas.');
   const bedrock = targetId.startsWith('bedrock:');
   const profile = bedrock
      ? undefined
      : fabricProfiles().find(({ target }) => target.id === targetId);
   const target = bedrock ? bedrockTargets().find((item) => item.id === targetId) : profile?.target;
   if (!target)
      throw new UserError(
         'Destino no disponible. Elige un perfil de Fabric o una versión de Bedrock de la lista actual.'
      );
   const textures = blockTextures(cuboids[0], palette);
   const bytes = profile
      ? await fabricMod(profile, spec, textures, revision)
      : bedrockAddon(spec, textures, target.version, revision);
   if (profile) readModelSnapshot(id, revision);
   const identifier = spec.namespace + ':' + spec.path;
   return {
      bytes,
      revision,
      target,
      identifier,
      variantId: variant?.id ?? 'base',
      stateId: state?.id,
      filename: blockFilename(spec, target, revision),
      format: profile ? ('jar' as const) : ('mcaddon' as const),
      requirements: profile
         ? ['Java 21', 'Fabric API >= ' + fabricApi + ' for Minecraft ' + target.version]
         : ['Activate the behavior and resource packs in the world.'],
      sound: spec.sound,
      ...blockCommands(spec, target.edition),
      warning:
         'Use a fresh flat world with commands enabled. The function replaces a 5 × 11 floor underfoot toward +Z and adds a display block at ~ ~ ~12.',
      scope: 'static-full-block',
   };
}
