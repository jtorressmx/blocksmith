import { MessageSquare, MessageSquareOff, Radio, RadioOff } from 'lucide-react';

import { versionLabel } from '@shared/versions.ts';
import type { Draft, Task } from './live.ts';
import { workingTitle } from '@/app/workspace.ts';

const phases = {
   planning: 'Diseño',
   review: 'Revisión',
   structure: 'Estructura',
   interior: 'Interior',
   landscape: 'Paisaje',
   lighting: 'Iluminación',
   correction: 'Corrección',
};

/** Identify an active project in a thumbnail or the model header.
 * @param props Badge context.
 * @param props.detail Public stage description.
 * @param props.viewer Use the inline header treatment instead of the card overlay.
 * @returns A status with the full accessible name even in compact layouts.
 */
export function ActivityBadge({ detail, viewer }: { detail: string; viewer?: boolean }) {
   return (
      <span
         className={viewer ? 'viewer-activity' : 'draft-status'}
         role="status"
         aria-label={workingTitle}
         title={detail}
      >
         <Radio size={16} aria-hidden="true" />
         <span>{workingTitle}</span>
         <span aria-hidden="true">MCP</span>
      </span>
   );
}

/** Show only an announced task or an actual draft in the current flight.
 * @param props Public status.
 * @param props.draft Current proposal and optional public activity, absent before the first batch.
 * @param props.task Public task for the saved model before the first batch.
 * @param props.version Edition and release key of the selected project.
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
   const activity = draft ?? task;
   if (!activity || (!draft && (!messages || !connected))) return null;
   const { mcpVersion, message, phase } = activity;
   return (
      <div className="live-status float" role="status" aria-atomic="true">
         <div className="row">
            <Radio size={18} aria-hidden="true" />
            <strong>{draft ? (draft.committed ? 'Guardado' : 'Borrador') : workingTitle}</strong>
            {messages && phase && <span className="muted">{phases[phase]}</span>}
         </div>
         {mcpVersion && (
            <div className="muted">
               MCP {mcpVersion} · Minecraft {versionLabel(version)}
            </div>
         )}
         {messages && message && <p dir="auto">{message}</p>}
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
         <legend>{workingTitle}</legend>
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
            aria-pressed={live && messages}
            disabled={!live}
            onClick={() => showMessages(!messages)}
            title={
               !live
                  ? 'Activa la vista en vivo para ver mensajes'
                  : messages
                    ? 'Ocultar mensajes de la IA'
                    : 'Mostrar mensajes de la IA'
            }
         >
            {live && messages ? <MessageSquare size={18} /> : <MessageSquareOff size={18} />}
            Mensajes
         </button>
      </fieldset>
   );
}
