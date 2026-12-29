import claude from '@lobehub/icons-static-svg/icons/claude-color.svg';
import claudeCode from '@lobehub/icons-static-svg/icons/claudecode-color.svg';
import codex from '@lobehub/icons-static-svg/icons/codex-color.svg';
import cursor from '@lobehub/icons-static-svg/icons/cursor.svg';
import gemini from '@lobehub/icons-static-svg/icons/geminicli-color.svg';
import opencode from '@lobehub/icons-static-svg/icons/opencode.svg';
import { Braces, Check, ChevronDown, Copy, PlugZap, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
   type AgentId,
   type AgentStatus,
   codexEntry,
   mcpSettings,
   openCodeSettings,
} from '../shared/agents.ts';
import vscode from './art/vscode.svg';
import { agents, installAgent, message } from './client.ts';
import type { Workspace } from './workspace.ts';
import './connect.css';

const logos: Record<AgentId, string> = {
   codex,
   vscode,
   'claude-code': claudeCode,
   claude,
   cursor,
   gemini,
   opencode,
};
const manualNode = '<RUTA_DEL_EJECUTABLE>';
const manualMcp = '<RUTA_DEL_SERVIDOR_MCP>';

/** Let the user copy a locally generated configuration.
 * @param props Copy content.
 * @param props.label Name of the text.
 * @param props.text Complete clipboard value.
 * @returns Selectable text with a copy action.
 */
function CopyField({ label, text }: { label: string; text: string }) {
   const [status, set] = useState('');
   /** Write the selected string. No inputs.
    * @returns Completion after updating the status.
    */
   async function copy() {
      try {
         await navigator.clipboard.writeText(text);
         set('Copiado');
      } catch {
         set('Selecciona el texto y cópialo manualmente.');
      }
   }
   return (
      <section className="copy">
         <div className="row">
            <strong className="grow">{label}</strong>
            <button type="button" onClick={copy} aria-live="polite">
               {status === 'Copiado' ? <Check size={16} /> : <Copy size={16} />}
               {status === 'Copiado' ? status : 'Copiar'}
            </button>
         </div>
         <pre tabIndex={0}>{text}</pre>
         {status && status !== 'Copiado' && <small role="status">{status}</small>}
      </section>
   );
}

/** Manage desktop connectors and provide manual configuration for each format.
 * @param props Integration context.
 * @param props.app Workspace with the desktop mode flag.
 * @returns Connection controls and optional manual configuration.
 */
