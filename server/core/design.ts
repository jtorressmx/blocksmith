import { guideSource, mcpBuild } from '../mcp-build.ts';
import { SEA_LEVEL } from '../../shared/layers.ts';

export const heightInstructions = `Use absolute Y within project layers. Flat terrain Y=${SEA_LEVEL}, feet Y=${SEA_LEVEL + 1}. Preserve local coordinates when layers are absent. Check list_versions.terrain.sources first. For an existing world use list_saved_worlds with its edition and create_project.world.save with the same version. A seed generates new vanilla terrain using the selected edition. If Bedrock lists only save, use manage_bedrock_server status and ask before installing. Bedrock terrain inspection uses native states, with secondary liquids after +. Inspect terrain.targetXZ and inspect_terrain columns for elevation and water depth. Check read_region layer original, terrain or model before editing. Preserve existing structures. Use edit_blocks terrain:clear with from, to and optional only IDs to remove obstructions inside the footprint. Use terrain:restore to undo those cuts without touching construction. Build real floors below grade. Render the site and modelOnly:true separately. Show the result and wait for acceptance. Pass the approved revision to export_mcstructure on Bedrock or export_litematic on Java. Check list_versions.worldFormat before using export_world with the approved revision. Choose terrain for a saved site, flat for ground with room for basements or void for no ground. Apply offsetY to project coordinates in the exported world. Terrain and cuts are included only in terrain worlds, never in model files.`;

/**
 * Load the architecture skill shared by Node and the desktop bundle.
 * No inputs. The location is independent of the client working directory.
 * @returns The instructions without the local skill discovery metadata.
 */
function readGuide(): string {
   const source = guideSource;
   const end = source.indexOf('\n---\n');
   if (!source.startsWith('---\n') || end < 0 || !source.slice(end + 5).trim())
      throw new Error('Falta la guía de construcción de Blocksmith.');
   return 'Active Blocksmith MCP ' + mcpBuild + '.\n\n' + source.slice(end + 5).trim();
}

export const architectureGuide = readGuide();
export const creationGuide = architectureGuide + '\n\n' + heightInstructions;
