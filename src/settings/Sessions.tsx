import { Radio, X } from 'lucide-react';
import {
   createContext,
   type ReactNode,
   useCallback,
   useContext,
   useEffect,
   useId,
   useRef,
   useState,
} from 'react';

import type { McpSession } from '@shared/agents.ts';
import { agentSessions, message } from '@/api/client.ts';
import type { Workspace } from '@/app/workspace.ts';
import './connect.css';

type Connections = {
   sessions: McpSession[];
   build: string;
   busy: boolean;
   disconnect: (id: string) => Promise<void>;
   refresh: (sessions: McpSession[]) => void;
};
const SessionContext = createContext<Connections | null>(null);

/** Share one lightweight desktop session scan across settings and the navigation bars.
 * @param props Desktop environment and application content.
 * @param props.app Provides desktop availability, bundled MCP version and notifications.
 * @param props.children Workspace views with session controls.
 * @returns The live connection context without extra layout elements.
 */
export function SessionProvider({ app, children }: { app: Workspace; children: ReactNode }) {
   const { desktop, mcpBuild } = app.config;
   const [sessions, setSessions] = useState<McpSession[]>([]);
   const [busy, setBusy] = useState(false);
   const generation = useRef(0);
   /** Invalidate any older request before applying a manual scan or disconnection.
    * @param next Remaining active sessions.
    * @returns Nothing.
    */
   const refresh = useCallback((next: McpSession[]) => {
      generation.current++;
      setSessions(next);
   }, []);
   useEffect(() => {
      if (!desktop || busy) return;
      let active = true;
      let reading = false;
      /** Refresh visible connections without scanning client configuration files. No inputs.
       * @returns Completion after applying the latest response.
       */
      async function poll() {
         if (!document.hasFocus() || document.hidden || reading) return;
         const current = generation.current;
         reading = true;
         try {
            const next = await agentSessions();
            if (active && current === generation.current)
               setSessions((previous) =>
                  JSON.stringify(previous) === JSON.stringify(next) ? previous : next
               );
         } catch {
            if (active && current === generation.current && document.hasFocus())
               setSessions((previous) => (previous.length ? [] : previous));
         } finally {
            reading = false;
         }
      }
      void poll();
      const timer = setInterval(poll, 3000);
      window.addEventListener('focus', poll);
      return () => {
         active = false;
         clearInterval(timer);
         window.removeEventListener('focus', poll);
      };
   }, [desktop, busy]);
   /** Disconnect only a confirmed connection and retire its row.
    * @param id Session UUID selected in either view.
    * @returns Completion after acknowledgement or a visible error.
    */
   async function disconnect(id: string) {
      setBusy(true);
      try {
         refresh(await agentSessions(id));
         app.notify('Sesión desconectada.');
      } catch (error) {
         app.notify(message(error));
      } finally {
         setBusy(false);
      }
   }
   return (
      <SessionContext.Provider value={{ sessions, build: mcpBuild, busy, disconnect, refresh }}>
         {children}
      </SessionContext.Provider>
   );
}

/** Access the shared desktop session list. No inputs.
 * @returns Session data and controls for the current application.
 */
export function useSessions() {
   const state = useContext(SessionContext);
   if (!state) throw new Error('SessionProvider is required.');
   return state;
}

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

/** Render the shared list of tasks and per-session disconnect controls.
 * @param props Additional control state.
 * @param props.disabled Prevent actions while scanning or updating client registrations.
 * @returns Active connection rows in stable start order.
 */
export function SessionList({ disabled = false }: { disabled?: boolean }) {
   const { sessions, busy, build, disconnect } = useSessions();
   return (
      <ul>
         {sessions.map((session) => (
            <SessionRow
               key={session.id}
               session={session}
               build={build}
               busy={disabled || busy}
               disconnect={() => void disconnect(session.id)}
            />
         ))}
      </ul>
   );
}

/** Show the MCP shortcut only for live connections. No inputs.
 * @returns An accessible count and dismissible popover or nothing when idle.
 */
export function SessionButton() {
   const { sessions } = useSessions();
   const id = useId();
   const [open, setOpen] = useState(false);
   const count = sessions.length;
   if (!count) return null;
   const label = count === 1 ? '1 sesión MCP activa' : count + ' sesiones MCP activas';
   return (
      <>
         <button
            type="button"
            className="icon session-trigger"
            popoverTarget={id}
            title={label}
            aria-label={label}
         >
            <Radio size={20} aria-hidden="true" />
            <span aria-hidden="true">{count}</span>
         </button>
         <section
            className="session-popup agent-list"
            id={id}
            popover="auto"
            aria-label="Sesiones MCP activas"
            onBeforeToggle={(event) => setOpen(event.newState === 'open')}
         >
            <div className="row">
               <h3 className="grow">Sesiones MCP activas</h3>
               <button
                  className="icon"
                  type="button"
                  popoverTarget={id}
                  popoverTargetAction="hide"
                  aria-label="Cerrar panel de sesiones"
               >
                  <X size={18} />
               </button>
            </div>
            {open && <SessionList />}
         </section>
      </>
   );
}
