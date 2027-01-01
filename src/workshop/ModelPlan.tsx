import { ArrowRight, BookOpen, ChevronRight, Film } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { WorkshopModel } from '@shared/model-family.ts';
import type { ModelPlan, PlanCard, SavedPlan, Sketch } from '@shared/model-plan.ts';
import { message, readPlan } from '@/api/client.ts';
import { fold } from '@/app/workspace.ts';
import { Dialog } from '@/components/Controls.tsx';
import { ModelIcon } from './ModelCard.tsx';
import './model-plan.css';

const sections = {
   variants: 'Variantes',
   states: 'Estados',
   animations: 'Animaciones',
   events: 'Eventos',
   sounds: 'Sonidos',
   effects: 'Efectos',
};
type Section = keyof typeof sections;
const inventoryKinds = {
   item: 'Objeto',
   spawn_egg: 'Huevo generador',
   concept: 'Icono conceptual',
};

/** Draw the exact transparent bitmap without smoothing or external image requests.
 * @param props Drawing and accessibility.
 * @param props.art Validated pixel rows.
 * @param props.label Accessible description for artwork without a caption.
 * @returns A native resolution drawing enlarged by CSS.
 */
function PixelSketch({ art, label }: { art: Sketch; label?: string }) {
   const ref = useRef<HTMLCanvasElement>(null);
   useLayoutEffect(() => {
      const ctx = ref.current?.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, art.rows.length, art.rows.length);
      art.rows.forEach((row, y) =>
         [...row].forEach((key, x) => {
            if (key === '.') return;
            ctx.fillStyle = art.palette[key];
            ctx.fillRect(x, y, 1, 1);
         })
      );
   }, [art]);
   return (
      <canvas
         ref={ref}
         width={art.rows.length}
         height={art.rows.length}
         aria-hidden={!label}
         role="img"
         aria-label={label}
      />
   );
}

/** Show an agent's design before construction or compare it with the published family.
 * @param props Current plan or legacy model.
 * @param props.plan Public design with pixel previews.
 * @param props.model Optional published data for live inspection.
 * @param props.variantId Appearance selected in the 3D viewport.
 * @param props.open Open a published resource by section and stable ID.
 * @returns Inventory, action diagrams, supporting artwork and navigable media.
 */
