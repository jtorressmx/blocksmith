import { zipSync } from 'fflate';
import { PNG } from 'pngjs';
import { z } from 'zod';

import { blockSpec } from '../../../shared/block-mod.ts';
import { fabric1_21_1 } from '../../../shared/mod-releases.ts';
import { blockFiles, entityFiles, manifest } from '../../game/mods/fabric.ts';
import { entityEntrypoints, speciesPaths } from '../../game/mods/fabric-entity.ts';
import { gameTest, type Probe } from '../../game/mods/fabric-gametest.ts';
import { hostileSpec } from '../../game/mods/fabric-hostile.ts';
import { oreSpec } from '../../game/mods/fabric-ores.ts';
import { entrypoint } from '../../game/mods/fabric-runtime.ts';
import { toolFiles, toolSpec } from '../../game/mods/fabric-tools.ts';
import { json } from '../../game/mods/pack.ts';
import { UserError } from '../limits.ts';
import { projections } from './appearance-review.ts';
import { appearance, prepareBlocks, prepareMod, setRequest } from './block-mod.ts';
import { selectModel } from './model-schema.ts';
import { readModelSnapshot } from './models.ts';

export const projectRequest = setRequest.extend({
   namespace: blockSpec.shape.namespace,
   gameTest: z
      .boolean()
      .optional()
      .describe(
         'Run isolated server GameTests offline before returning. Requires cached Gradle 9.9.2, Loom 1.15.5, Yarn and Fabric for 1.21.1, JDK 21. Allow several minutes.'
      ),
   blocks: setRequest.shape.blocks.optional(),
   ores: z.array(oreSpec).min(1).max(16).optional(),
   entities: z
      .array(appearance.extend({ hostile: hostileSpec.optional() }))
      .min(1)
      .max(8)
      .optional(),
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
 * @param request.ores Optional placement definitions referencing selected full cubes.
 * @param request.entities Optional published creatures with independent renderer and behavior.
 * @param request.tools Optional native tool registrations and sprites.
 * @param request.gameTest Whether to run the generated server test suite.
 * @param signal MCP cancellation signal.
 * @returns JAR, requirements and commands, after rechecking every revision.
 */
export async function exportModProject(request: Request, signal: AbortSignal) {
   const { namespace, name, revision, blocks = [], tools = [], entities = [] } = request;
   const { entries, space, requirements } = prepareBlocks(blocks);
   const ores = request.ores ?? [];
   if (
      new Set(ores.map((o) => o.block)).size !== ores.length ||
      ores.some(
         (o) => !entries.some((e) => e.spec.path === o.block && (e.shape ?? 'cube') === 'cube')
      )
   )
      throw new UserError('Cada veta debe usar un cubo distinto incluido en blocks.');
   if (space.target !== fabric1_21_1.id)
      throw new UserError('El proyecto debe usar Fabric 1.21.1.');
   const items = tools.map(prepareTool);
   const creatures = entities.map(({ hostile, ...input }) => {
      const prepared = prepareMod(input);
      if (!prepared.mesh || prepared.spec.namespace !== namespace)
         throw new UserError('Selecciona una criatura publicada con el namespace del proyecto.');
      if (hostile && prepared.details.rulesVersion !== 1)
         throw new UserError('El combate requiere una criatura v1 sin comportamiento animal.');
      return { ...prepared, hostile };
   });
   const members = [
      ...entries.map(({ spec }, i) => ({ ...blocks[i], kind: 'block', spec })),
      ...items.map(({ spec }, i) => ({ ...tools[i], kind: 'item', spec })),
      ...creatures.map(({ spec }, i) => ({ ...entities[i], kind: 'entity', spec })),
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
   const probes: Probe[] = [];
   if (entries.length) {
      for (const entry of entries) {
         const top =
            entry.shape === 'cuboids'
               ? Math.max(...entry.design.cuboids.map((b) => b.at[1] + b.size[1]))
               : 16;
         probes.push({ kind: 'block', path: entry.spec.path, light: entry.spec.light, top });
      }
      for (const ore of ores) probes.push({ kind: 'ore', path: ore.block });
      main.push(entrypoint(namespace));
      if (entries.some((e) => e.shape === 'glass')) client.push(entrypoint(namespace) + '$Client');
      Object.assign(files, await blockFiles(entries, fabric1_21_1, ores));
   }
   if (items.length) {
      for (const { spec } of items) probes.push({ kind: 'item', path: spec.path, tier: spec.tier });
      const generated = await toolFiles(namespace, items);
      main.push(generated.main);
      Object.assign(files, generated.files);
   }
   for (const { spec, mesh, hostile } of creatures) {
      signal.throwIfAborted();
      probes.push({
         kind: 'entity',
         path: spec.path,
         health: spec.health,
         damage: hostile?.damage,
      });
      const { key } = speciesPaths(spec, true);
      const init = entityEntrypoints(key);
      main.push(...init.main);
      client.push(...init.client);
      Object.assign(files, await entityFiles(spec, mesh, true, hostile));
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
   signal.throwIfAborted();
   const tests = request.gameTest ? await gameTest(bytes, namespace, probes, signal) : undefined;
   signal.throwIfAborted();
   for (const ref of members) readModelSnapshot(ref.id, ref.revision);
   return {
      bytes,
      workspace: space.id,
      target: space.target,
      requirements,
      namespace,
      revision,
      ores,
      members: members.map((member) => ({
         ...member,
         command:
            (member.kind === 'entity' ? '/summon ' : '/give @s ') +
            namespace +
            ':' +
            member.spec.path,
      })),
      verification: tests ? 'server-gametest' : 'compiled',
      tests,
   };
}
