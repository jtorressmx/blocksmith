import { ChevronDown, Search, X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';

/** Render a native dialog with dismissible backdrop and focus management.
 * @param props Dialog content and actions.
 * @param props.title Heading read on opening.
 * @param props.close Dismiss callback taking no arguments.
 * @param props.children Content below the heading.
 * @returns Accessible modal surface.
 */
export function Dialog({
   title,
   close,
   children,
}: {
   title: string;
   close: () => void;
   children: ReactNode;
}) {
   const ref = useRef<HTMLDialogElement>(null);
   const label = useId();
   useEffect(() => {
      const el = ref.current;
      el?.showModal();
      return () => el?.close();
   }, []);
   return (
      <dialog
         aria-labelledby={label}
         ref={ref}
         onCancel={close}
         onClick={(e) => {
            if (e.target === e.currentTarget) close();
         }}
      >
         <div className="dialog-body stack">
            <div className="row">
               <h2 id={label} className="grow">
                  {title}
               </h2>
               <button aria-label="Cerrar" className="icon" onClick={close}>
                  <X size={20} />
               </button>
            </div>
            {children}
         </div>
      </dialog>
   );
}

/** Offer an accessible filter with a clear action.
 * @param props Query controls.
 * @param props.label Search field description.
 * @param props.value Current query.
 * @param props.change Receives each new query.
 * @returns Search input.
 */
export function SearchBox({
   label,
   value,
   change,
}: {
   label: string;
   value: string;
   change: (value: string) => void;
}) {
   return (
      <div className="search row">
         <Search size={18} />
         <input
            className="grow"
            placeholder={label}
            aria-label={label}
            value={value}
            onChange={(e) => change(e.target.value)}
         />
         {value && (
            <button aria-label="Limpiar búsqueda" onClick={() => change('')}>
               <X size={17} />
            </button>
         )}
      </div>
   );
}

/** Style a native select without replacing its keyboard behavior.
 * @param props Selection controls.
 * @param props.label Accessible purpose.
 * @param props.value Active option key.
 * @param props.change Receives the new option key.
 * @param props.children Native options.
 * @param props.icon Optional leading symbol.
 * @returns Decorated select.
 */
export function Select({
   label,
   value,
   change,
   children,
   icon,
}: {
   label: string;
   value: string;
   change: (v: string) => void;
   children: ReactNode;
   icon?: ReactNode;
}) {
   return (
      <div className={'select ' + (icon ? 'leading' : '')}>
         {icon}
         <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
            {children}
         </select>
         <ChevronDown size={16} />
      </div>
   );
}