export function ModelSheet({
   plan,
   model,
   variantId,
   open,
}: {
   plan?: ModelPlan;
   model?: WorkshopModel;
   variantId?: string;
   open?: (section: Section, id: string) => void;
}) {
   const inventory = plan?.inventory;
   const dependencies = new Map(plan?.dependencies.map((item) => [item.id, item]));
   return (
      <div className="model-sheet">
         <section>
            <h2>Inventario</h2>
            <div className="sheet-item">
               <div className="inventory-slot">
                  {inventory ? (
                     <PixelSketch art={inventory.icon} />
                  ) : (
                     model && <ModelIcon item={model} />
                  )}
               </div>
               <div>
                  <strong>{inventory?.name ?? model?.name}</strong>
                  <p>
                     {inventory
                        ? inventoryKinds[inventory.kind]
                        : 'Vista del modelo · Sin icono de inventario'}
                  </p>
               </div>
            </div>
            {!plan && (
               <p>Este modelo se publicó sin ficha. Se muestran los recursos disponibles.</p>
            )}
         </section>
         {(plan || !!model?.variants.length) && (
            <section>
               <h2>Variantes</h2>
               <div className="sheet-variants">
                  {[
                     { id: 'base', name: 'Base', sketch: plan?.base },
                     ...(plan?.variants ?? model?.variants ?? []),
                  ].map((entry) => {
                     const live =
                        entry.id === 'base' || model?.variants.some((v) => v.id === entry.id);
                     const content = (
                        <>
                           {'sketch' in entry && entry.sketch ? (
                              <PixelSketch art={entry.sketch} />
                           ) : entry.id === 'base' && model ? (
                              <ModelIcon item={model} />
                           ) : null}
                           <span>{entry.name}</span>
                           {model && !live && <small>Pendiente</small>}
                        </>
                     );
                     return model && live ? (
                        <button
                           key={entry.id}
                           aria-pressed={entry.id === variantId}
                           onClick={() => open?.('variants', entry.id)}
                        >
                           {content}
                        </button>
                     ) : (
                        <div key={entry.id}>{content}</div>
                     );
                  })}
               </div>
            </section>
         )}
         {plan && (
            <section>
               <h2>
                  Funciones <span>{plan.functions.length}</span>
               </h2>
               {plan.functions.map((fn) => {
                  const clip = plan.animations.find((item) => item.id === fn.animationId);
                  const event = plan.events.find((item) => item.id === fn.eventId);
                  return (
                     <article className="sheet-function" key={fn.id}>
                        <strong>{fn.name}</strong>
                        <p>{fn.trigger}</p>
                        {fn.scene && (
                           <div className="sheet-scene">
                              <PixelSketch art={fn.scene} label={fn.name} />
                           </div>
                        )}
                        <div className="sheet-result">
                           <ArrowRight size={16} />
                           <span>{fn.result}</span>
                        </div>
                        {event && <small>Evento · {event.name}</small>}
                        {clip &&
                           (model?.animations?.some((item) => item.id === clip.id) ? (
                              <button
                                 className="sheet-motion"
                                 onClick={() => open?.('animations', clip.id)}
                              >
                                 <Film size={16} />
                                 {clip.name}
                              </button>
                           ) : (
                              <small>Animación · {clip.name}</small>
                           ))}
                        {(['inputs', 'outputs'] as const).map((group) =>
                           fn[group].map((key) => {
                              const item = dependencies.get(key);
                              return (
                                 item && (
                                    <div className="sheet-item" key={group + key}>
                                       <PixelSketch art={item.sketch} />
                                       <div>
                                          <small>{group === 'inputs' ? 'Entrada' : 'Salida'}</small>
                                          <strong>{item.name}</strong>
                                       </div>
                                    </div>
                                 )
                              );
                           })
                        )}
                     </article>
                  );
               })}
            </section>
         )}
         {!plan && (model?.purpose?.use || model?.purpose?.interactions?.length) && (
            <section>
               <h2>Uso previsto</h2>
               {[model.purpose.use, ...(model.purpose.interactions ?? [])].map(
                  (value, i) => value && <p key={i}>{value}</p>
               )}
            </section>
         )}
         {!!plan?.dependencies.length && (
            <section>
               <h2>
                  Dependencias <span>{plan.dependencies.length}</span>
               </h2>
               {plan.dependencies.map((item) => (
                  <div key={item.id} className="sheet-item">
                     <PixelSketch art={item.sketch} />
                     <div>
                        <strong>{item.name}</strong>
                        <p>{item.role}</p>
                     </div>
                  </div>
               ))}
            </section>
         )}
         {(['states', 'animations', 'events', 'sounds', 'effects'] as const).map((section) => {
            const actual = section === 'effects' ? model?.visuals?.effects : model?.[section];
            const members = plan?.[section] ?? actual ?? [];
            if (!members.length && section !== 'animations') return null;
            return (
               <section key={section}>
                  <h2>
                     {sections[section]} <span>{members.length}</span>
                  </h2>
                  {!members.length && <p>Sin animaciones</p>}
                  {members.map((member) => {
                     const live = actual?.find((item) => item.id === member.id);

                     const animation =
                        section === 'animations'
                           ? plan?.animations.find((item) => item.id === member.id)
                           : undefined;
                     const clip =
                        section === 'animations'
                           ? model?.animations?.find((item) => item.id === member.id)
                           : undefined;
                     const content = (
                        <>
                           <span className="grow">
                              <strong>{live?.name ?? member.name}</strong>
                              {animation && <small>{animation.action}</small>}
                              {clip && <small>{clip.durationMs / 1000} s</small>}
                              {model && !live && <small>Pendiente</small>}
                           </span>
                        </>
                     );
                     return live && open ? (
                        <button
                           className="sheet-item"
                           key={member.id}
                           onClick={() => open(section, member.id)}
                        >
                           {content}
                           <ChevronRight size={16} />
                        </button>
                     ) : (
                        <div className="sheet-item" key={member.id}>
                           {content}
                        </div>
                     );
                  })}
               </section>
            );
         })}
      </div>
   );
}

/** Load one public design only while the user is inspecting it.
 * @param props Current revision selection.
 * @param props.card Project plan summary.
 * @param props.close Dismiss the sheet.
 * @returns A cancellable plan reader.
 */
function PlanDialog({ card, close }: { card: PlanCard; close: () => void }) {
   const [data, set] = useState<SavedPlan>();
   const [error, fail] = useState('');
   useEffect(() => {
      const controller = new AbortController();
      const { signal } = controller;
      void readPlan(card.planId, signal)
         .then((result) => {
            if (!signal.aborted) set(result);
         })
         .catch((error) => {
            if (!signal.aborted) fail(message(error));
         });
      return () => controller.abort();
   }, [card.planId]);
   return (
      <Dialog title={card.name} close={close}>
         {error ? (
            <p role="alert">{error}</p>
         ) : data ? (
            <ModelSheet plan={data.plan} />
         ) : (
            <p role="status">Cargando ficha…</p>
         )}
      </Dialog>
   );
}

/** Find planned designs by label, public plan revision or the linked model.
 * @param plans Public plans from the selected workspace.
 * @param term Normalized search query.
 * @returns Matching plans in recency order.
 */
export function matchingPlans(plans: PlanCard[], term: string) {
   return plans.filter(
      (p) => fold(p.name).includes(term) || p.planId === term || p.replace?.id === term
   );
}

/** Offer planned designs without exposing private geometry.
 * @param props Visible project.
 * @param props.plans Pending revisions in this workspace.
 * @returns A searchable row of pending sheets and the open dialog.
 */
export function PlanShelf({ plans }: { plans: PlanCard[] }) {
   const [id, show] = useState<string>();
   const card = plans.find((p) => p.planId === id);
   if (!plans.length) return null;
   return (
      <section className="plan-shelf">
         <h2>Fichas en preparación</h2>
         <div>
            {plans.map((p) => (
               <button key={p.planId} className="btn" onClick={() => show(p.planId)}>
                  <BookOpen size={18} />
                  <span className="ellipsis">{p.name}</span>
               </button>
            ))}
         </div>
         {card && <PlanDialog card={card} close={() => show(undefined)} />}
      </section>
   );
}
