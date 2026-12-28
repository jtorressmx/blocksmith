import { existsSync } from 'node:fs';
import { basename, dirname } from 'node:path';

import { z } from 'zod';

import { json, local, payload } from '../server/http.ts';
import type { runtime } from '../server/runtime.ts';
import {
   agents,
   type AgentId,
   type AgentStatus,
   mcpSettings,
   openCodeSettings,
} from '../shared/agents.ts';
import { codexRegistration } from './codex-entry.ts';
import { nativeAction } from './guard.ts';
import { jsonEntry } from './json-entry.ts';
import { AmbiguousOpenCodeProfile, profile, readProfile, updateProfile } from './profiles.ts';

const registration = z.strictObject({ id: z.enum(agents) });
const names: Record<AgentId, string> = {
   codex: 'Codex',
   vscode: 'VS Code',
   'claude-code': 'Claude Code',
   cursor: 'Cursor',
   claude: 'Claude Desktop',
   gemini: 'Gemini CLI',
   opencode: 'OpenCode',
};

/** Prepare one client-specific registration from the main process runtime.
 * @param id Selected agent.
 * @param source Existing decoded settings or an empty string.
 * @param server Trusted application launch information.
 * @returns Current status and optional updated settings.
 */
function entry(id: AgentId, source: string, server: typeof runtime) {
   if (id === 'codex') return codexRegistration(source, server.node, server.mcp);
   if (id === 'opencode')
      return jsonEntry(
         source.trim() ? source : '{}\n',
         'mcp',
         openCodeSettings(server.node, server.mcp, true),
         true
      );
   const settings = mcpSettings(server.node, server.mcp, true);
   const typed = id === 'vscode' || id === 'cursor' || id === 'claude-code';
   return jsonEntry(
      source.trim() ? source : '{}\n',
      id === 'vscode' ? 'servers' : 'mcpServers',
      typed ? { type: 'stdio', ...settings } : settings,
      id === 'vscode' || id === 'cursor' || id === 'gemini'
   );
}

/** Inspect or register one server without disclosing settings or other server names.
 * @param id Selected supported agent.
 * @param server Trusted paths supplied by Electron.
 * @param install Whether the user explicitly selected this agent for registration.
 * @returns Client name, registration state and actionable guidance.
 */
async function inspect(id: AgentId, server: typeof runtime, install = false): Promise<AgentStatus> {
   const client = { id, name: names[id] };
   let detail = 'No se pudo leer el perfil. Revisa la ruta y los permisos.';
   try {
      const file = profile(id);
      const before = await readProfile(file);
      detail = 'Revisa el formato de ' + basename(file) + ' y pulsa Actualizar.';
      const source = new TextDecoder('utf-8', { fatal: true }).decode(before ?? new Uint8Array());
      const { state, next } = entry(id, source, server);
      if (state === 'conflict')
         return {
            ...client,
            state,
            detail: 'Ya hay otra entrada «blocksmith». Revísala en el agente.',
         };
      if (state === 'installed') return { ...client, state };
      if (!next || entry(id, next, server).state !== 'installed')
         throw new Error('Registro no válido.');
      if (!install) {
         const hint = existsSync(dirname(file))
            ? id === 'vscode'
               ? 'Perfil predeterminado'
               : undefined
            : 'Se creará la configuración de usuario.';
         return { ...client, state, detail: hint };
      }
      detail = 'No se pudo guardar. Cierra el agente, revisa los permisos y pulsa Actualizar.';
      await updateProfile(file, before, next);
      return { ...client, state: 'installed' };
   } catch (error) {
      if (error instanceof AmbiguousOpenCodeProfile)
         detail =
            'Existen opencode.json y opencode.jsonc. Usa la configuración manual para elegir el archivo.';
      return { ...client, state: 'error', detail };
   }
}

/** Handle the desktop-only route for inspecting and installing fixed MCP transports.
 * @param request Local custom-protocol request.
 * @param focused Whether the requesting window currently has focus.
 * @param server Trusted runtime paths supplied by the main process.
 * @returns Sanitized registration statuses or a localized validation failure.
 */
export async function agentRequest(request: Request, focused: boolean, server: typeof runtime) {
   if (
      !server.desktop ||
      request.url !== 'app://blocksmith/api/agents' ||
      !local(request, new URL(request.url))
   )
      return new Response(null, { status: 403 });
   if (!existsSync(server.node) || !existsSync(server.mcp))
      return json({ error: 'Falta el servidor MCP. Vuelve a instalar Blocksmith.' }, 503);
   if (request.method === 'GET')
      return json(await Promise.all(agents.map((id) => inspect(id, server))));
   if (!nativeAction(request, focused))
      return json({ error: 'Vuelve a la ventana de Blocksmith e inténtalo de nuevo.' }, 403);
   const parsed = registration.safeParse(await payload(request).catch(() => null));
   if (!parsed.success) return json({ error: 'Elige un agente de la lista.' }, 400);
   return json(await inspect(parsed.data.id, server, true));
}
