import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

import type { Project } from '../shared/types.ts';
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

/** Generate a usable stdio client configuration for this installation.
 * @param props Integration context.
 * @param props.app Local executable and server paths.
 * @param props.project Optional target to identify in the brief.
 * @returns Agent setup and a project-specific prompt.
 */
export function Connect({ app, project }: { app: Workspace; project?: Project }) {
   const [format, select] = useState('Codex');
   const { node, mcp, desktop } = app.config;
   const settings = {
      command: node,
      args: [mcp],
      env: desktop ? { ELECTRON_RUN_AS_NODE: '1' } : undefined,
   };
   const config =
      format === 'Codex'
         ? '[mcp_servers.blocksmith]\ncommand = ' +
           JSON.stringify(node) +
           '\nargs = ' +
           JSON.stringify(settings.args) +
           (desktop ? '\nenv = { ELECTRON_RUN_AS_NODE = "1" }' : '')
         : JSON.stringify({ mcpServers: { blocksmith: settings } }, null, 2);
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
            El agente podrá consultar tus bloques, crear construcciones, modificarlas y exportarlas
            en esta biblioteca local.
         </p>
         <div className="segment">
            {['Codex', 'JSON'].map((id) => (
               <button key={id} aria-pressed={format === id} onClick={() => select(id)}>
                  {id}
               </button>
            ))}
         </div>
         <CopyField
            key={format}
            label={format === 'Codex' ? '~/.codex/config.toml' : 'Configuración del cliente MCP'}
            text={config}
         />
         <p className="muted">
            {format === 'Codex' && !desktop
               ? 'Este proyecto ya incluye el servidor. Abre una sesión nueva de Codex en esta carpeta. Copia la configuración solo si quieres usarlo desde otros proyectos.'
               : 'Agrega la entrada blocksmith a tu cliente de confianza y reinícialo. Conserva los demás servidores. El agente puede trabajar con la ventana cerrada.'}
         </p>
         <CopyField
            label="Ejemplo para tu agente"
            text={
               'Usa el MCP blocksmith. ' +
               target +
               ' Consulta los bloques disponibles y diseña una casa de madera de 9 × 11, con ventanas y una entrada transitable. Verifica las medidas y exporta el .litematic.'
            }
         />
      </Dialog>
   );
}
