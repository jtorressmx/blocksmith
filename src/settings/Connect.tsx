import antigravity from '@lobehub/icons-static-svg/icons/antigravity-color.svg';
import aws from '@lobehub/icons-static-svg/icons/aws.svg';
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg';
import claudeCode from '@lobehub/icons-static-svg/icons/claudecode-color.svg';
import cline from '@lobehub/icons-static-svg/icons/cline.svg';
import codex from '@lobehub/icons-static-svg/icons/codex-color.svg';
import cursor from '@lobehub/icons-static-svg/icons/cursor.svg';
import gemini from '@lobehub/icons-static-svg/icons/geminicli-color.svg';
import copilot from '@lobehub/icons-static-svg/icons/githubcopilot.svg';
import junie from '@lobehub/icons-static-svg/icons/junie-color.svg';
import kilo from '@lobehub/icons-static-svg/icons/kilocode.svg';
import kiro from '@lobehub/icons-static-svg/icons/kiro-color.svg';
import lmstudio from '@lobehub/icons-static-svg/icons/lmstudio.svg';
import opencode from '@lobehub/icons-static-svg/icons/opencode.svg';
import qoder from '@lobehub/icons-static-svg/icons/qoder-color.svg';
import roo from '@lobehub/icons-static-svg/icons/roocode.svg';
import windsurf from '@lobehub/icons-static-svg/icons/windsurf.svg';
import { Check, ChevronDown, CodeXml, RefreshCw, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import type { AgentId, AgentStatus, McpSession } from '@shared/agents.ts';
import vscode from './vscode.svg';
import { agents, agentSessions, installAgent, message } from '@/api/client.ts';
import { SearchBox } from '@/components/Controls.tsx';
import { fold, type Workspace } from '@/app/workspace.ts';
import './connect.css';

const logos: Record<AgentId, string | null> = {
   codex,
   vscode,
   'claude-code': claudeCode,
   claude,
   cursor,
   gemini,
   opencode,
   'copilot-cli': copilot,
   antigravity,
   windsurf,
   kiro,
   cline,
   'roo-code': roo,
   'kilo-code': kilo,
   zed: null,
   junie,
   qoder,
   'amazon-q': aws,
   'lm-studio': lmstudio,
};

/** Show the client identity separately from the agent's public task title.
 * @param props Local session controls.
 * @param props.session Current session metadata.
 * @param props.disconnect Request closure of this one connection.
 * @param props.busy Whether another connection change is running.
 * @param props.build MCP bundled with this app.
 * @returns Session details and a guarded disconnect action.
 */
function SessionRow({
   session,
   disconnect,
   busy,
   build,
}: {
   session: McpSession;
   disconnect: () => void;
   busy: boolean;
   build: string;
}) {
   const [confirm, ask] = useState(false);
   const { name, id, task, version, tool, lastCall, started, canDisconnect } = session;
   const time = lastCall ?? started;
   return (
      <li className="row">
         <div className="grow">
            <strong>{task ?? name}</strong>
            <small className="muted">
               {task && name + ' · '}#{id.slice(0, 6)} ·{' '}
               <span title={version} className={version === build ? '' : 'agent-warning'}>
                  MCP {version.split('+')[0]}
               </span>
            </small>
            <small className="muted">
               {tool ? 'Última acción · ' + tool : 'Sin actividad registrada'}
               {time && ' · ' + new Date(time).toLocaleTimeString('es-MX', { hour12: false })}
            </small>
         </div>
         {!canDisconnect ? (
            <small className="muted">Reinicia con el MCP actualizado para desconectar.</small>
         ) : confirm ? (
            <div className="row session-confirm">
               <small>
                  Se perderán los borradores sin publicar de esta sesión. El cliente podrá volver a
                  conectarse.
               </small>
               <button type="button" className="btn" disabled={busy} onClick={() => ask(false)}>
                  Cancelar
               </button>
               <button type="button" className="btn" disabled={busy} onClick={disconnect}>
                  Confirmar desconexión
               </button>
            </div>
         ) : (
            <button
               type="button"
               className="btn"
               aria-label={'Desconectar ' + name + ' ' + id.slice(0, 6)}
               disabled={busy}
               onClick={() => ask(true)}
            >
               Desconectar
            </button>
         )}
      </li>
   );
}

/** Group desktop registrations and show their startup version check.
 * @param props Integration context.
 * @param props.app Workspace with the desktop mode flag.
 * @returns Connected services and a searchable disclosure for other clients.
 */
export function Connect({ app }: { app: Workspace }) {
   const { desktop } = app.config;
   const [sessions, setSessions] = useState<McpSession[]>([]);
   const [clients, setClients] = useState<AgentStatus[]>([]);
   const [pending, setPending] = useState<AgentId | 'scan' | 'disconnect' | null>('scan');
   const [error, setError] = useState('');
   const [expanded, setExpanded] = useState(false);
   const [searching, setSearching] = useState(false);
   const [query, setQuery] = useState('');
   const listId = useId();
   const searchId = useId();
   const searchInput = useRef<HTMLInputElement>(null);

   useEffect(
      /** Focus the search field when the user reveals it. No inputs.
       * @returns Nothing.
       */
      function focusSearch() {
         if (searching) searchInput.current?.focus();
      },
      [searching]
   );
   /** Read connection states after the desktop startup check completes. No inputs.
    * @returns Completion after displaying the states or an error.
    */
   async function readConnections() {
      setPending('scan');
      setError('');
      try {
         const result = await agents();
         setClients(result.clients);
         setSessions(result.sessions);
      } catch (e) {
         setClients([]);
         setSessions([]);
         setError(message(e));
      } finally {
         setPending(null);
      }
   }
   useEffect(() => {
      if (desktop) void readConnections();
   }, [desktop]);
   useEffect(() => {
      if (!desktop || pending !== null) return;
      let active = true;
      let reading = false;
      /** Refresh only live leases while Settings is visible. No inputs.
       * @returns Completion after applying a current snapshot.
       */
      async function poll() {
         if (!document.hasFocus() || document.hidden || reading) return;
         reading = true;
         try {
            const next = await agentSessions();
            if (active) setSessions(next);
         } catch {
            // Keep the last snapshot during focus changes.
         } finally {
            reading = false;
         }
      }
      const timer = setInterval(poll, 3000);
      window.addEventListener('focus', poll);
      return () => {
         active = false;
         clearInterval(timer);
         window.removeEventListener('focus', poll);
      };
   }, [desktop, pending]);
   /** Disconnect a confirmed session without altering the client's configuration.
    * @param id UUID bound to the selected session row.
    * @returns Completion after acknowledgement or a visible error.
    */
   async function disconnect(id: string) {
      setPending('disconnect');
      setError('');
      try {
         setSessions(await agentSessions(id));
         app.notify('Sesión desconectada.');
      } catch (e) {
         setError(message(e));
      } finally {
         setPending(null);
      }
   }
   /** Request a single installation and update the matching row.
    * @param client Client selected by the user.
    * @returns Completion when the registration status is displayed.
    */
   async function install(client: AgentStatus) {
      setPending(client.id);
      setError('');
      try {
         const result = await installAgent(client.id, client.canSwitch);
         setClients((prev) => prev.map((item) => (item.id === client.id ? result : item)));
      } catch (e) {
         setError('No se pudo configurar ' + client.name + '. ' + message(e));
      } finally {
         setPending(null);
      }
   }
   const connected = clients.filter(
      (client) => client.state === 'installed' || client.state === 'outdated'
   );
   const disconnected = clients.filter(
      (client) => client.state !== 'installed' && client.state !== 'outdated'
   );
   const terms = fold(query).split(/\s+/);
   const filtered = disconnected.filter(({ name, id }) => {
      const service = fold(name + ' ' + id);
      return terms.every((term) => service.includes(term));
   });

   /** Toggle the list and clear its search when it closes. No inputs.
    * @returns Nothing.
    */
   function toggleServices() {
      setExpanded(!expanded);
      if (expanded) {
         setSearching(false);
         setQuery('');
      }
   }

   /** Expand the list and toggle the search input. No inputs.
    * @returns Nothing.
    */
   function toggleSearch() {
      setExpanded(true);
      setSearching(!searching);
      if (searching) setQuery('');
   }

   /** Show one service and the action or status applicable to its registration.
    * @param client Status returned by the native connection check.
    * @returns A service row with its connection state, action or issue.
    */
   function service(client: AgentStatus) {
      const logo = logos[client.id];
      const labels = {
         current: 'Actualizado',
         compatible: 'Compatible',
         update: 'Actualización disponible',
         partial: 'Compatibilidad parcial',
         incompatible: 'Incompatible',
      };
      return (
         <li key={client.id} className="row">
            {logo ? (
               <img
                  className="agent-logo"
                  data-agent={client.id}
                  src={logo}
                  alt=""
                  width={24}
                  height={24}
               />
            ) : (
               <CodeXml className="agent-logo muted" size={24} aria-hidden="true" />
            )}
            <div className="grow">
               {client.name}
               {client.version && (
                  <small className="muted">
                     MCP {client.version}
                     {client.otherWorktree ? ' · Otra compilación de desarrollo' : ''}
                  </small>
               )}
               {client.state !== 'available' && client.detail && (
                  <small className={client.state === 'error' ? 'error' : 'agent-warning'}>
                     {client.detail}
                  </small>
               )}
            </div>
            {client.state === 'installed' && (
               <span className="agent-ready">
                  <Check size={16} aria-hidden="true" />
                  {client.restartRequired
                     ? 'Reinicio pendiente'
                     : client.compatibility
                       ? labels[client.compatibility]
                       : 'Conectado'}
               </span>
            )}
            {client.state === 'outdated' && (
               <span className="agent-warning">
                  {client.compatibility ? labels[client.compatibility] : 'Desactualizado'}
               </span>
            )}
            {client.canSwitch && (
               <button
                  className="btn"
                  type="button"
                  disabled={pending !== null}
                  onClick={() => void install(client)}
                  aria-label={'Usar este MCP en ' + client.name}
               >
                  {pending === client.id ? 'Cambiando…' : 'Usar este MCP'}
               </button>
            )}
            {client.state === 'available' && (
               <button
                  type="button"
                  className="btn"
                  aria-label={'Conectar Blocksmith con ' + client.name}
                  title={client.detail}
                  aria-description={client.detail}
                  disabled={pending !== null}
                  onClick={() => void install(client)}
               >
                  {pending === client.id ? 'Conectando…' : 'Conectar'}
               </button>
            )}
         </li>
      );
   }

   return (
      <section className="settings-panel stack" aria-labelledby="connect-title">
         <div className="row agent-heading">
            <h2 id="connect-title" className="grow">
               Crear con IA
            </h2>
            <p className="muted agent-version">
               {import.meta.env.DEV && import.meta.env.VITE_GIT_BRANCH
                  ? import.meta.env.VITE_GIT_BRANCH + ' · '
                  : ''}
               MCP v{app.config.mcpBuild}
            </p>
            {desktop && (
               <button
                  className="icon"
                  type="button"
                  aria-label="Revisar conexiones MCP"
                  title="Revisar conexiones MCP"
                  disabled={pending !== null}
                  onClick={() => void readConnections()}
               >
                  <RefreshCw size={17} className={pending === 'scan' ? 'spin' : undefined} />
               </button>
            )}
         </div>
         <p className="muted">
            {desktop
               ? 'Elige qué aplicación conectar. La conexión incluye una guía de diseño y permite a tu agente ver, crear, editar y exportar todos tus proyectos locales.'
               : 'Abre una sesión nueva de Codex en la carpeta de Blocksmith para usar el servidor MCP incluido.'}
         </p>
         {desktop && (
            <div className="stack" aria-busy={pending !== null}>
               {pending === 'scan' && <p role="status">Comprobando versiones del MCP…</p>}
               {error && (
                  <p role="alert" className="error">
                     {error}
                  </p>
               )}
               {sessions.length > 0 && (
                  <section
                     className="agent-list settings-surface"
                     aria-label="Sesiones MCP detectadas"
                  >
                     <h3>Sesiones MCP detectadas</h3>
                     <ul>
                        {sessions.map((session) => (
                           <SessionRow
                              key={session.id}
                              session={session}
                              build={app.config.mcpBuild}
                              busy={pending !== null}
                              disconnect={() => void disconnect(session.id)}
                           />
                        ))}
                     </ul>
                  </section>
               )}
               {clients.length > 0 && (
                  <div className="agent-groups settings-surface">
                     <section className="agent-list" aria-labelledby="agents-connected">
                        {connected.some((client) => client.canSwitch) && (
                           <p className="muted">
                              «Usar este MCP» cambia la conexión del cliente para todos sus
                              proyectos. Reinicia el cliente para aplicar el cambio.
                           </p>
                        )}
                        <h3 id="agents-connected">Servicios configurados</h3>
                        {connected.length ? (
                           <ul aria-live="polite">{connected.map(service)}</ul>
                        ) : (
                           <p className="muted">Aún no hay servicios conectados.</p>
                        )}
                        {connected.some((client) => client.restartRequired) && (
                           <p className="muted" role="status">
                              Reinicia los clientes cuya conexión cambió para cargar su MCP.
                           </p>
                        )}
                     </section>
                     {disconnected.length > 0 && (
                        <section className="agent-list" aria-labelledby="agents-disconnected">
                           <div className="row agent-disclosure">
                              <h3 id="agents-disconnected" className="grow">
                                 <button
                                    type="button"
                                    aria-expanded={expanded}
                                    aria-controls={listId}
                                    onClick={toggleServices}
                                 >
                                    <ChevronDown size={18} aria-hidden="true" />
                                    Otros servicios
                                 </button>
                              </h3>
                              <button
                                 type="button"
                                 className="icon agent-search-toggle"
                                 aria-label="Buscar servicios"
                                 title="Buscar servicios"
                                 aria-expanded={searching}
                                 aria-controls={searchId}
                                 onClick={toggleSearch}
                              >
                                 <Search size={18} aria-hidden="true" />
                              </button>
                           </div>
                           <div id={listId} hidden={!expanded}>
                              <div id={searchId} hidden={!searching}>
                                 <SearchBox
                                    label="Buscar servicios por nombre"
                                    value={query}
                                    change={setQuery}
                                    inputRef={searchInput}
                                 />
                              </div>
                              {filtered.length ? (
                                 <ul aria-live="polite">{filtered.map(service)}</ul>
                              ) : (
                                 <p className="muted" role="status">
                                    No se encontraron servicios.
                                 </p>
                              )}
                           </div>
                        </section>
                     )}
                  </div>
               )}
            </div>
         )}
      </section>
   );
}
