import { compareVersions } from 'compare-versions';

import type { AgentStatus } from '../../shared/agents.ts';

export type McpIdentity = {
   version: string;
   contract?: number;
   tools: Set<string>;
   development: boolean;
};

const supportedContracts = new Set([1, 2, 3, 4, 5, 6]);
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
const workshop = [
   [
      'modelos 3D',
      [
         'list_model_libraries',
         'list_models',
         'inspect_model',
         'plan_model',
         'plan_project_style',
         'review_project_style',
         'get_vanilla_reference',
         'review_texture_tiling',
         'apply_model_material',
         'review_model_context',
         'inspect_model_plan',
         'discard_model_plan',
         'preview_model',
         'review_model',
         'publish_model',
         'export_model',
      ],
   ],
   ['animaciones', ['edit_animation', 'review_animation']],
   ['comportamientos', ['edit_behavior', 'review_behavior']],
   [
      'mods y complementos',
      [
         'list_mod_targets',
         'get_mod_rules',
         'get_mod_catalog',
         'search_mod_api',
         'search_mod_resources',
         'configure_entity',
         'export_model_mod',
         'export_block_mod',
         'export_block_set',
         'export_mod_project',
      ],
   ],
   ['sonidos', ['list_sound_assets', 'import_sound', 'edit_sound', 'review_sound']],
   [
      'efectos visuales',
      ['list_effect_assets', 'import_effect_asset', 'edit_effect', 'review_effect'],
   ],
] as const;
const current = [
   ...worlds,
   'inspect_terrain',
   'list_saved_worlds',
   'manage_bedrock_server',
   'open_world',
   'inspect_world_area',
   'inspect_saved_blocks',
   'prepare_world_area',
   'close_world',
   'load_saved_chunks',
   'set_session_task',
   'list_workspaces',
   'select_workspace',
   'create_workspace',
   ...workshop.flatMap(([, names]) => [...names]),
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

/** Check whether the desktop can read the storage format used by an identified server.
 * @param installed Observed MCP version and optional storage contract.
 * @returns Whether the contract or historical release is recognized.
 */
function knownStorage({ contract, version }: McpIdentity): boolean {
   return contract === undefined ? history.has(version) : supportedContracts.has(contract);
}

/** Compare releases independently of whether an older server offers today's tools.
 * @param installed Verified identity of the server currently registered.
 * @param bundled Full version of the MCP supplied by the app.
 * @returns Whether the installed server can be switched without downgrading its release.
 */
export function canUpgrade(installed: McpIdentity, bundled: string): boolean {
   return (
      knownStorage(installed) &&
      installed.version !== bundled &&
      compareVersions(installed.version, bundled) <= 0
   );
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
   const { version, tools } = installed;
   const required = [
      'create_project',
      'inspect_project',
      'edit_blocks',
      'read_region',
      'commit_preview',
   ];
   const unsupported = !knownStorage(installed);
   const expectedContract = Number(/\+c(\d+)\./.exec(bundled)?.[1]);
   const differentContract = expectedContract >= 6 && installed.contract !== expectedContract;
   if (unsupported || differentContract || required.some((name) => !tools.has(name)))
      return {
         version,
         state: 'outdated',
         compatibility: 'incompatible',
         detail: unsupported
            ? 'No se reconoce el formato de proyectos de este MCP.'
            : differentContract
              ? 'Actualiza el MCP y vuelve a conectar el agente para usar el formato de proyectos actual.'
              : 'Faltan herramientas para inspeccionar, editar o guardar proyectos.',
      };
   const missing = current.filter((name) => !tools.has(name));
   if (missing.length) {
      const features = [
         !tools.has('set_session_task') && 'identificación de sesiones',
         !tools.has('set_entities') && 'entidades',
         !tools.has('edit_map') && 'mapas',
         !tools.has('export_mcstructure') && 'Bedrock',
         !tools.has('export_world') && 'exportación de mundos',
         !tools.has('inspect_terrain') && 'terreno',
         !tools.has('load_saved_chunks') && 'carga de chunks',
         ...workshop
            .filter(([, names]) => names.some((name) => !tools.has(name)))
            .map(([label]) => label),
      ].filter(Boolean);
      return {
         version,
         state: 'outdated',
         compatibility: 'partial',
         detail:
            'Funciones pendientes de actualización: ' +
            (features.length ? features : missing).join(', ') +
            '.' +
            (!tools.has('inspect_terrain')
               ? ' Evita editar proyectos con terreno desde este MCP.'
               : ''),
      };
   }
   if (version === bundled) return { version, state: 'installed', compatibility: 'current' };
   if (compareVersions(version, bundled) < 0)
      return { version, state: 'outdated', compatibility: 'update' };
   return { version, state: 'installed', compatibility: 'compatible' };
}
