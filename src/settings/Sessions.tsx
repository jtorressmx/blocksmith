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
   busy: boolean;
   disconnect: (id: string) => Promise<void>;
   refresh: (sessions: McpSession[]) => void;
};
const SessionContext = createContext<Connections | null>(null);

/** Share one lightweight desktop session scan across settings and the navigation bars.
 * @param props Desktop environment and application content.
 * @param props.app Provides desktop availability and notifications.
 * @param props.children Workspace views with session controls.
 * @returns The live connection context without extra layout elements.
 */
export function SessionProvider({ app, children }: { app: Workspace; children: ReactNode }) {
   const { desktop } = app.config;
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
      <SessionContext.Provider value={{ sessions, busy, disconnect, refresh }}>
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

/** Show a concise client label and its disconnect control.
 * @param props Local session controls.
 * @param props.session Current session metadata.
 * @param props.disconnect Request closure of this one connection.
 * @param props.busy Whether another connection change is running.
 * @param props.simultaneous Whether this client has other active rows with the same name.
 * @returns A client label and guarded disconnect action.
 */
function SessionRow({
   session,
   disconnect,
   busy,
   simultaneous,
}: {
   session: McpSession;
   disconnect: () => void;
   busy: boolean;
   simultaneous: boolean;
}) {
   const [confirm, ask] = useState(false);
   const { name, started, canDisconnect, workspace, summary } = session;
   const label = name === 'codex-mcp-client' ? 'Codex' : name;
   const time =
      simultaneous && started
         ? new Date(started).toLocaleTimeString('es-MX', { hour12: false })
         : undefined;
   return (
      <li className="row">
         <div className="grow">
            <strong dir="auto">{summary ?? label}</strong>
            {(summary || workspace || time) && (
               <small className="muted">
                  {[summary && label, workspace, time].filter(Boolean).join(' · ')}
               </small>
            )}
         </div>
         {!canDisconnect ? (
            <small className="muted">Reinicia el cliente para habilitar la desconexión.</small>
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
               aria-label={'Desconectar ' + label + (time ? ' de las ' + time : '')}
               disabled={busy}
               onClick={() => ask(true)}
            >
               Desconectar
            </button>
         )}
      </li>
   );
}

/** Render the shared list of active clients and per-session disconnect controls.
 * @param props Additional control state.
 * @param props.disabled Prevent actions while scanning or updating client registrations.
 * @returns Active connection rows in stable start order.
 */
export function SessionList({ disabled = false }: { disabled?: boolean }) {
   const { sessions, busy, disconnect } = useSessions();
   return (
      <ul>
         {sessions.map((session) => (
            <SessionRow
               key={session.id}
               session={session}
               simultaneous={sessions.some(
                  ({ id, name }) => id !== session.id && name === session.name
               )}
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
   const label = count === 1 ? '1 cliente en uso' : count + ' clientes en uso';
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
            aria-label="Actividad de Blocksmith"
            onBeforeToggle={(event) => setOpen(event.newState === 'open')}
         >
            <div className="row">
               <h3 className="grow">Actividad de Blocksmith</h3>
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
