import { compareVersions } from 'compare-versions';

import release from '../mcp.json' with { type: 'json' };
import type { AgentStatus } from '../shared/agents.ts';

export type McpIdentity = {
   version: string;
   contract?: number;
   tools: Set<string>;
   development: boolean;
};

const base = [
   'create_project',
   'duplicate_project',
   'edit_blocks',
   'export_litematic',
   'inspect_project',
   'list_projects',
   'list_versions',
   'read_region',
   'rename_project',
   'search_blocks',
   'undo_edit',
];
const entities = [...base, 'set_entities'];
const drafts = [
   ...entities,
   'commit_preview',
   'get_design_guide',
   'render_project',
   'review_project',
   'search_references',
];
const maps = [...drafts, 'edit_map', 'export_map', 'get_map', 'import_map'];
const live = [...maps, 'report_activity'];
const views = [...live, 'view_first_person'];
const materials = [...views, 'plan_palette'];
const activity = [...materials, 'finish_activity'];
const bedrock = [...activity, 'export_mcstructure'];
const terrain = [...bedrock, 'inspect_terrain', 'list_saved_worlds'];
const worlds = [...bedrock, 'export_world'];
const current = [
   ...worlds,
   'inspect_terrain',
   'list_saved_worlds',
   'manage_bedrock_server',
   'open_world',
   'inspect_world_area',
   'prepare_world_area',
   'close_world',
   'load_saved_chunks',
];

const history = new Map<string, string[]>();
for (const [versions, tools] of [
   ['0.0.0 0.1.0 0.2.0 0.3.0 0.4.0 0.4.1 0.5.0 0.6.0 1.0.0 1.1.0 1.2.0 1.3.0 1.4.0', base],
   ['1.5.0 1.6.0 1.7.0', entities],
   ['1.8.0 1.9.0 2.0.0', drafts],
   ['2.1.0 2.2.0 2.2.1 2.3.0', maps],
   ['2.4.0', live],
   ['2.5.0', views],
   ['2.6.0 2.7.0', materials],
   ['2.8.0', activity],
   ['2.10.0 2.11.0', terrain],
   ['2.12.0 2.13.0', worlds],
] as const)
   for (const version of versions.split(' ')) history.set(version, tools);

/** Look up the tagged server baseline when a legacy installation has no readable tool inventory.
 * @param version Release advertised by the historical server.
 * @returns Known tools or undefined for an unrecognized release.
 */
export function legacyTools(version: string) {
   return history.get(version);
}

/** Compare observed tools and the project storage contract independently of app version ordering.
 * @param installed Verified metadata for the registered local server.
 * @param bundled Server build provided by the current checkout or installed application.
 * @returns Compatibility, missing capabilities and suggested action for this registration.
 */
export function compatibility(
   installed: McpIdentity,
   bundled: string
): Pick<AgentStatus, 'state' | 'detail' | 'version' | 'compatibility'> {
   const { version, contract, tools } = installed;
   const required = [...maps, 'export_mcstructure'];
   const unsupported =
      contract !== undefined ? contract !== release.contract : !history.has(version);
   if (unsupported || required.some((name) => !tools.has(name)))
      return {
         version,
         state: 'outdated',
         compatibility: 'incompatible',
         detail: unsupported
            ? 'No se reconoce el formato de proyectos de este MCP.'
            : 'Faltan herramientas para editar proyectos con mapas, entidades o Bedrock.',
      };
   const missing = current.filter((name) => !tools.has(name));
   if (missing.length)
      return {
         version,
         state: 'outdated',
         compatibility: 'partial',
         detail: missing.includes('inspect_terrain')
            ? 'Falta la lectura de terreno. Evita editar proyectos con terreno desde este MCP.'
            : missing.includes('load_saved_chunks')
              ? 'Falta la carga de chunks guardados en proyectos existentes.'
              : 'Faltan herramientas: ' + missing.join(', ') + '.',
      };
   if (version === bundled) return { version, state: 'installed', compatibility: 'current' };
   if (compareVersions(version, bundled) < 0)
      return { version, state: 'outdated', compatibility: 'update' };
   return { version, state: 'installed', compatibility: 'compatible' };
}
