import { PNG } from 'pngjs';
import { z } from 'zod';

import { localId } from '../../../shared/animation-schema.ts';
import {
   blockCommands,
   type BlockRequest,
   blockSpec,
   usesColumn,
} from '../../../shared/block-mod.ts';
import { type Cuboid, surface } from '../../../shared/cuboids.ts';
import type { Side } from '../../../shared/faces.ts';
import {
   animalTestCommand,
   type EntitySpec,
   fabric1211,
   modConfiguration,
   modFilename,
   type ModTarget,
   rulesKey,
   summonCommand,
} from '../../../shared/mod-rules.ts';
import { bedrockAddon, bedrockEntity } from '../../game/mods/bedrock.ts';
import { blockMesh } from '../../game/mods/block-mesh.ts';
import { entityMesh } from '../../game/mods/entity-mesh.ts';
import { gameMotion } from '../../game/mods/entity-motion.ts';
import { fabricEntity, fabricMod, fabricItem } from '../../game/mods/fabric.ts';
import { contract, modStatus, validateModFamily } from '../../game/mods/rules.ts';
import { UserError } from '../limits.ts';
import { modelGeometry } from './model-export.ts';
import { checkDesign, modelTarget, selectModel } from './model-schema.ts';
import { readModelSnapshot } from './models.ts';

const builders = {
   'fabric-1.21.1-v4': { entity: fabricEntity, block: fabricMod, item: fabricItem },
   'fabric-1.21.1-v3': { entity: fabricEntity },
   'bedrock-v3': { entity: bedrockEntity },
   'fabric-1.21.1-v2': { entity: fabricEntity },
   'bedrock-v2': { entity: bedrockEntity },
   'fabric-1.21.1-v1': { block: fabricMod, entity: fabricEntity },
   'bedrock-v1': { block: bedrockAddon, entity: bedrockEntity },
} satisfies Record<
   ModTarget['adapter'],
   {
      block?: typeof fabricMod | typeof bedrockAddon;
      item?: typeof fabricItem;
      entity: typeof fabricEntity | typeof bedrockEntity;
   }
>;

const appearance = modelTarget.extend({
   variantId: localId.optional(),
   stateId: localId.optional(),
});
export const blockRequest = appearance.extend({ target: rulesKey.shape.target, spec: blockSpec });
export const modelModRequest = appearance.extend({
   mod: modConfiguration
      .optional()
      .describe(
         'Omit to build the published configuration. Supply a complete spec for an unpinned family or a one-off edit of the same profile.'
      ),
});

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

/** Provide opt-in test instructions for each validated creature profile.
 * @param spec Complete entity settings for the selected rule revision.
 * @param target Versioned installation profile.
 * @returns A summon command plus the test function and its effects when available.
 */
function entityCommands(spec: EntitySpec, target: ModTarget) {
   const summon = summonCommand(spec);
   if (!('panic' in spec)) return { summon, scope: 'rigid-passive-entity' };
   return {
      summon,
      scope: 'animal',
      test: animalTestCommand(spec, target),
      warning: spec.paddle
         ? 'Use a fresh flat world. The test replaces a 13 × 15 × 3 volume below ground toward +Z with a pond, spawns two adults and supplies enabled interaction items.'
         : 'The test spawns two adults and supplies enabled interaction items.',
   };
}

/** Resolve the published pin or an explicit one-off configuration before building any files.
 * @param request Revision-bound appearance and optional one-off settings.
 * @param request.id Published family UUID.
 * @param request.revision Expected revision, checked again after asynchronous compilation.
 * @param request.variantId Selected variant, defaulting to the original.
 * @param request.stateId Optional compatible condition.
 * @param request.mod Exact target, rule version, registry and complete settings if overriding.
 * @returns Archive bytes, pinned compatibility requirements and game test commands.
 */