export function Connect({ app }: { app: Workspace }) {
   const [selection, select] = useState(0);
   const { desktop } = app.config;
   const settings = mcpSettings(manualNode, manualMcp, desktop);
   const [executable, entryPoint] = !desktop
      ? ['Node.js', 'server/mcp.ts']
      : import.meta.env.DEV
        ? ['Electron', '.desktop/dev/agent/mcp.mjs']
        : ['Blocksmith.exe', 'resources/agent/mcp.mjs'];
   const formats = [
      {
         name: 'Codex',
         logo: codex,
         label: 'config.toml de Codex',
         text: codexEntry(manualNode, manualMcp, desktop),
      },
      {
         name: 'VS Code',
         logo: vscode,
         label: 'mcp.json',
         text: JSON.stringify({ servers: { blocksmith: { type: 'stdio', ...settings } } }, null, 2),
      },
      {
         name: 'OpenCode',
         logo: opencode,
         label: 'opencode.json u opencode.jsonc',
         text: JSON.stringify(
            { mcp: { blocksmith: openCodeSettings(manualNode, manualMcp, desktop) } },
            null,
            2
         ),
      },
      {
         name: 'JSON',
         logo: null,
         label: 'Configuración del cliente MCP',
         text: JSON.stringify({ mcpServers: { blocksmith: settings } }, null, 2),
      },
   ];
   const format = formats[selection];
   const [clients, setClients] = useState<AgentStatus[]>([]);
   const [pending, setPending] = useState<AgentId | 'scan' | null>('scan');
   const [error, setError] = useState('');
   /** Read the current profile without writing any settings. No inputs.
    * @returns Completion after displaying the latest results or an error.
    */
   async function refresh() {
      setPending('scan');
      setError('');
      try {
         setClients(await agents());
      } catch (e) {
         setClients([]);
         setError(message(e));
      } finally {
         setPending(null);
      }
   }
   useEffect(() => {
      if (desktop) void refresh();
   }, [desktop]);
   /** Request a single installation and update the matching row.
    * @param client Client selected by the user.
    * @returns Completion when the registration status is displayed.
    */
   async function install(client: AgentStatus) {
      setPending(client.id);
      setError('');
      try {
         const result = await installAgent(client.id);
         setClients((prev) => prev.map((item) => (item.id === client.id ? result : item)));
      } catch (e) {
         setError('No se pudo configurar ' + client.name + '. ' + message(e));
      } finally {
         setPending(null);
      }
   }
   return (
      <section className="settings-panel stack" aria-labelledby="connect-title">
         <div className="row settings-heading">
            <h2 id="connect-title" className="row grow">
               <PlugZap size={21} />
               Crear con IA
            </h2>
            {desktop && (
               <button
                  type="button"
                  onClick={refresh}
                  disabled={pending !== null}
                  aria-label="Actualizar conexiones de IA"
                  title="Actualizar conexiones de IA"
               >
                  <RefreshCw size={16} className={pending === 'scan' ? 'spin' : ''} />
                  <span>Actualizar</span>
               </button>
            )}
         </div>
         <p className="muted">
            {desktop && 'Elige qué aplicación conectar. '}La conexión incluye una guía de diseño y
            permite a la IA ver, crear, editar y exportar todos tus proyectos locales.
         </p>
         {desktop && (
            <div className="agent-list" aria-busy={pending !== null}>
               <ul aria-live="polite">
                  {clients.map((client) => (
                     <li key={client.id} className="row">
                        <img
                           className="agent-logo"
                           data-agent={client.id}
                           src={logos[client.id]}
                           alt=""
                           width={24}
                           height={24}
                        />
                        <div className="grow">
                           {client.name}
                           {client.state === 'conflict' ? (
                              <small className="agent-conflict">
                                 {client.detail || 'Ya existe otra configuración de Blocksmith.'}
                              </small>
                           ) : client.state === 'error' ? (
                              <small className="error">
                                 {client.detail ||
                                    'Revisa los ajustes del cliente y pulsa Actualizar.'}
                              </small>
                           ) : null}
                        </div>
                        {client.state === 'installed' && (
                           <span className="agent-ready">
                              <Check size={16} /> Configurado
                           </span>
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
                  ))}
               </ul>
               {error && (
                  <p role="alert" className="error">
                     {error}
                  </p>
               )}
               {clients.some((client) => client.state === 'installed') && (
                  <p className="muted" role="status">
                     Tras conectar, reinicia la aplicación y autoriza el acceso a Blocksmith si te
                     lo pide.
                  </p>
               )}
            </div>
         )}
         <details className="agent-manual" open={!desktop}>
            <summary className="row">
               Configuración manual <ChevronDown size={16} />
            </summary>
            <div className="stack">
               <div className="segment">
                  {formats.map(({ name, logo }, index) => (
                     <button
                        key={name}
                        aria-pressed={selection === index}
                        onClick={() => select(index)}
                     >
                        {logo ? (
                           <img
                              src={logo}
                              data-agent={name.toLowerCase()}
                              alt=""
                              width={16}
                              height={16}
                           />
                        ) : (
                           <Braces size={16} />
                        )}
                        {name}
                     </button>
                  ))}
               </div>
               <CopyField key={format.name} label={format.label} text={format.text} />
               <p className="muted">
                  Sustituye los marcadores por las rutas completas del ejecutable ({executable}) y
                  del servidor (<code>{entryPoint}</code>). En Windows, escribe <code>\\</code> para
                  separar carpetas.
               </p>
               <p className="muted">
                  {format.name === 'Codex' && !desktop
                     ? 'Este proyecto ya incluye el servidor. Abre una sesión nueva de Codex en esta carpeta. Copia la configuración solo si quieres usarlo desde otros proyectos.'
                     : 'Agrega la entrada blocksmith sin sustituir los demás servidores. Reinicia la aplicación y autoriza el acceso si te lo pide.'}
               </p>
            </div>
         </details>
      </section>
   );
}
