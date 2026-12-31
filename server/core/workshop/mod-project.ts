import { zipSync } from 'fflate';
import { PNG } from 'pngjs';
import { z } from 'zod';

import { blockSpec } from '../../../shared/block-mod.ts';
import { fabric1_21_1 } from '../../../shared/mod-releases.ts';
import { blockFiles, manifest } from '../../game/mods/fabric.ts';
import { entrypoint } from '../../game/mods/fabric-runtime.ts';
import { toolFiles, toolSpec } from '../../game/mods/fabric-tools.ts';
import { json } from '../../game/mods/pack.ts';
import { UserError } from '../limits.ts';
import { projections } from './appearance-review.ts';
import { appearance, prepareBlocks, setRequest } from './block-mod.ts';
import { selectModel } from './model-schema.ts';
import { readModelSnapshot } from './models.ts';

export const projectRequest = setRequest.extend({
   namespace: blockSpec.shape.namespace,
   blocks: setRequest.shape.blocks.optional(),
   tools: z
      .array(appearance.extend({ spec: toolSpec }))
      .min(1)
      .max(32)
      .optional(),
});
type Request = z.infer<typeof projectRequest>;

/** Use the exact front projection reviewed in the workshop for handheld items.
 * @param input Selected item publication and native tool settings.
 * @returns Native tool specification and transparent PNG.
 */
function prepareTool(input: NonNullable<Request['tools']>[number]) {
   const { family } = readModelSnapshot(input.id, input.revision);
   const { design } = selectModel(family, { variantId: input.variantId, stateId: input.stateId });
   if (
      family.style !== 'minecraft' ||
      family.purpose?.category !== 'item' ||
      design.size[0] !== 16 ||
      design.size[1] !== 16 ||
      design.size[2] !== 1
   )
      throw new UserError(
         'Usa un objeto Minecraft de 16 × 16 × 1. Puedes crearlo con useInventorySprite.'
      );
   return { spec: input.spec, png: PNG.sync.write(projections(design).front) };
}

/** Assemble a single Fabric mod from revision-bound workshop publications.
 * @param request Project package selections.
 * @param request.namespace Shared registry namespace.
 * @param request.name Mod title.
 * @param request.revision Independent package version counter.
 * @param request.blocks Optional block registrations with export-only shapes.
 * @param request.tools Optional native tool registrations and sprites.
 * @returns JAR, requirements and commands, after rechecking every revision.
 */
export async function exportModProject(request: Request) {
   const { namespace, name, revision, blocks = [], tools = [] } = request;
   const { entries, space, requirements } = prepareBlocks(blocks);
   if (space.target !== fabric1_21_1.id)
      throw new UserError('El proyecto debe usar Fabric 1.21.1.');
   const items = tools.map(prepareTool);
   const members = [
      ...entries.map(({ spec }, i) => ({ ...blocks[i], kind: 'block', spec })),
      ...items.map(({ spec }, i) => ({ ...tools[i], kind: 'item', spec })),
   ];
   if (!members.length) throw new UserError('Incluye al menos una publicación.');
   if (
      entries.some(({ spec }) => spec.namespace !== namespace) ||
      new Set(members.map(({ spec }) => spec.path)).size !== members.length
   )
      throw new UserError('Usa un namespace común y un path único por elemento.');
   const lang = json(
      Object.fromEntries(
         members.map(({ kind, spec }) => [kind + '.' + namespace + '.' + spec.path, spec.name])
      )
   );
   const main: string[] = [],
      client: string[] = [];
   const files: Record<string, Uint8Array> = {};
   if (entries.length) {
      main.push(entrypoint(namespace));
      if (entries.some((e) => e.shape === 'glass')) client.push(entrypoint(namespace) + '$Client');
      Object.assign(files, await blockFiles(entries, fabric1_21_1));
   }
   if (items.length) {
      const generated = await toolFiles(namespace, items);
      main.push(generated.main);
      Object.assign(files, generated.files);
   }
   const bytes = Buffer.from(
      zipSync({
         ...manifest({ namespace, name }, revision, fabric1_21_1, { main, client }, lang, {
            kind: 'project',
            rulesVersion: 1,
         }),
         ...files,
      })
   );
   for (const ref of members) readModelSnapshot(ref.id, ref.revision);
   return {
      bytes,
      workspace: space.id,
      target: space.target,
      requirements,
      namespace,
      revision,
      members: members.map((member) => ({
         ...member,
         command: '/give @s ' + namespace + ':' + member.spec.path,
      })),
      verification: 'compiled',
   };
}
