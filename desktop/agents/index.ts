import { existsSync } from 'node:fs';
import { lstat, readdir, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { setImmediate, setTimeout } from 'node:timers/promises';

import { z } from 'zod';

import { json, local, payload } from '../../server/web/http.ts';
import { mcpBuild } from '../../server/mcp-build.ts';
import { sessionFolder, sessionIdle, sessionInterval } from '../../server/mcp-session.ts';
import type { runtime } from '../../server/runtime.ts';
import {
   agents,
   type AgentId,
   type AgentStatus,
   type McpSession,
   mcpSettings,
   openCodeSettings,
} from '../../shared/agents.ts';
import { isAppVersion } from '../../shared/map.ts';
import {
   type AgentEntry,
   type McpVersionCache,
   missingDevMcp,
   registeredMcp,
   registeredScript,
   selectsServer,
} from './agent-version.ts';
import { codexRegistration, upgradeCodexRegistration } from './codex-entry.ts';
import { nativeAction } from '../guard.ts';
import { jsonEntry } from './json-entry.ts';
import { canUpgrade, compatibility, type McpIdentity } from './mcp-compatibility.ts';
import { destination, pinnedForCheckout, pinServer } from './mcp-install.ts';
import { AmbiguousOpenCodeProfile, profile, readProfile, updateProfile } from './profiles.ts';

const registration = z.strictObject({ id: z.enum(agents), replace: z.boolean().optional() });
const names: Record<AgentId, string> = {
   codex: 'Codex',
   vscode: 'VS Code',
   'claude-code': 'Claude Code',
   cursor: 'Cursor',
   claude: 'Claude Desktop',
   gemini: 'Gemini CLI',
   opencode: 'OpenCode',
   'copilot-cli': 'GitHub Copilot CLI',
   antigravity: 'Google Antigravity',
   windsurf: 'Windsurf (Cascade)',
   kiro: 'Kiro',
   cline: 'Cline',
   'roo-code': 'Roo Code',
   'kilo-code': 'Kilo Code',
   zed: 'Zed',
   junie: 'JetBrains Junie',
   qoder: 'Qoder CLI',
   'amazon-q': 'Amazon Q Developer',
   'lm-studio': 'LM Studio',
};

/** Prepare one client-specific registration or replacement from the main process runtime.
 * @param id Selected agent.
 * @param source Existing decoded settings or an empty string.
 * @param server Trusted application launch information.
 * @param upgrade Whether to replace an outdated entry or a missing development launcher.
 * @returns Current status and optional updated settings.
 */
function entry(id: AgentId, source: string, server: typeof runtime, upgrade = false) {
   if (id === 'codex') {
      const result = codexRegistration(source, server.node, server.mcp);
      return upgrade
         ? { ...result, next: upgradeCodexRegistration(source, server.node, server.mcp) }
         : result;
   }
   if (id === 'opencode' || id === 'kilo-code')
      return jsonEntry(
         source.trim() ? source : '{}\n',
         'mcp',
         openCodeSettings(server.node, server.mcp, true),
         true,
         upgrade
      );
   const settings = mcpSettings(server.node, server.mcp, true);
   const typed = id === 'vscode' || id === 'cursor' || id === 'claude-code' || id === 'roo-code';
   const launch =
      id === 'copilot-cli'
         ? { type: 'local', ...settings, tools: ['*'] }
         : typed
           ? { type: 'stdio', ...settings }
           : settings;
   return jsonEntry(
      source.trim() ? source : '{}\n',
      id === 'vscode' ? 'servers' : id === 'zed' ? 'context_servers' : 'mcpServers',
      launch,
      id === 'vscode' || id === 'cursor' || id === 'gemini' || id === 'zed',
      upgrade
   );
}

/** Compare a registered server with the MCP release included in Blocksmith.
 * @param client Identifier and display name of the client being inspected.
 * @param installed Observed identity of the registered server, if readable.
 * @param selected Whether this profile targets the current persistent server.
 * @param missing Whether a known development launcher is missing.
 * @returns The version comparison or a message when the version cannot be identified.
 */
function versionStatus(
   client: Pick<AgentStatus, 'id' | 'name'>,
   installed: McpIdentity | undefined,
   selected: boolean,
   missing = false
): AgentStatus {
   if (missing)
      return {
         ...client,
         state: 'outdated',
         canSwitch: true,
         detail: 'La carpeta de desarrollo registrada ya no existe.',
      };
   if (!installed)
      return {
         ...client,
         state: 'conflict',
         detail: 'No se pudo verificar la versión de la entrada «blocksmith».',
      };
   return {
      ...client,
      ...compatibility(installed, mcpBuild),
      otherWorktree: installed.development && !selected,
      canSwitch: !selected,
   };
}

/** Decide whether startup should refresh a recognized registration for this installation.
 * @param server Trusted desktop runtime with its optional source checkout.
 * @param configured Launch settings parsed from the client profile.
 * @param installed Verified identity of the registered server, if present.
 * @param missing Whether a recognized transient development launcher is missing.
 * @returns Whether the registration should be moved to the current verified bundle.
 */
async function refreshOnStartup(
   server: typeof runtime,
   configured: unknown,
   installed: McpIdentity | undefined,
   missing: boolean
): Promise<boolean> {
   const olderBuild = installed !== undefined && canUpgrade(installed, mcpBuild);
   if (!server.checkout) return missing || (olderBuild && !installed.development);

   const script = registeredScript(configured);
   if (!script) return false;
   if (script.toLowerCase() === server.mcp.toLowerCase())
      return missing || olderBuild || installed?.version === mcpBuild;
   return (
      (olderBuild || installed?.version === mcpBuild) &&
      (await pinnedForCheckout(script, server.checkout.root))
   );
}

/** Inspect a profile, connect a new client, or refresh a recognized Blocksmith registration.
 * @param id Selected supported agent.
 * @param server Trusted paths supplied by Electron.
 * @param versions Version reads shared by the current scan or registration.
 * @param operation Scan, connect, migrate a legacy launcher or explicitly select this build.
 * @returns Client name, registration state, verified version and actionable guidance.
 */
async function inspect(
   id: AgentId,
   server: typeof runtime,
   versions: McpVersionCache,
   operation: 'read' | 'connect' | 'upgrade' | 'switch'
): Promise<AgentStatus> {
   const client = { id, name: names[id] };
   let detail = 'No se pudo leer el perfil. Revisa la ruta y los permisos.';
   let previous: AgentStatus | undefined;
   try {
      const file = profile(id);
      const before = await readProfile(file);
      detail = 'Revisa el formato de ' + basename(file) + ' y vuelve a abrir Blocksmith.';
      const source = before ? new TextDecoder('utf-8', { fatal: true }).decode(before) : '';
      const target = destination(server);
      const profileEntry: AgentEntry =
         before || operation === 'connect' ? entry(id, source, target) : { state: 'available' };
      const { state, next, configured } = profileEntry;
      if (state !== 'available') {
         const installed = await registeredMcp(configured, versions);
         const missing = installed === undefined && (await missingDevMcp(configured));
         const status = versionStatus(
            client,
            installed,
            selectsServer(configured, target.node, target.mcp),
            missing
         );
         const migrate =
            operation === 'upgrade' &&
            status.canSwitch &&
            (await refreshOnStartup(server, configured, installed, missing));
         if (!status.canSwitch || (operation !== 'switch' && !migrate)) return status;
         previous = status;
         detail = 'No se pudo preparar el MCP. Se conservó la conexión anterior.';
         await pinServer(server);
         const bundled = await registeredMcp(mcpSettings(target.node, target.mcp, true), versions);
         if (
            bundled?.version !== mcpBuild ||
            compatibility(bundled, mcpBuild).compatibility !== 'current'
         )
            return {
               ...status,
               detail: 'No se pudo verificar el MCP incluido. Se conservó la conexión existente.',
            };
         detail = 'No se pudo actualizar el MCP. Revisa el perfil y vuelve a abrir Blocksmith.';
         const updated = entry(id, source, target, true).next;
         if (!updated) return { ...status, detail };
         const proposed = entry(id, updated, target);
         const updatedServer = await registeredMcp(proposed.configured, versions);
         if (updatedServer?.version !== bundled.version) return { ...status, detail };
         await updateProfile(file, before, updated);
         return { ...client, ...compatibility(updatedServer, mcpBuild), restartRequired: true };
      }
      if (operation !== 'connect') {
         const hint = existsSync(dirname(file))
            ? id === 'vscode'
               ? 'Perfil predeterminado'
               : undefined
            : 'Se creará la configuración de usuario.';
         return { ...client, state, detail: hint };
      }
      detail = 'No se pudo preparar la compilación local del MCP.';
      await pinServer(server);
      const proposed = next && entry(id, next, target);
      if (!next || !proposed || proposed.state !== 'installed')
         throw new Error('Registro no válido.');
      detail = 'No se pudo guardar. Cierra el agente, revisa los permisos e inténtalo de nuevo.';
      const status = versionStatus(
         client,
         await registeredMcp(proposed.configured, versions),
         true
      );
      if (status.compatibility !== 'current')
         return { ...client, state: 'error', detail: 'No se pudo verificar el MCP incluido.' };
      await updateProfile(file, before, next);
      return { ...status, restartRequired: true };
   } catch (error) {
      if (error instanceof AmbiguousOpenCodeProfile)
         detail =
            'Existen opencode.json y opencode.jsonc. Deja solo el archivo que usa OpenCode y vuelve a abrir Blocksmith.';
      return previous ? { ...previous, detail } : { ...client, state: 'error', detail };
   }
}

/** Inspect profiles in order and reuse reads of shared MCP entries.
 * @param server Trusted desktop executable and MCP launcher.
 * @param operation Whether to inspect or upgrade existing registrations.
 * @returns One status per supported client.
 */
async function scanProfiles(
   server: typeof runtime,
   operation: 'read' | 'upgrade'
): Promise<AgentStatus[]> {
   const versions: McpVersionCache = new Map();
   const statuses: AgentStatus[] = [];
   for (const id of agents) statuses.push(await inspect(id, server, versions, operation));
   return statuses;
}

/** Refresh configured clients once at native app startup without waiting to show the window.
 * @param server Trusted desktop executable and bundled MCP entry point.
 * @returns The status of each configured client after the startup refresh.
 */
export async function updateConfiguredAgents(server: typeof runtime): Promise<AgentStatus[]> {
   if (!server.desktop) return [];
   await setImmediate();
   if (server.checkout && existsSync(destination(server).mcp)) {
      try {
         await pinServer(server);
      } catch {
         // Keep the last valid launcher if the new bundle could not be published.
      }
   }
   return scanProfiles(server, 'upgrade');
}

/** Read active MCP leases and filter out handshakes from older servers. No inputs.
 * @returns Active connections with only the data needed by the desktop controls.
 */
async function sessions(): Promise<McpSession[]> {
   const active: McpSession[] = [];
   const files = await readdir(sessionFolder).catch(() => []);
   const now = Date.now();
   for (const name of files.filter((value) => /^[a-f0-9-]{36}\.json$/.test(value)).slice(0, 256)) {
      try {
         const file = join(sessionFolder, name);
         const age = now - (await lstat(file)).mtimeMs;
         if (age < 0 || age > sessionInterval * 3) continue;
         const bytes = await readProfile(file, 2048);
         if (!bytes) continue;
         const info = z
            .object({
               name: z.string().min(1).max(64),
               version: z.string(),
               started: z.int().positive().optional(),
               active: z.boolean().optional(),
               workspace: z
                  .string()
                  .trim()
                  .min(1)
                  .max(80)
                  .regex(/^[^\p{Cc}\p{Cf}]+$/u)
                  .optional(),
               summary: z
                  .string()
                  .trim()
                  .min(1)
                  .max(80)
                  .regex(/^[^\p{Cc}\p{Cf}]+$/u)
                  .optional(),
               tool: z
                  .string()
                  .regex(/^[a-z0-9_]{1,64}$/)
                  .optional(),
               lastCall: z.int().positive().optional(),
               canDisconnect: z.boolean().optional(),
            })
            .parse(JSON.parse(bytes.toString('utf8')));
         const id = name.slice(0, -5);
         const legacyActivity =
            info.active === undefined &&
            info.lastCall !== undefined &&
            info.lastCall <= now &&
            now - info.lastCall < sessionIdle &&
            info.tool !== 'get_design_guide';
         if (
            (info.active || legacyActivity) &&
            isAppVersion(info.version) &&
            z.uuid().safeParse(id).success
         )
            active.push({
               id,
               name: info.name,
               workspace: info.workspace,
               summary: info.summary,
               started: info.started,
               canDisconnect: info.canDisconnect,
            });
      } catch {
         continue;
      }
   }
   return active.sort((a, b) => (a.started ?? 0) - (b.started ?? 0));
}

/** Ask the chosen stdio owner to close itself and wait for its lease to disappear.
 * @param id Validated UUID of a recent connection.
 * @returns Updated connections after acknowledgement or a retryable error.
 */
async function disconnect(id: string) {
   const session = (await sessions()).find((item) => item.id === id);
   if (!session?.canDisconnect)
      return json({ error: 'La sesión terminó o requiere actualizar el MCP.' }, 409);
   const stop = join(sessionFolder, id + '.stop');
   const lease = join(sessionFolder, id + '.json');
   try {
      await writeFile(stop, '', { flag: 'wx', mode: 0o600 });
   } catch {
      return json({ error: 'No se pudo solicitar la desconexión.' }, 409);
   }
   try {
      for (let attempt = 0; attempt < 30; attempt++) {
         await setTimeout(100);
         if (!existsSync(lease)) return json(await sessions());
      }
      return json(
         { error: 'La sesión no respondió. Inténtalo cuando termine la operación actual.' },
         409
      );
   } finally {
      await unlink(stop).catch(() => undefined);
   }
}

/** Handle the desktop-only route for inspecting, installing or disconnecting MCP transports.
 * @param request Local custom-protocol request.
 * @param focused Whether the requesting window currently has focus.
 * @param server Trusted runtime paths supplied by the main process.
 * @param startup Optional session status list populated by the native startup check.
 * @returns Sanitized registration statuses or a localized validation failure.
 */
export async function agentRequest(
   request: Request,
   focused: boolean,
   server: typeof runtime,
   startup?: Promise<AgentStatus[]>
) {
   if (
      !server.desktop ||
      request.url !== 'app://blocksmith/api/agents' ||
      !local(request, new URL(request.url))
   )
      return new Response(null, { status: 403 });
   if (!existsSync(server.node) || !existsSync(server.mcp))
      return json({ error: 'Falta el servidor MCP. Vuelve a instalar Blocksmith.' }, 503);
   if (request.method === 'GET') {
      const prior = await startup;
      const clients = await scanProfiles(server, 'read');
      for (const client of clients) {
         const old = prior?.find((item) => item.id === client.id);
         if (old?.restartRequired && old.version === client.version && !client.canSwitch)
            client.restartRequired = true;
      }
      return json({ clients, sessions: await sessions() });
   }
   if (!nativeAction(request, focused))
      return json({ error: 'Vuelve a la ventana de Blocksmith e inténtalo de nuevo.' }, 403);
   const body: unknown = await payload(request).catch(() => null);
   if (z.strictObject({ action: z.literal('sessions') }).safeParse(body).success)
      return json(await sessions());
   const stop = z.strictObject({ action: z.literal('disconnect'), id: z.uuid() }).safeParse(body);
   if (stop.success) return disconnect(stop.data.id);
   const parsed = registration.safeParse(body);
   if (!parsed.success) return json({ error: 'Elige un agente de la lista.' }, 400);
   const statuses = await startup;
   let status = await inspect(
      parsed.data.id,
      server,
      new Map(),
      parsed.data.replace ? 'switch' : 'connect'
   );
   const index = statuses?.findIndex(({ id }) => id === status.id) ?? -1;
   if (statuses && index >= 0) {
      const previous = statuses[index];
      if (
         previous.restartRequired &&
         status.state === 'installed' &&
         previous.version === status.version
      )
         status = { ...status, restartRequired: true };
      statuses[index] = status;
   }
   return json(status);
}