export async function exportModelMod(request: z.infer<typeof modelModRequest>) {
   const { id, revision, variantId, stateId } = request;
   const { family, info } = readModelSnapshot(id, revision);
   const mod = request.mod ?? family.mod;
   if (!mod)
      throw new UserError(
         'Fija el destino y las reglas con preview_model o envía una configuración completa.'
      );
   const pin = family.mod;
   if (
      pin &&
      (pin.target !== mod.target || pin.rulesVersion !== mod.rulesVersion || pin.kind !== mod.kind)
   )
      throw new UserError(
         'El perfil no coincide con el guardado. Publica una revisión con las nuevas reglas.'
      );
   const { target, adapter, requirements, rules } = contract(mod);
   if (mod.spec.behavior || target.rulesVersion === 4) validateModFamily(family, mod);
   const resolved = selectModel(family, { variantId, stateId });
   const { design, variant, state, structure } = resolved;
   const selected = { variantId: variant?.id ?? 'base', stateId: state?.id };
   const status = modStatus({ ...family, mod }, resolved);
   if (status?.conflict) throw new UserError(status.conflict);
   if (status?.geometry) throw new UserError(status.geometry);
   if (status?.missing.length)
      throw new UserError(
         'Completa los campos del mod antes de exportar. Faltan ' + status.missing.join(', ') + '.'
      );
   const grid = checkDesign(design);
   const { cuboids, palette, size } = grid;
   if (!cuboids) throw new UserError('Selecciona un modelo de prismas pintados.');
   const builder = builders[adapter];
   const details = {
      revision,
      target,
      kind: mod.kind,
      rulesVersion: target.rulesVersion,
      adapter,
      requirements,
      identifier: mod.spec.namespace + ':' + mod.spec.path,
      variantId: variant?.id ?? 'base',
      stateId: state?.id,
      format: target.edition === 'java' ? ('jar' as const) : ('mcaddon' as const),
   };
   const parsed = rules.schema.safeParse(mod.spec);
   if (!parsed.success)
      throw new UserError('Revisa los campos de la entidad y la versión elegida.');
   const spec = parsed.data;
   if ('width' in spec) {
      const mesh = entityMesh(size, cuboids, palette, mod.spec.behavior);
      if (mod.kind === 'entity' && mod.spec.bindings) {
         mesh.motion = gameMotion(family, selected, structure, grid, mod.spec.bindings);
      }
      const bytes = await builder.entity(spec, mesh, revision, target.version);
      readModelSnapshot(id, revision);
      return {
         ...details,
         bytes,
         filename: modFilename(spec, target, revision),
         ...entityCommands(spec, target),
         ...(mesh.motion
            ? {
                 scope: 'animated-animal',
                 animation: {
                    joints: mesh.motion.joints.length - 1,
                    clips: mesh.motion.clips.map(({ trigger, eventId, animationId, duration }) => ({
                       trigger,
                       eventId,
                       animationId,
                       durationMs: duration,
                    })),
                 },
              }
            : {}),
         ...('behavior' in spec ? { scope: 'reactive-entity' } : {}),
         spec,
      };
   }
   if (!('sound' in spec)) {
      if (!('item' in builder)) throw new UserError('Selecciona un perfil de artículo.');
      const { geometry, png } = modelGeometry({ ...info, ...family }, 'java', selected);
      const bytes = await builder.item(spec, geometry, png, revision);
      readModelSnapshot(id, revision);
      return {
         ...details,
         bytes,
         filename: modFilename(spec, target, revision),
         give: '/give @s ' + details.identifier,
         scope: 'inventory-item',
         spec,
      };
   }
   if (!('block' in builder)) throw new UserError('Selecciona un perfil de bloque.');
   const program = mod.spec.behavior;
   const shape =
      program && usesColumn(family, design, program)
         ? blockMesh(size, cuboids, palette, program, structure)
         : undefined;
   const bytes = shape
      ? await fabricMod(spec, shape, revision)
      : await builder.block(spec, blockTextures(cuboids[0], palette), revision, target.version);
   readModelSnapshot(id, revision);
   return {
      ...details,
      bytes,
      filename: modFilename(spec, target, revision),
      sound: spec.sound,
      spec,
      ...blockCommands(spec, target.edition),
      workshopOnly: status?.workshopOnly,
      levels: shape?.sections.length ?? 1,
      warning: shape
         ? 'The test function gives the item. Place it with clear space above. Selection and collision follow the rest geometry.'
         : 'Use a fresh flat world with commands enabled. The function replaces a 5 × 11 floor underfoot toward +Z and adds a display block at ~ ~ ~12.',
      scope: shape
         ? 'block-column'
         : 'behavior' in spec
           ? 'reactive-full-block'
           : 'static-full-block',
   };
}

/** Adapt the original single-block request to its first rules revision.
 * @param request Published appearance and block settings from the legacy HTTP or MCP tool.
 * @returns The same package produced by the versioned exporter.
 */
export function exportBlock(request: BlockRequest) {
   const { target, spec, ...selection } = request;
   const legacy = fabric1211.id + ':' + fabric1211.loader;
   return exportModelMod({
      ...selection,
      mod: {
         target: target === legacy ? fabric1211.id : target,
         rulesVersion: 1,
         kind: 'block',
         spec,
      },
   });
}
