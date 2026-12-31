import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { registerCatalog } from './core/catalog-tools.ts';
import { registerEdits } from './core/edit-tools.ts';
import { registerExport } from './core/export-tool.ts';
import { registerInspection } from './core/inspection-tools.ts';
import { registerLibrary } from './core/library-tools.ts';
import { registerMaps } from './core/map-tools.ts';
import { registerModels } from './core/model-tools.ts';
import { instructions, registerPrompt } from './core/prompt.ts';
import { registerReferences } from './core/reference-tools.ts';
import { mcpBuild } from './mcp-build.ts';
import { announce } from './mcp-session.ts';

const host = new McpServer({ name: 'blocksmith', version: mcpBuild }, { instructions });
registerCatalog(host);
registerReferences(host);
registerLibrary(host);
registerModels(host);
registerMaps(host);
registerInspection(host);
registerEdits(host);
registerExport(host);
registerPrompt(host);
let retire: (() => void) | undefined;
host.server.oninitialized = () => {
   retire?.();
   retire = announce(host.server.getClientVersion()?.name ?? 'Cliente MCP');
};
host.server.onclose = () => retire?.();
await host.connect(new StdioServerTransport());
