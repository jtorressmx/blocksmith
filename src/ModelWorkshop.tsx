import {
   ArrowLeft,
   ChevronLeft,
   ChevronRight,
   Focus,
   Pause,
   Play,
   RotateCcw,
   RotateCw,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { PublishedModel } from '../shared/voxels.ts';
import { modelView } from './scene/modelView.ts';
import './model-workshop.css';

/** Observe a published model without changing its design or the agent's private work.
 * @param props Workshop inputs.
 * @param props.model One immutable published revision, remounted on replacement.
 * @returns A rotatable object, read-only palette and controls for its public steps.
 */
export function ModelWorkshop({ model }: { model: PublishedModel }) {
   const { design, stepCount } = model;
   const [step, setStep] = useState(stepCount);
   const [playing, play] = useState(false);
   const [failed, fail] = useState(false);
   const surface = useRef<HTMLDivElement>(null);
   const view = useRef<ReturnType<typeof modelView> | null>(null);
   const steps = useRef<HTMLOListElement>(null);
   const colors = [...new Set(Object.values(design.palette).map((hex) => hex.toUpperCase()))];

   useLayoutEffect(() => {
      if (!surface.current) return;
      try {
         const scene = modelView(surface.current, design, () => fail(true));
         view.current = scene;
         return () => {
            scene.dispose();
            view.current = null;
         };
      } catch {
         fail(true);
      }
   }, [design]);
   useLayoutEffect(() => {
      try {
         view.current?.show(step);
      } catch {
         fail(true);
      }
      const list = steps.current;
      const item = list?.children[step - 1];
      if (!list || !item) return;
      const outer = list.getBoundingClientRect();
      const row = item.getBoundingClientRect();
      if (row.top < outer.top) list.scrollTop -= outer.top - row.top;
      else if (row.bottom > outer.bottom) list.scrollTop += row.bottom - outer.bottom;
   }, [design, step]);
   useEffect(() => {
      if (!playing || failed) return;
      const timer = window.setTimeout(() => {
         setStep(step + 1);
         if (step + 1 === stepCount) play(false);
      }, 1200);
      return () => clearTimeout(timer);
   }, [playing, failed, step, stepCount]);

   /** Pause playback at a chosen step.
    * @param next One-based frame selected in the list, slider or transport controls.
    * @returns Nothing.
    */
   function seek(next: number) {
      play(false);
      setStep(next);
   }

   /** Start at the first frame after reaching the end, otherwise pause or resume. No inputs.
    * @returns Nothing.
    */
   function toggle() {
      if (step === stepCount) setStep(1);
      play(!playing);
   }

   return (
      <main className="wrap workshop">
         <div className="row workshop-heading">
            <a
               className="icon"
               href="#modelos"
               aria-label="Volver a modelos"
               title="Volver a modelos"
            >
               <ArrowLeft size={22} />
            </a>
            <h1>{model.name}</h1>
            <span className="muted">{model.stage === 'sketch' ? 'Boceto' : 'Terminado'}</span>
         </div>
         <div className="workbench">
            <section className="model-player" aria-label="Visor 3D">
               <div className="model-stage">
                  <div
                     className="model-orbit"
                     ref={surface}
                     tabIndex={0}
                     role="group"
                     aria-label={
                        'Modelo 3D de ' +
                        model.name +
                        '. Arrastra o usa las flechas para girar. Inicio restablece la vista.'
                     }
                  />
                  {failed ? (
                     <p role="alert">No se pudo mostrar el modelo. Vuelve a abrir el taller.</p>
                  ) : (
                     <div className="segment model-camera">
                        <button
                           aria-label="Girar a la izquierda"
                           title="Girar a la izquierda"
                           onClick={() => view.current?.turn(Math.PI / 2)}
                        >
                           <RotateCcw size={18} />
                        </button>
                        <button
                           aria-label="Restablecer vista"
                           title="Restablecer vista"
                           onClick={() => view.current?.reset()}
                        >
                           <Focus size={18} />
                        </button>
                        <button
                           aria-label="Girar a la derecha"
                           title="Girar a la derecha"
                           onClick={() => view.current?.turn(-Math.PI / 2)}
                        >
                           <RotateCw size={18} />
                        </button>
                     </div>
                  )}
               </div>
               {stepCount > 1 && !failed && (
                  <div className="row model-playback">
                     <button
                        className="icon"
                        title="Paso anterior"
                        aria-label="Paso anterior"
                        disabled={step === 1}
                        onClick={() => seek(step - 1)}
                     >
                        <ChevronLeft size={20} />
                     </button>
                     <button
                        className="btn primary"
                        aria-label={playing ? 'Pausar' : 'Reproducir pasos'}
                        title={playing ? 'Pausar' : 'Reproducir pasos'}
                        onClick={toggle}
                     >
                        {playing ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}
                     </button>
                     <button
                        className="icon"
                        title="Paso siguiente"
                        aria-label="Paso siguiente"
                        disabled={step === stepCount}
                        onClick={() => seek(step + 1)}
                     >
                        <ChevronRight size={20} />
                     </button>
                     <input
                        className="grow"
                        type="range"
                        min={1}
                        max={stepCount}
                        value={step}
                        aria-label="Paso del modelo"
                        aria-valuetext={design.steps[step - 1].label}
                        onChange={(event) => seek(event.target.valueAsNumber)}
                     />
                     <span aria-live="polite">
                        {step} / {stepCount}
                     </span>
                  </div>
               )}
            </section>
            <aside className="model-inspector" aria-label="Detalles del modelo">
               <h2>Pasos del modelo</h2>
               <ol ref={steps}>
                  {design.steps.map(({ label }, index) => (
                     <li key={index}>
                        <button
                           aria-current={step === index + 1 ? 'step' : undefined}
                           onClick={() => seek(index + 1)}
                        >
                           <span>{index + 1}</span>
                           {label}
                        </button>
                     </li>
                  ))}
               </ol>
               <section className="model-palette" aria-label="Paleta de colores">
                  <h2>Paleta</h2>
                  <div className="row">
                     {colors.map((hex) => (
                        <span
                           key={hex}
                           role="img"
                           aria-label={hex}
                           title={hex}
                           style={{ backgroundColor: hex }}
                        />
                     ))}
                  </div>
                  <p className="muted">{model.size.join(' × ')} píxeles</p>
               </section>
            </aside>
         </div>
      </main>
   );
}
