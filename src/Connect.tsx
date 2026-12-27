import { Check, Copy, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';

import { type AgentId, type AgentStatus, codexEntry, mcpSettings } from '../shared/agents.ts';
import type { Project } from '../shared/types.ts';
import { agents, installAgent, message } from './client.ts';
import { Dialog } from './Controls.tsx';
import type { Workspace } from './workspace.ts';
import './connect.css';

/** Let the user copy a locally generated configuration or instruction.
 * @param props Copy content.
 * @param props.label Name of the text.
 * @param props.text Complete clipboard value.
 * @returns Selectable text with a copy action.
 */
export function CopyField({ label, text }: { label: string; text: string }) {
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
            <button type="button" onClick={copy}>
               {status === 'Copiado' ? <Check size={16} /> : <Copy size={16} />}
               {status === 'Copiado' ? status : 'Copiar'}
            </button>
         </div>
         <pre tabIndex={0}>{text}</pre>
         {status && status !== 'Copiado' && <small role="status">{status}</small>}
      </section>
   );
}

/** Show user-level registration options and keep each client's result visible. No inputs.
 * @returns Desktop installation controls and recovery instructions.
 */
function AgentList() {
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
      void refresh();
   }, []);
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
      <section className="agent-list" aria-busy={pending !== null}>
         <div className="row">
            <strong className="grow">Instalar en tu perfil</strong>
            <button type="button" onClick={refresh} disabled={pending !== null}>
               <RefreshCw size={16} className={pending === 'scan' ? 'spin' : ''} />
               {pending === 'scan' ? 'Comprobando…' : 'Actualizar'}
            </button>
         </div>
         <ul aria-live="polite">
            {clients.map((client) => (
               <li key={client.id} className="row">
                  <div className="grow">
                     {client.name}
                     {client.state === 'conflict' ? (
                        <small className="agent-conflict">
                           {client.detail || 'Ya existe otra configuración de Blocksmith.'}
                        </small>
                     ) : client.state === 'error' ? (
                        <small className="error">
                           {client.detail || 'Revisa los ajustes del cliente y pulsa Actualizar.'}
                        </small>
                     ) : client.detail ? (
                        <small className="muted">{client.detail}</small>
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
                        className="btn primary"
                        aria-label={'Instalar MCP en ' + client.name}
                        disabled={pending !== null}
                        onClick={() => void install(client)}
                     >
                        {pending === client.id ? 'Instalando…' : 'Instalar'}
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
               Reinicia el agente y autoriza a Blocksmith si te lo pide.
            </p>
         )}
      </section>
   );
}

/** Generate a usable stdio client configuration for this installation.
 * @param props Integration context.
 * @param props.app Local executable and server paths.
 * @param props.project Optional target to identify in the brief.
 * @returns Agent setup and a project-specific prompt.
 */
export function Connect({ app, project }: { app: Workspace; project?: Project }) {
   const [selection, select] = useState(0);
   const { node, mcp, desktop } = app.config;
   const settings = mcpSettings(node, mcp, desktop);
   const formats = [
      {
         name: 'Codex',
         label: '~/.codex/config.toml',
         text: codexEntry(node, mcp, desktop),
      },
      {
         name: 'VS Code',
         label: 'mcp.json',
         text: JSON.stringify({ servers: { blocksmith: { type: 'stdio', ...settings } } }, null, 2),
      },
      {
         name: 'JSON',
         label: 'Configuración del cliente MCP',
         text: JSON.stringify({ mcpServers: { blocksmith: settings } }, null, 2),
      },
   ];
   const format = formats[selection];
   const target = project
      ? 'Inspecciona el proyecto ' +
        project.id +
        ' de Java ' +
        project.version +
        ' y trabaja en él.'
      : 'Crea un proyecto con una versión Java instalada.';
   return (
      <Dialog title="Conectar MCP" close={() => app.show(null)}>
         <p className="muted">
            El agente podrá crear, modificar y exportar construcciones de toda tu biblioteca local.
         </p>
         {desktop && <AgentList />}
         <details className="agent-manual" open={!desktop}>
            <summary>Configuración manual</summary>
            <div className="stack">
               <div className="segment">
                  {formats.map(({ name }, index) => (
                     <button
                        key={name}
                        aria-pressed={selection === index}
                        onClick={() => select(index)}
                     >
                        {name}
                     </button>
                  ))}
               </div>
               <CopyField key={format.name} label={format.label} text={format.text} />
               <p className="muted">
                  {format.name === 'Codex' && !desktop
                     ? 'Este proyecto ya incluye el servidor. Abre una sesión nueva de Codex en esta carpeta. Copia la configuración solo si quieres usarlo desde otros proyectos.'
                     : 'Agrega la entrada blocksmith sin sustituir los demás servidores. Reinicia el agente y autoriza el acceso si te lo pide.'}
               </p>
            </div>
         </details>
         <CopyField
            label="Ejemplo para tu agente"
            text={
               'Usa el MCP blocksmith. ' +
               target +
               ' Construye una casa de madera de 9 × 11 con ventanas y una entrada transitable. Exporta el .litematic.'
            }
         />
      </Dialog>
   );
}
