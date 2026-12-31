import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { McpServer } from '@modelcontextprotocol/server';
import { compareVersions } from 'compare-versions';
import { z } from 'zod';

import manifest from '../../package.json' with { type: 'json' };
import { emptyMap, mapHeader, mapRequirement, serializeMap } from '../../shared/map.ts';
import { worldTypes } from '../../shared/overworld.ts';
import { exportWorld } from '../world/export.ts';
import { dataDir } from '../core/projects/database.ts';
import { litematic, mcstructure, UserError } from '../core/index.ts';
import { appVersion, placeId } from '../core/editing/map-schema.ts';
import { blockRequest, exportBlock, modTargets } from '../core/workshop/block-mod.ts';
import { modelArchive } from '../core/workshop/model-export.ts';
import { modelId, modelRevision, selection } from '../core/workshop/model-schema.ts';
import { readModel } from '../core/workshop/models.ts';
import { addition, failure, id, query, reply, revision } from './protocol.ts';
import { stored } from '../core/projects/queries.ts';

/** Write a new export in the managed directory without overwriting existing files.
 * @param id Validated project or model UUID.
 * @param extension File type selected by the tool.
 * @param bytes Encoded file contents.
 * @returns Source identifier, full path and byte count.
 */
function publish(
   id: string,
   extension: '.bsmap' | '.litematic' | '.mcstructure' | '.zip' | '.mcworld' | '.jar' | '.mcaddon',
   bytes: Buffer
) {
   if (dataDir === ':memory:')
      throw new UserError('La biblioteca temporal no admite exportaciones a disco.');
   const directory = join(dataDir, 'exports');
   const path = join(directory, id + '-' + randomUUID() + extension);
   mkdirSync(directory, { recursive: true });
   writeFileSync(path, bytes, { flag: 'wx' });
   return { id, path, bytes: bytes.length };
}

/**
 * Register game targets and edition-specific block, model, world, schematic and map exports.
 * @param server Host for discovery and handlers receiving an ID, appearance, block settings, edition, zone, revision or map requirement.
 * @returns Nothing.
 */
export function registerExport(server: McpServer): void {
   const model = {
      id,
      zone: placeId.optional(),
      revision: revision
         .optional()
         .describe(
            'Required for terrain projects. Use the revision the player approved to prevent exporting subsequent edits.'
         ),
   };
   server.registerTool(
      'list_mod_targets',
      {
         description:
            'List installed supported Fabric profiles and supported offline Bedrock catalogs for block export. Java compilation requires javac from JDK 21+. The fabricApi field is the runtime minimum, not an installation check.',
         annotations: query,
         inputSchema: z.strictObject({}),
      },
      () => reply(modTargets)
   );
   server.registerTool(
      'export_block_mod',
      {
         description:
            'Build a new installable Fabric JAR or Bedrock MCADDON for one published Minecraft block appearance. Requires a solid 16³ cuboid and a unique namespace per mod. Includes native material sounds, item, drops and an opt-in test function. Workshop media and animations are excluded. Returns the managed path and commands. Never installs or edits a save.',
         annotations: addition,
         inputSchema: blockRequest.extend({
            dryRun: z
               .boolean()
               .optional()
               .describe('Compile and check the package without saving an export.'),
         }),
      },
      async ({ dryRun = false, ...request }) => {
         try {
            const { bytes, ...info } = await exportBlock(request);
            return reply(() => ({
               ...info,
               dryRun,
               ...(dryRun
                  ? { id: request.id, bytes: bytes.length }
                  : publish(request.id, `.${info.format}`, bytes)),
            }));
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'export_model',
      {
         description:
            'On request export ONE static appearance from a published family as rest geometry and PNG in a new ZIP. Textured cuboids retain their face artwork. Defaults to base. Java block/item geometry fits within one block and reports its scale. Bedrock entity geometry uses 16 pixels per block. No animations, registration, behavior or installable pack. Does not integrate or verify the element in-game.',
         annotations: addition,
         inputSchema: z.strictObject({
            id: modelId,
            revision: modelRevision,
            selection: selection.optional(),
            edition: z.enum(['java', 'bedrock']),
         }),
      },
      ({ id, revision, edition, selection }) =>
         reply(() => {
            const model = readModel(id, revision);
            const { bytes, ...details } = modelArchive(model, edition, selection);
            return {
               ...publish(id, '.zip', bytes),
               ...details,
               edition,
               revision,
               scope: 'static-assets',
            };
         })
   );
   server.registerTool(
      'export_world',
      {
         description:
            'Export the complete reviewed project as a new Creative world in its own edition. Java returns a ZIP with one folder for saves. Bedrock returns an importable .mcworld. Includes saved blocks and figures. Defaults to the saved terrain with edits when present, otherwise flat. Other chunks generate on play. Does not copy player data, notes, live physics or the rest of a source save. Returns the path, spawn and vertical offset for the project.',
         annotations: addition,
         inputSchema: {
            id,
            revision,
            type: z
               .enum(worldTypes)
               .optional()
               .describe(
                  'Use terrain for the saved fragment including cuts, flat for grass with four base layers plus underground depth, or void for no ground.'
               ),
         },
      },
      async ({ id, revision, type }, { mcpReq: { signal } }) => {
         try {
            const { bytes, format, ...details } = await exportWorld(id, revision, signal, type);
            return reply(() => ({ ...publish(id, `.${format}`, bytes), ...details, revision }));
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'export_litematic',
      {
         description:
            'Java only. After user approval write a new .litematic for the model or a named zone and return its local path. Terrain and preview excavations are excluded. World projects anchor layers.seaLevel at the placement origin. Local plans keep their original offsets. Existing files and game worlds are untouched.',
         annotations: addition,
         inputSchema: model,
      },
      ({ id, zone, revision }) =>
         reply(() => publish(id, '.litematic', litematic(id, zone, revision)))
   );
   server.registerTool(
      'export_mcstructure',
      {
         description:
            'Bedrock only. After user approval export saved geometry and supported figures for the full model or one zone as a new local .mcstructure file. Terrain and preview excavations are excluded. The minimum occupied corner is the structure origin. Returns its absolute path. Existing files and game worlds are untouched.',
         annotations: addition,
         inputSchema: model,
      },
      ({ id, zone, revision }) =>
         reply(() => publish(id, '.mcstructure', mcstructure(id, zone, revision)))
   );
   server.registerTool(
      'export_map',
      {
         description:
            'Write all saved zones, points and notes as .bsmap JSON without blocks or progress. Returns the local path and minimum Blocksmith version. Report any compatibilityWarning. For geometry use export_litematic on Java or export_mcstructure on Bedrock.',
         annotations: addition,
         inputSchema: {
            id,
            minAppVersion: appVersion
               .optional()
               .describe(
                  'Require a newer Blocksmith release for this file only. Use an exact semantic version at least as high as minAppVersion from get_map.'
               ),
         },
      },
      ({ id, minAppVersion }) =>
         reply(() => {
            const map = stored(id).map ?? emptyMap;
            const minimum = mapHeader(map).minAppVersion;
            if (minAppVersion && compareVersions(minAppVersion, minimum) < 0)
               throw new UserError(`El archivo debe requerir Blocksmith ${minimum} o posterior.`);
            const file = { ...map, minAppVersion: minAppVersion ?? minimum };
            return {
               ...publish(id, '.bsmap', Buffer.from(serializeMap(file))),
               minAppVersion: file.minAppVersion,
               compatibilityWarning: mapRequirement(file, manifest.version).error,
            };
         })
   );
}
