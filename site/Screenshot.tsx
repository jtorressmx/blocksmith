import { X, ZoomIn } from 'lucide-react';
import { useRef } from 'react';

type Illustration = {
   name: string;
   image: string;
   alt: string;
   caption: string;
   width?: number;
   height?: number;
};

/** Provide a high-resolution view without leaving the reading position.
 * @param props Illustration settings.
 * @param props.topic Topic with a screenshot and descriptive caption.
 * @returns An inline figure and a modal with a scrollable full-size image.
 */
export function Screenshot({ topic }: { topic: Illustration }) {
   const dialog = useRef<HTMLDialogElement>(null);
   return (
      <figure className="screenshot">
         <button
            aria-label={'Ampliar captura de ' + topic.name}
            onClick={() => dialog.current?.showModal()}
         >
            <img
               src={topic.image}
               alt={topic.alt}
               width={topic.width ?? 1160}
               height={topic.height ?? 700}
               loading="lazy"
            />
            <ZoomIn size={20} />
         </button>
         <figcaption>{topic.caption}</figcaption>
         <dialog
            ref={dialog}
            aria-label={topic.name}
            onClick={(event) => {
               if (event.target === event.currentTarget) dialog.current?.close();
            }}
         >
            <div className="photo-bar">
               <strong>{topic.name}</strong>
               <button aria-label="Cerrar captura" onClick={() => dialog.current?.close()}>
                  <X size={22} />
               </button>
            </div>
            <div className="photo-scroll" tabIndex={0}>
               <img src={topic.image} alt={topic.alt} loading="lazy" />
            </div>
            <p>Desliza la imagen para ver los detalles.</p>
         </dialog>
      </figure>
   );
}
