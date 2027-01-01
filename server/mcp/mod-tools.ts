import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { modCatalogs, type FabricTarget } from '../../shared/mod-releases.ts';
import { UserError } from '../core/limits.ts';
import {
   bedrockApi,
   bedrockOverview,
   bedrockResources,
   describeBedrock,
   openBedrock,
   searchBedrockApi,
   searchBedrockResources,
} from '../game/mods/catalog/bedrock/library.ts';
import { bedrockId, kinds } from '../game/mods/catalog/bedrock/schema.ts';
import { type Catalog, openCatalog } from '../game/mods/catalog/library.ts';
import { resourceQuery, searchResources } from '../game/mods/catalog/lookup.ts';
import { catalogQuery, describeCatalog } from '../game/mods/catalog/overview.ts';
import { apiQuery, searchApi } from '../game/mods/catalog/symbols.ts';
import { modArchives } from '../mcp-build.ts';
import { query, reply } from './protocol.ts';

const target = z
   .enum(modCatalogs.map((r) => r.id))
   .describe('Exact ID with catalog true in list_mod_targets, view releases.');
const overview = catalogQuery.extend({ target });
const resources = resourceQuery.extend({ target });
const api = apiQuery.extend({ target, kind: kinds.optional() });
const bedrockSnapshots = new Map<string, ReturnType<typeof openBedrock>>();

/** Route a request to the exact edition and reject mismatched search filters.
 * @param request Tool arguments with the shared release identifier.
 * @param java Validated Java query schema.
 * @param bedrock Validated Bedrock query schema.
 * @param javaAction Query implementation receiving a Fabric inventory and typed parameters.
 * @param bedrockAction Query implementation receiving a Bedrock inventory and typed parameters.
 * @returns Result of the selected edition.
 */
function lookup<
   J extends { target: FabricTarget },
   B extends { target: z.infer<typeof bedrockId> },
>(
   request: { target: string },
   java: z.ZodType<J>,
   bedrock: z.ZodType<B>,
   javaAction: (c: Catalog, q: J) => unknown,
   bedrockAction: (c: ReturnType<typeof openBedrock>, q: B) => unknown
) {
   if (request.target.startsWith('bedrock:')) {
      const parsed = bedrock.safeParse(request);
      if (!parsed.success)
         throw new UserError(
            'Usa filtros de Bedrock. Las opciones de JVM y Fabric solo se aplican a Java.'
         );
      const id = parsed.data.target;
      let snapshot = bedrockSnapshots.get(id);
      if (!snapshot) {
         snapshot = openBedrock(id, modArchives[id]);
         bedrockSnapshots.set(id, snapshot);
      }
      return bedrockAction(snapshot, parsed.data);
   }
   const parsed = java.safeParse(request);
   if (!parsed.success) throw new UserError('Los filtros no corresponden al catálogo de Fabric.');
   return javaAction(catalog(parsed.data.target), parsed.data);
}

const snapshots = new Map<FabricTarget, Catalog>();

/** Lazily decode one immutable inventory shared across protocol sessions.
 * @param target Exact catalog ID validated by the tool schema.
 * @returns Verified release-specific inventory.
 */
function catalog(target: FabricTarget) {
   let snapshot = snapshots.get(target);
   if (!snapshot) {
      snapshot = openCatalog(target, modArchives[target]);
      snapshots.set(target, snapshot);
   }
   return snapshot;
}

/** Register read-only mod development discovery for both protocol revisions.
 * @param server Host receiving catalog, symbol and resource queries.
 * @returns Nothing.
 */
export function registerModCatalog(server: McpServer): void {
   server.registerTool(
      'get_mod_catalog',
      {
         description:
            'Explore a pinned Fabric or Bedrock library. Discover catalog IDs via list_mod_targets with view releases. Overview gives topics, scope, versions and coverage. Use modules or registries for paged source indexes, bindings for exact exporter links, composition for projectile hits, kill reactions, drops and recipes. Bedrock 1.26.70 composition also covers custom flight, item use, filtered impacts and large landscapes with server-tested restrictions. Only get_mod_rules defines automatic exports.',
         annotations: query,
         inputSchema: overview,
      },
      (request) =>
         reply(() =>
            lookup(request, catalogQuery, bedrockOverview, describeCatalog, describeBedrock)
         )
   );
   server.registerTool(
      'search_mod_api',
      {
         description:
            'For Bedrock use module, owner, name, kind, symbol, ancestors or detail for stable TypeScript declarations and privileges. Java-only filters include JVM descriptors, visibility, status and side. For Fabric, find classes, methods, constructors, fields and Fabric events with callback payloads. Filter by topic, owner, name, descriptor, module, physical side or export status. Public and protected declarations by default. Check ownerVisibility, surface and synthetic flags. Use symbol or detail for JVM and intermediary signatures, generics and available Yarn notes. Use nextOffset for more. A discovery is not a supported export or an in-game verification.',
         annotations: query,
         inputSchema: api,
      },
      (request) => reply(() => lookup(request, apiQuery, bedrockApi, searchApi, searchBedrockApi))
   );
   server.registerTool(
      'search_mod_resources',
      {
         description:
            'For Bedrock use registry component, command, molang, block_state, recipe, schema, sound_event or another registry from get_mod_catalog. For historical and beta references use script_reference with references set to a script_module ID, e.g. @minecraft/server_2.13.0-beta. For Java search the selected release for registry IDs, tags, block states, components, recipes, loot, world generation, commands and packets by ID, English or Mexican Spanish name, registry or references. Use detail for data and nested tag members, nextOffset for more. Based on built-in resources and Fabric conventions, independent of local worlds and user-installed mods.',
         annotations: query,
         inputSchema: resources,
      },
      (request) =>
         reply(() =>
            lookup(
               request,
               resourceQuery,
               bedrockResources,
               searchResources,
               searchBedrockResources
            )
         )
   );
}
