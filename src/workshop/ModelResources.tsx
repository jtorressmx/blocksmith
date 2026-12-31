import { Box, Copy, FileAudio, SlidersHorizontal, Sparkles } from 'lucide-react';

import type { WorkshopModel } from '@shared/model-family.ts';
import { HelpTip } from '@/components/Controls.tsx';
import type { Workspace } from '@/app/workspace.ts';

const soundOrigins = {
   user: { title: 'Audio importado', icon: FileAudio },
   generated: { title: 'Audio generado', icon: Sparkles },
   procedural: { title: 'Audio procedural', icon: SlidersHorizontal },
};

/** Identify the source of one asset without expanding the surrounding inspector.
 * @param props Asset displayed in the workshop.
 * @param props.model Active published revision.
 * @param props.assetId Content ID of the take, layer or texture.
 * @param props.label Visible name of the use associated with the icon.
 * @returns A compact origin hint, or nothing when the source is unknown.
 */
export function ResourceTip({
   model,
   assetId,
   label,
}: {
   model: WorkshopModel;
   assetId: string;
   label: string;
}) {
   const resource = model.minecraftResources?.[assetId];
   const clip = model.independentSounds?.[assetId];
   if (clip) {
      const { title, icon: Icon } = soundOrigins[clip.source];
      return (
         <HelpTip label={title + ' · ' + label} icon={<Icon size={16} />}>
            <strong>{title}</strong>
            <span>{clip.name}</span>
         </HelpTip>
      );
   }
   if (!resource) return null;
   return (
      <HelpTip label={'Recurso de Minecraft · ' + label} icon={<Box size={16} />}>
         <strong>Minecraft Java {resource.version}</strong>
         <code>minecraft:{resource.kind === 'sound' ? resource.event : resource.key}</code>
         {resource.kind === 'sound' && <span>Variante {resource.variant}</span>}
         {resource.file && <span>{resource.file}</span>}
      </HelpTip>
   );
}

/** Credit direct game references once per asset, keeping each use visible for reuse.
 * @param props Workshop resource inputs.
 * @param props.model Published family and resolved dependencies.
 * @param props.copy Copy the exact catalogue reference for the agent.
 * @returns A source list or nothing for independent content.
 */
export function ModelResources({
   model,
   copy,
}: {
   model: WorkshopModel;
   copy: Workspace['copyId'];
}) {
   const resources = model.minecraftResources;
   if (!resources) return null;
   const uses = new Map<string, string[]>();
   /** Associate a local reference with the name shown in the workshop.
    * @param id Imported asset identifier.
    * @param label Take, layer or texture using the asset.
    * @returns Nothing.
    */
   function add(id: string, label: string) {
      if (!resources?.[id]) return;
      const labels = uses.get(id);
      if (labels) labels.push(label);
      else uses.set(id, [label]);
   }
   for (const cue of model.sounds ?? []) {
      const prefix = cue.name + ' · ';
      cue.samples.forEach((take, i) => add(take.assetId, prefix + 'Toma ' + (i + 1)));
      cue.layers?.forEach((layer, i) => add(layer.assetId, prefix + 'Capa ' + (i + 1)));
   }
   for (const texture of model.visuals?.textures ?? []) {
      if (texture.assetId) add(texture.assetId, 'Textura · ' + (texture.name ?? texture.id));
   }
   if (!uses.size) return null;
   return (
      <section className="model-resources">
         <h2>Recursos de Minecraft</h2>
         <ul>
            {[...uses].map(([id, labels]) => {
               const resource = resources[id];
               const local =
                  resource.kind === 'sound'
                     ? {
                          edition: resource.edition,
                          version: resource.version,
                          event: resource.event,
                          variant: resource.variant,
                       }
                     : { edition: resource.edition, version: resource.version, key: resource.key };
               const name = labels.join(', ');
               const label = 'Copiar referencia de ' + name;
               return (
                  <li key={id}>
                     <div className="row">
                        <ResourceTip model={model} assetId={id} label={name} />
                        <strong className="grow">{name}</strong>
                        <button
                           className="icon"
                           title={label}
                           aria-label={label}
                           onClick={() => void copy(JSON.stringify(local), 'resource')}
                        >
                           <Copy size={16} />
                        </button>
                     </div>
                  </li>
               );
            })}
         </ul>
      </section>
   );
}
