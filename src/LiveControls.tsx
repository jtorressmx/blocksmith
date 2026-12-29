import { MessageSquare, MessageSquareOff, Radio, RadioOff } from 'lucide-react';

import type { Draft, Task } from './live.ts';

const phases = {
   planning: 'Diseño',
   review: 'Revisión',
   structure: 'Estructura',
   interior: 'Interior',
   landscape: 'Paisaje',
   lighting: 'Iluminación',
   correction: 'Corrección',
};

/** Distinguish an empty flight awaiting an agent from a connected draft.
 * @param props Public status.
 * @param props.draft Current proposal and optional public activity, absent before the first batch.
 * @param props.task Public task for the saved model before the first batch.
 * @param props.version Minecraft Java release of the selected project.
 * @param props.connected Authenticated publisher presence, unknown while connecting.
 * @param props.messages Whether the player wants activity text during flight.
 * @returns A noninteractive status outside the central reticle.
 */
export function LiveStatus({
   draft,
   task,
   version,
   connected,
   messages,
}: {
   draft?: Draft;
   task?: Task;
   version: string;
   connected?: boolean;
   messages: boolean;
}) {
   const mcp = draft?.mcpVersion ?? task?.mcpVersion;
   const versions = mcp && (
      <div className="muted">
         MCP {mcp} · Minecraft Java {version}
      </div>
   );
   if (!draft) {
      if (!messages || connected === undefined) return null;
      return (
         <div className="live-status float" role="status">
            <div className="row">
               {connected ? <Radio size={18} /> : <RadioOff size={18} />}
               <strong>{connected ? 'IA conectada' : 'Esperando a la IA'}</strong>
               {connected && task?.phase && <span className="muted">{phases[task.phase]}</span>}
            </div>
            {connected && versions}
            <p dir="auto">
               {connected
                  ? (task?.message ?? 'Verás los bloques cuando llegue el primer lote.')
                  : 'Si la IA ya está construyendo, comprueba que use este proyecto y la versión actual de Blocksmith.'}
            </p>
         </div>
      );
   }
   return (
      <div className="live-status float" role="status" aria-atomic="true">
         <div className="row">
            <Radio size={18} />
            <strong>{draft.committed ? 'Guardado' : 'Borrador'}</strong>
            {messages && draft.phase && <span className="muted">{phases[draft.phase]}</span>}
         </div>
         {versions}
         {messages && draft.message && <p dir="auto">{draft.message}</p>}
      </div>
   );
}

/** Let the player hide activity independently from the draft during a paused flight.
 * @param props Flight preferences.
 * @param props.live Whether visible flights receive drafts.
 * @param props.messages Whether to show the latest explanation.
 * @param props.enable Receives the new observation preference.
 * @param props.showMessages Receives the new activity card preference.
 * @returns A labeled group of MCP preview and message toggles.
 */
export function LiveSettings({
   live,
   messages,
   enable,
   showMessages,
}: {
   live: boolean;
   messages: boolean;
   enable: (value: boolean) => void;
   showMessages: (value: boolean) => void;
}) {
   return (
      <fieldset className="pause-settings pause-live">
         <legend>Construcción con MCP</legend>
         <button
            className="btn"
            aria-pressed={live}
            onClick={() => enable(!live)}
            title={live ? 'Ver solo la construcción guardada' : 'Ver el borrador en vuelo libre'}
         >
            {live ? <Radio size={18} /> : <RadioOff size={18} />}
            Vista en vivo
         </button>
         <button
            className="btn"
            aria-pressed={messages}
            disabled={!live}
            onClick={() => showMessages(!messages)}
            title={messages ? 'Ocultar mensajes de la IA' : 'Mostrar mensajes de la IA'}
         >
            {messages ? <MessageSquare size={18} /> : <MessageSquareOff size={18} />}
            Mensajes
         </button>
      </fieldset>
   );
}
