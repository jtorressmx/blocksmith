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
import { landscape } from '../world/landscape.ts';
import { currentSpace, dataDir } from '../core/projects/database.ts';
import { litematic, mcstructure, UserError } from '../core/index.ts';
import { appVersion, placeId } from '../core/editing/map-schema.ts';
import { modKind } from '../../shared/mod-rules.ts';
import { describeRules, modReleases, modTargets, ruleQuery } from '../game/mods/rules.ts';
import {
   blockRequest,
   exportBlock,
   exportBlockSet,
   modelModRequest,
   exportModelMod,
   setRequest,
} from '../core/workshop/block-mod.ts';
import { modelArchive } from '../core/workshop/model-export.ts';
import { exportModProject, projectRequest } from '../core/workshop/mod-project.ts';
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
   const directory = join(dataDir, 'exports', currentSpace()?.id ?? '');
   const path = join(directory, id + '-' + randomUUID() + extension);
   mkdirSync(directory, { recursive: true });
   writeFileSync(path, bytes, { flag: 'wx' });
   return { id, path, bytes: bytes.length };
}

const dryRun = z
   .boolean()
   .optional()
   .describe('Compile and check the package without saving an export.');

/** Share the managed file boundary between the versioned tool and the legacy block tool.
 * @param request Parsed family revision with explicit settings or a saved pin.
 * @param checkOnly Whether to stop after assembling and checking the archive.
 * @returns Package metadata, test commands and, on a real export, a unique path.
 */
async function packageMod(
   request: z.infer<typeof modelModRequest> | z.infer<typeof blockRequest>,
   checkOnly = false
) {
   try {
      const { bytes, ...info } = await ('target' in request
         ? exportBlock(request)
         : exportModelMod(request));
      return reply(() => ({
         ...info,
         dryRun: checkOnly,
         ...(checkOnly
            ? { id: request.id, bytes: bytes.length }
            : publish(request.id, `.${info.format}`, bytes)),
      }));
   } catch (error) {
      return failure(error);
   }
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
            'Within the selected release if any, list static Minecraft export profiles by default. Use view releases to group catalog availability and export contracts by exact Java Fabric or Bedrock release. kind filters export capabilities only. Use catalog-enabled IDs for API searches and a listed export revision for get_mod_rules.',
         annotations: query,
         inputSchema: z.strictObject({
            kind: modKind.optional(),
            view: z
               .enum(['profiles', 'releases'])
               .optional()
               .describe(
                  'Default profiles preserves the flat export list. Releases lists all game versions with catalog and export capabilities.'
               ),
         }),
      },
      ({ kind, view }) =>
         reply(() =>
            (view === 'releases' ? modReleases(kind) : modTargets(kind)).filter(
               (item) => !currentSpace() || item.id === currentSpace()?.target
            )
         )
   );
   server.registerTool(
      'get_mod_rules',
      {
         description:
            'Read the exact spec JSON Schema, geometry, action bindings, units, dependencies, animal presets, v3 animation triggers, constraints and example for a target, rulesVersion and kind from list_mod_targets. Use the example shape in preview_model.mod and replace its identifiers. Catalog links to the release-specific API or component bindings. Additional discoveries do not extend this contract.',
         annotations: query,
         inputSchema: ruleQuery,
      },
      (query) => reply(() => describeRules(query))
   );
   server.registerTool(
      'export_model_mod',
      {
         description:
            'Build one published block, passive entity or animal with native actions and loot (v2) or event-driven joint animations (v3) as a Fabric JAR or Bedrock MCADDON. Omit mod to use its saved target, rulesVersion and spec. An explicit mod must be complete and respect any pin. dryRun compiles without publishing a file. Returns requirements and test commands. Never installs or edits worlds.',
         annotations: addition,
         inputSchema: modelModRequest.extend({ dryRun }),
      },
      ({ dryRun, ...request }) => packageMod(request, dryRun)
   );
   server.registerTool(
      'export_mod_project',
      {
         description:
            'Compile selected Fabric 1.21.1 publications into one JAR. Use one namespace and distinct paths. Supply blocks as in export_block_set, ores for veins of those cubes in new Overworld chunks, tools as 16×16×1 Minecraft items plus spec, or entities with published v1–3 pins. Only v1 entities accept hostile (player targeting, melee, XP, optional boss bar, hit sound and particles). Native tool tiers set durability and repair. Settings apply to this export only. dryRun skips file output. Optional gameTest runs the generated JAR in a temporary offline server before returning, including on dryRun. No client rendering or installation.',
         annotations: addition,
         inputSchema: projectRequest.extend({ dryRun }),
      },
      async ({ dryRun = false, ...input }, { mcpReq: { signal } }) => {
         try {
            const { bytes, ...info } = await exportModProject(input, signal);
            return reply(() => ({
               ...info,
               dryRun,
               ...(dryRun ? { bytes: bytes.length } : publish(info.workspace, '.jar', bytes)),
            }));
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'export_block_set',
      {
         description:
            'Compile 1–64 published v1 Fabric blocks of this project into one JAR using their saved specs. Requires one shared namespace and distinct paths. Optional export-only pillar axes, ice friction and, for 1.21.1, glass or static cuboids with matching collision. See get_mod_rules.blockSet. Does not include entities, custom sounds or world generation. dryRun compiles in temporary storage.',
         annotations: addition,
         inputSchema: setRequest.extend({ dryRun }),
      },
      async ({ dryRun = false, ...input }) => {
         try {
            const { bytes, ...info } = await exportBlockSet(input);
            return reply(() => ({
               ...info,
               dryRun,
               ...(dryRun ? { bytes: bytes.length } : publish(info.workspace, '.jar', bytes)),
            }));
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'export_block_mod',
      {
         description:
            'Compatibility tool for one published solid 16³ block using rules v1 and an explicit spec. Uses the same builder as export_model_mod. Use the latter for saved settings or entities.',
         annotations: addition,
         inputSchema: blockRequest.extend({ dryRun }),
      },
      ({ dryRun, ...request }) => packageMod(request, dryRun)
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
            'Export a reviewed project as a new world, Creative by default. Java returns a ZIP with one folder for saves. Bedrock returns an importable .mcworld. Includes saved blocks and figures. Defaults to the saved terrain with edits when present, otherwise flat. For Bedrock void exports on absolute layers without saved terrain, scripts can supply a landscape and game mode up to 1024 combined chunks. The reviewed blocks take precedence. The landscape only exists in the archive. Other chunks generate on play. Does not copy player data, notes, live physics or the rest of a source save. Returns the path, spawn and vertical offset for the project.',
         annotations: addition,
         inputSchema: {
            id,
            revision,
            landscape: landscape.optional(),
            type: z
               .enum(worldTypes)
               .optional()
               .describe(
                  'Use terrain for the saved fragment including cuts, flat for grass with four base layers plus underground depth, or void for no ground.'
               ),
         },
      },
      async ({ id, revision, type, landscape }, { mcpReq: { signal } }) => {
         try {
            const { bytes, format, ...details } = await exportWorld(
               id,
               revision,
               signal,
               type,
               landscape
            );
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
