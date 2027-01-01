import { PNG } from 'pngjs';
import { z } from 'zod';

import { localId } from '../../../shared/animation-schema.ts';
import {
   blockCommands,
   blockProblem,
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
import { fabricEntity, fabricMod, fabricSet } from '../../game/mods/fabric.ts';
import {
   fabricItem,
   fabricObjectBlock,
   fabricObjectEntity,
} from '../../game/mods/fabric-object.ts';
import { contract, modStatus, validateModFamily } from '../../game/mods/rules.ts';
import { currentSpace, requireTarget } from '../projects/database.ts';
import { UserError } from '../limits.ts';
import { modelGeometry } from './model-export.ts';
import { checkDesign, modelTarget, selectModel } from './model-schema.ts';
import { readModelSnapshot } from './models.ts';

const builders = {
   'fabric-1.21.11-v1': { block: fabricMod },
   'fabric-1.21.1-v4': { entity: fabricObjectEntity, block: fabricObjectBlock, item: fabricItem },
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
      entity?: typeof fabricEntity | typeof bedrockEntity | typeof fabricObjectEntity;
      item?: typeof fabricItem;
   }
>;

export const appearance = modelTarget.extend({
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

export const setRequest = z.strictObject({
   name: blockSpec.shape.name,
   revision: modelTarget.shape.revision.describe(
      'Positive release number for this JAR, independent of model revisions.'
   ),
   blocks: z
      .array(
         appearance.extend({
            shape: z
               .enum(['cube', 'pillar', 'glass', 'cuboids'])
               .optional()
               .describe(
                  'Default cube. Pillar rotates with placement. Glass and cuboids require Fabric 1.21.1. Cuboids uses 1–32 painted boxes for static geometry and collision.'
               ),
            opacity: z.int().min(1).max(254).optional().describe('Glass alpha, 1–254. Default 96.'),
            slippery: z.boolean().optional().describe('Use 0.98 slipperiness for ice.'),
         })
      )
      .min(1)
      .max(64),
});

/** Resolve a batch of revision-bound block appearances.
 * @param blocks Workshop selections and export-only placement settings.
 * @returns Registrations and the selected workspace's Fabric contract.
 */
export function prepareBlocks(blocks: z.infer<typeof setRequest>['blocks']) {
   const space = currentSpace();
   if (!space?.target.startsWith('fabric:'))
      throw new UserError('Selecciona un proyecto de Fabric.');
   const { target, requirements } = contract({
      target: space.target,
      kind: 'block',
      rulesVersion: 1,
   });
   const entries = blocks.map(({ id, revision, variantId, stateId, shape, opacity, slippery }) => {
      const { family } = readModelSnapshot(id, revision);
      if (
         family.mod?.kind !== 'block' ||
         family.mod.target !== space.target ||
         family.mod.rulesVersion !== 1
      )
         throw new UserError(
            'Cada modelo debe tener un perfil de bloque v1 publicado en este proyecto.'
         );
      const parsed = blockSpec.safeParse(family.mod.spec);
      if (!parsed.success) throw new UserError('Completa la ficha de bloque de ' + id + '.');
      const { design } = selectModel(family, { variantId, stateId });
      if (opacity !== undefined && shape !== 'glass')
         throw new UserError('La opacidad requiere la forma glass.');
      if (!('cuboids' in design)) throw new UserError('Falta la geometría del bloque.');
      if (shape === 'cuboids') {
         if (space.target !== fabric1211.id || design.cuboids.length > 32)
            throw new UserError(
               'Usa Fabric 1.21.1 y hasta 32 prismas para una forma personalizada.'
            );
         checkDesign(design);
         return { spec: parsed.data, shape, slippery, design };
      }
      const problem = blockProblem(family, design);
      if (problem) throw new UserError(problem);
      const textures = blockTextures(
         design.cuboids[0],
         design.palette,
         shape === 'glass' ? (opacity ?? 96) : 255
      );
      return { spec: parsed.data, shape, slippery, textures };
   });
   return { entries, space, target, requirements };
}

/** Compile only confirmed publications, preserving their block settings and version.
 * @param request Workspace batch including appearance selections and export-only settings.
 * @param request.name Package display name.
 * @param request.revision Mod release counter.
 * @param request.blocks Revision-checked blocks from one namespace.
 * @returns Package bytes, requirements and a per-model audit manifest.
 */
export async function exportBlockSet(request: z.infer<typeof setRequest>) {
   const { entries, space, target, requirements } = prepareBlocks(request.blocks);
   const bytes = await fabricSet(request.name, entries, request.revision, target.version);
   const blocks = request.blocks.map((input, i) => {
      readModelSnapshot(input.id, input.revision);
      const spec = entries[i].spec;
      return {
         ...input,
         shape: input.shape ?? 'cube',
         opacity: input.shape === 'glass' ? (input.opacity ?? 96) : 255,
         spec,
         test:
            '/function ' + spec.namespace + ':test' + (entries.length === 1 ? '' : '/' + spec.path),
      };
   });
   return {
      bytes,
      workspace: space.id,
      release: target.version,
      requirements,
      blocks,
      warning:
         'Prueba cada función en un mundo plano nuevo. Reemplaza un suelo de 5 × 11. Evita instalar dos JAR con el mismo namespace.',
   };
}

/** Paint each face separately so the game can tile adjacent blocks and generate mipmaps.
 * @param box One validated solid 16³ cuboid.
 * @param palette Effective colors including the selected variant and state.
 * @param alpha Uniform opacity, fully opaque unless exporting glass.
 * @returns Six unshaded PNGs in outward face order.
 */
export function blockTextures(
   box: Cuboid,
   palette: Record<string, string>,
   alpha = 255
): Record<Side, Uint8Array> {
   const colors = new Map(
      Object.entries(palette).map(([key, hex]) => [
         key,
         Number.parseInt(hex.slice(1), 16) * 256 + alpha,
      ])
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
 * @returns Checked registry entry, builder and prepared artwork for packaging.
 */
export function prepareMod(request: z.infer<typeof modelModRequest>) {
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
   requireTarget(mod.target);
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
      if (!('entity' in builder)) throw new UserError('Selecciona un perfil de entidad.');
      const mesh = entityMesh(size, cuboids, palette, mod.spec.behavior);
      if (mod.kind === 'entity' && mod.spec.bindings) {
         mesh.motion = gameMotion(family, selected, structure, grid, mod.spec.bindings);
      }
      return { spec, mesh, build: builder.entity, details };
   }
   if (!('sound' in spec)) {
      if (!('item' in builder)) throw new UserError('Selecciona un perfil de artículo.');
      return {
         spec,
         item: modelGeometry({ ...info, ...family }, 'java', selected),
         build: builder.item,
         details,
      };
   }
   const program = mod.spec.behavior;
   const shape =
      program && usesColumn(family, design, program)
         ? blockMesh(size, cuboids, palette, program, structure)
         : undefined;
   return {
      spec,
      textures: shape ? undefined : blockTextures(cuboids[0], palette),
      shape,
      status,
      details,
   };
}

/** Package a single workshop publication with a saved profile or complete override.
 * @param request Selected revision and appearance.
 * @param request.id Published family UUID.
 * @param request.revision Expected revision, checked again after asynchronous compilation.
 * @param request.variantId Selected variant, defaulting to the original.
 * @param request.stateId Optional compatible condition.
 * @param request.mod Exact target, rule version, registry and complete settings if overriding.
 * @returns Archive bytes, pinned compatibility requirements and game test commands.
 */
export async function exportModelMod(request: z.infer<typeof modelModRequest>) {
   const { id, revision } = request;
   const prepared = prepareMod(request);
   const { details } = prepared;
   const { target } = details;
   if (prepared.mesh) {
      const { spec, mesh, build } = prepared;
      const bytes = await build(spec, mesh, revision, target.version);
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
   if (prepared.item) {
      const {
         spec,
         item: { geometry, png },
         build,
      } = prepared;
      const bytes = await build(spec, geometry, png, revision);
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
   const { spec, textures, shape, status } = prepared;
   const artwork = shape ?? textures;
   if (!artwork) throw new UserError('Falta la apariencia del bloque.');
   let bytes: Buffer;
   if (target.rulesVersion === 4) bytes = await fabricObjectBlock(spec, artwork, revision);
   else {
      if (!textures) throw new UserError('Faltan las texturas del bloque.');
      const pack = target.edition === 'java' ? fabricMod : bedrockAddon;
      bytes = await pack(spec, textures, revision, target.version);
   }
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
