import type { McpServer } from '@modelcontextprotocol/server';

import { type Catalog, openCatalog } from '../game/mods/catalog/library.ts';
import { resourceQuery, searchResources } from '../game/mods/catalog/lookup.ts';
import { catalogQuery, describeCatalog } from '../game/mods/catalog/overview.ts';
import { apiQuery, searchApi } from '../game/mods/catalog/symbols.ts';
import { fabricArchive } from '../mcp-build.ts';
import { query, reply } from './protocol.ts';

let snapshot: Catalog | undefined;

/** Share one immutable release across protocol sessions. Takes no arguments.
 * @returns The verified Fabric inventory, lazily decoded on first use.
 */
function catalog() {
   return (snapshot ??= openCatalog(Buffer.from(fabricArchive, 'base64')));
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
            'Explore the pinned Java Fabric 1.21.1 library. Overview gives topics, scope, versions and coverage. Use modules or registries for paged source indexes, bindings for exact exporter links, composition for an attributed projectile hit, kill reaction, drop and recipe with negative test cases. Only get_mod_rules defines what can be exported.',
         annotations: query,
         inputSchema: catalogQuery,
      },
      (request) => reply(() => describeCatalog(catalog(), request))
   );
   server.registerTool(
      'search_mod_api',
      {
         description:
            'Find classes, methods, constructors, fields and Fabric events with callback payloads. Filter by topic, owner, name, descriptor, module, physical side or export status. Public and protected declarations by default. Check ownerVisibility, surface and synthetic flags. Use symbol or detail for JVM and intermediary signatures, generics and available Yarn notes. Use nextOffset for more. A discovery is not a supported export or an in-game verification.',
         annotations: query,
         inputSchema: apiQuery,
      },
      (request) => reply(() => searchApi(catalog(), request))
   );
   server.registerTool(
      'search_mod_resources',
      {
         description:
            'Search Java 1.21.1 registry IDs, tags, block states, components, recipes, loot, world generation, commands and packets by ID, English or Mexican Spanish name, registry or references. Use detail for data and nested tag members, nextOffset for more. Based on built-in resources and Fabric conventions, independent of local worlds and user-installed mods.',
         annotations: query,
         inputSchema: resourceQuery,
      },
      (request) => reply(() => searchResources(catalog(), request))
   );
}
