import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { mcpBuild } from './mcp-build.ts';
import { registerCatalog } from './core/catalog-tools.ts';
import { registerEdits } from './core/edit-tools.ts';
import { registerExport } from './core/export-tool.ts';
import { registerInspection } from './core/inspection-tools.ts';
import { registerLibrary } from './core/library-tools.ts';
import { registerMaps } from './core/map-tools.ts';
import { instructions, registerPrompt } from './core/prompt.ts';
import { registerReferences } from './core/reference-tools.ts';

const host = new McpServer({ name: 'blocksmith', version: mcpBuild }, { instructions });
registerCatalog(host);
registerReferences(host);
registerLibrary(host);
registerMaps(host);
registerInspection(host);
registerEdits(host);
registerExport(host);
registerPrompt(host);
await host.connect(new StdioServerTransport());
