import {
   CLIENT_INFO_META_KEY,
   isCallToolResult,
   type McpRequestContext,
   McpServer,
} from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

import { UserError } from './core/limits.ts';
import {
   createSpace,
   defaultSpace,
   findSpace,
   inSpace,
   spaceDirectory,
   spaceInput,
} from './core/projects/database.ts';
import { record } from './game/resources/json.ts';
import { closeLiveSession } from './live/session.ts';
import { mcpBuild } from './mcp-build.ts';
import { announce } from './mcp-session.ts';
import { registerCatalog } from './mcp/catalog-tools.ts';
import { registerEdits } from './mcp/edit-tools.ts';
import { registerExport } from './mcp/export-tool.ts';
import { registerInspection } from './mcp/inspection-tools.ts';
import { registerLibrary } from './mcp/library-tools.ts';
import { registerMaps } from './mcp/map-tools.ts';
import { registerModCatalog } from './mcp/mod-tools.ts';
import { registerModels } from './mcp/model-tools.ts';
import { instructions, registerPrompt } from './mcp/prompt.ts';
import { addition, agentAudience, query, reply } from './mcp/protocol.ts';
import { registerReferences } from './mcp/reference-tools.ts';

/** Register the same Blocksmith tools, including mod discovery, for both stdio protocol eras.
 * @param context SDK context indicating which protocol era opened the connection.
 * @returns The host for this stdio connection.
 */
function createHost({ era }: McpRequestContext): McpServer {
   const host = new McpServer({ name: 'blocksmith', version: mcpBuild }, { instructions });
   let assigned: ReturnType<typeof findSpace> | undefined;
   const pinnedError =
      'Esta conexión ya tiene proyecto. Abre otra conexión para conservar tus borradores.';
   host.registerTool(
      'list_workspaces',
      {
         description:
            'List versioned projects, catalog targets, default assignment for new agents and current connection workspace. Each contains builds, maps, model libraries and media. Legacy is the previous shared library.',
         annotations: query,
         inputSchema: {},
      },
      () =>
         reply(() => ({
            ...spaceDirectory(),
            current: assigned === undefined ? null : (assigned?.id ?? 'legacy'),
         }))
   );
   host.registerTool(
      'select_workspace',
      {
         description:
            'Bind this connection to an existing project UUID or legacy before working. Omit id to use the desktop assignment. The selection stays fixed for this connection.',
         annotations: addition,
         inputSchema: { id: z.union([z.uuid(), z.literal('legacy')]).optional() },
      },
      ({ id }) =>
         reply(() => {
            if (assigned !== undefined && id && id !== (assigned?.id ?? 'legacy'))
               throw new UserError(pinnedError);
            if (assigned === undefined) assigned = findSpace(id ?? defaultSpace());
            return assigned ?? { id: 'legacy' };
         })
   );
   host.registerTool(
      'create_workspace',
      {
         description:
            'Create a named project using an exact target from list_workspaces, bind this unused connection and make it the default for new agents. Use only when asked for a new project.',
         annotations: addition,
         inputSchema: spaceInput,
      },
      (input) =>
         reply(() => {
            if (assigned !== undefined) throw new UserError(pinnedError);
            assigned = createSpace(input);
            return assigned;
         })
   );
   registerCatalog(host);
   registerModCatalog(host);
   registerReferences(host);
   registerLibrary(host);
   const closeModels = registerModels(host, era === 'modern');
   registerMaps(host);
   registerInspection(host);
   registerEdits(host);
   registerExport(host);
   registerPrompt(host);

   let session: ReturnType<typeof announce> | undefined;
   host.registerTool(
      'set_session_task',
      {
         title: 'Blocksmith activity',
         description:
            'Return the assigned workspace and show one short public summary per project or model, such as “Ampliando el pingüino”. Update when switching work. Use title:null when done. Keep private details and tool names out of the title. The connection and private drafts remain available.',
         annotations: addition,
         inputSchema: {
            title: z
               .string()
               .trim()
               .min(1)
               .max(80)
               .regex(/^[^\p{Cc}\p{Cf}]+$/u)
               .nullable(),
         },
      },
      ({ title }) =>
         reply(() => ({
            workspace: assigned ?? { id: 'legacy' },
            task: title,
            visible: (title === null ? session?.finish() : session?.describe(title)) ?? false,
         }))
   );
   host.server.onclose = () => {
      session?.close();
      closeLiveSession();
      inSpace(assigned ?? null, closeModels);
   };
   host.server.use('tools/call', async (request, context, next) => {
      const tool = request.params?.name;
      if (!session && tool !== 'get_design_guide') {
         const envelope = context.mcpReq.envelope;
         const client = record(envelope) ? envelope[CLIENT_INFO_META_KEY] : undefined;
         session = announce(
            record(client) && typeof client.name === 'string'
               ? client.name
               : (host.server.getClientVersion()?.name ?? 'Cliente MCP'),
            () => connection.close(),
            () => assigned?.name ?? (assigned === null ? 'Biblioteca anterior' : undefined)
         );
      }
      if (
         assigned === undefined &&
         !['list_workspaces', 'select_workspace', 'create_workspace', 'get_design_guide'].includes(
            typeof tool === 'string' ? tool : ''
         )
      )
         assigned = findSpace(defaultSpace());
      const result = await inSpace(assigned ?? null, async () =>
         session && tool !== 'get_design_guide' && tool !== 'set_session_task'
            ? await session.run(() => next(request, context))
            : await next(request, context)
      );
      if (!isCallToolResult(result) || result.isError) return result;
      if (tool === 'publish_model' || tool === 'commit_preview' || tool === 'finish_activity')
         session?.finish();
      if (!result.content) return result;
      return {
         ...result,
         content: result.content.map((item) =>
            item.type === 'text'
               ? { ...item, annotations: { ...item.annotations, ...agentAudience } }
               : item
         ),
      };
   });
   return host;
}

const connection = serveStdio(createHost);
