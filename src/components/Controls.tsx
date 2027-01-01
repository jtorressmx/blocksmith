import { ArrowLeft, Check, ChevronDown, Search, X } from 'lucide-react';
import {
   type CSSProperties,
   type ReactNode,
   type Ref,
   useEffect,
   useId,
   useLayoutEffect,
   useRef,
   useState,
} from 'react';

import { type Edition, editionNames } from '@shared/versions.ts';
import { fold } from '@/app/workspace.ts';

/** Switch between the two Minecraft editions using the mouse or arrow keys.
 * @param props Edition selector properties.
 * @param props.edition Currently active Minecraft edition.
 * @param props.selectEdition Receives the chosen edition.
 * @param props.panelId ID of the panel labelled by the active tab.
 * @returns A keyboard-accessible pair of edition tabs.
 */
export function EditionTabs({
   edition,
   selectEdition,
   panelId,
}: {
   edition: Edition;
   selectEdition: (value: Edition) => void;
   panelId: string;
}) {
   return (
      <div
         className="device-tabs library-tabs"
         role="tablist"
         aria-label="Edición de Minecraft"
         onKeyDown={(event) => {
            if (!['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            const first = event.key === 'Home' || (event.key !== 'End' && edition !== 'java');
            selectEdition(first ? 'java' : 'bedrock');
            event.currentTarget.querySelectorAll('button')[first ? 0 : 1]?.focus();
         }}
      >
         {(['java', 'bedrock'] as const).map((choice) => (
            <button
               key={choice}
               type="button"
               role="tab"
               id={panelId + '-' + choice}
               aria-selected={edition === choice}
               aria-controls={panelId}
               tabIndex={edition === choice ? 0 : -1}
               onClick={() => selectEdition(choice)}
            >
               Minecraft {editionNames[choice]}
            </button>
         ))}
      </div>
   );
}

/** Show a short contextual hint on hover, keyboard focus or touch.
 * @param props Trigger and tooltip content.
 * @param props.label Accessible name for the icon button.
 * @param props.icon Compact icon identifying the hint.
 * @param props.children Non-interactive description of the control.
 * @returns A focusable trigger and a dismissible native popover.
 */
export function HelpTip({
   label,
   icon,
   children,
}: {
   label: string;
   icon: ReactNode;
   children: ReactNode;
}) {
   const id = useId();
   const tip = useRef<HTMLSpanElement>(null);
   return (
      <span
         className="help-tip"
         onPointerLeave={(event) => {
            if (!event.currentTarget.matches(':focus-within')) tip.current?.hidePopover();
         }}
      >
         <button
            type="button"
            className="icon"
            aria-label={label}
            aria-describedby={id}
            popoverTarget={id}
            popoverTargetAction="show"
            onFocus={() => tip.current?.showPopover()}
            onBlur={() => tip.current?.hidePopover()}
            onPointerEnter={(event) => {
               if (event.pointerType === 'mouse') tip.current?.showPopover();
            }}
         >
            {icon}
         </button>
         <span ref={tip} id={id} role="tooltip" popover="auto">
            {children}
         </span>
      </span>
   );
}

/** Open one viewer tool at a time and release its controls on dismissal.
 * @param props Sidebar content and trigger.
 * @param props.title Panel heading and default trigger label.
 * @param props.label Optional trigger label reflecting the current setting.
 * @param props.icon Icon displayed in the toolbar.
 * @param props.children Controls mounted while the panel is open.
 * @returns A toolbar button and its native popover.
 */
export function ViewPanel({
   title,
   label = title,
   icon,
   children,
}: {
   title: string;
   label?: string;
   icon: ReactNode;
   children: ReactNode;
}) {
   const id = useId();
   const [open, setOpen] = useState(false);
   return (
      <>
         <button title={label} aria-label={label} popoverTarget={id}>
            {icon}
         </button>
         <div
            className="view-panel float"
            id={id}
            popover="auto"
            role="group"
            aria-label={title}
            onBeforeToggle={(event) => setOpen(event.newState === 'open')}
         >
            <strong>{title}</strong>
            {open && children}
         </div>
      </>
   );
}

/** Render a native dialog with dismissible backdrop and focus management.
 * @param props Dialog content and actions.
 * @param props.title Heading read on opening.
 * @param props.close Dismiss callback taking no arguments.
 * @param props.side Use the side panel layout with the scene visible behind the dialog.
 * @param props.suspended Temporarily release focus and Escape while retaining the dialog contents.
 * @param props.variant Choose a close button, a back arrow, the pause menu or a pause submenu.
 * @param props.children Content below the heading.
 * @returns An accessible dialog, nonmodal when docked in the viewport.
 */
export function Dialog({
   title,
   close,
   side = false,
   suspended = false,
   variant = 'panel',
   children,
}: {
   title: string;
   close: () => void;
   side?: boolean;
   suspended?: boolean;
   variant?: 'panel' | 'back' | 'menu' | 'submenu';
   children: ReactNode;
}) {
   const ref = useRef<HTMLDialogElement>(null);
   const resumeOnRelease = useRef(false);
   const label = useId();
   useLayoutEffect(() => {
      if (suspended) return;
      const el = ref.current;
      if (side && el?.closest('.map-dock')) {
         el.setAttribute('closedby', 'closerequest');
         el.show();
      } else el?.showModal();
      return () => el?.close();
   }, [side, suspended]);

   /** Wait for the side panel to fade out before releasing modal focus. No inputs.
    * @returns Completion after dismissal, immediate for reduced motion and centered dialogs.
    */
   async function dismiss() {
      const el = ref.current;
      if (side && el) {
         if (el.dataset.leaving) return;
         el.dataset.leaving = 'true';
         const exit = el.getAnimations().map((animation) => {
            animation.currentTime = 0;
            animation.play();
            return animation.finished;
         });
         await Promise.allSettled(exit);
         if (!el.isConnected) return;
         el.close();
      }
      close();
   }

   return (
      <dialog
         data-side={side || undefined}
         aria-labelledby={label}
         className={variant === 'menu' || variant === 'submenu' ? 'dialog-menu' : undefined}
         data-submenu={variant === 'submenu' || undefined}
         ref={ref}
         onKeyDown={(event) => {
            if (variant !== 'menu' || event.key !== 'Escape' || event.defaultPrevented) return;
            event.preventDefault();
            if (!event.repeat) resumeOnRelease.current = true;
         }}
         onKeyUp={(event) => {
            if (event.key !== 'Escape' || !resumeOnRelease.current) return;
            resumeOnRelease.current = false;
            event.preventDefault();
            void dismiss();
         }}
         onCancel={(event) => {
            event.preventDefault();
            void dismiss();
         }}
         onClick={(e) => {
            if (e.target === e.currentTarget) void dismiss();
         }}
      >
         <div className="dialog-body stack">
            <div className="row">
               {variant === 'back' && (
                  <button
                     type="button"
                     aria-label="Regresar"
                     title="Regresar"
                     className="icon"
                     onClick={() => void dismiss()}
                  >
                     <ArrowLeft size={20} />
                  </button>
               )}
               <h2 id={label} className="grow">
                  {title}
               </h2>
               {variant === 'panel' && (
                  <button
                     type="button"
                     aria-label="Cerrar"
                     className="icon"
                     onClick={() => void dismiss()}
                  >
                     <X size={20} />
                  </button>
               )}
            </div>
            {variant === 'submenu' ? (
               <>
                  <div className="pause-content">{children}</div>
                  <button
                     type="button"
                     className="btn pause-return"
                     aria-keyshortcuts="Escape BrowserBack"
                     onClick={() => void dismiss()}
                  >
                     <ArrowLeft size={18} />
                     Volver al menú
                     <kbd aria-hidden="true">Esc</kbd>
                  </button>
               </>
            ) : (
               children
            )}
         </div>
      </dialog>
   );
}

/** Offer an accessible filter with a clear action.
 * @param props Query controls.
 * @param props.label Search field description.
 * @param props.value Current query.
 * @param props.change Receives each new query.
 * @param props.inputRef Optional DOM ref for callers that reveal the filter and move focus.
 * @returns Search input.
 */
export function SearchBox({
   label,
   value,
   change,
   inputRef,
}: {
   label: string;
   value: string;
   change: (value: string) => void;
   inputRef?: Ref<HTMLInputElement>;
}) {
   return (
      <div className="search row">
         <Search size={18} />
         <input
            ref={inputRef}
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

/** Filter a long option list in a dismissible picker.
 * @param props Selection controls.
 * @param props.label Persistent field label.
 * @param props.value Current option code.
 * @param props.options Available codes and their display labels.
 * @param props.change Receives the chosen option code.
 * @param props.icon Leading field icon.
 * @returns A searchable single-selection control with keyboard navigation.
 */
export function SearchSelect({
   label,
   value,
   options,
   change,
   icon,
}: {
   label: string;
   value: string;
   options: { code: string; label: string }[];
   change: (code: string) => void;
   icon: ReactNode;
}) {
   const id = useId();
   const popup = useRef<HTMLDivElement>(null);
   const trigger = useRef<HTMLButtonElement>(null);
   const input = useRef<HTMLInputElement>(null);
   const list = useRef<HTMLDivElement>(null);
   const [query, search] = useState('');
   const [cursor, move] = useState(value);
   const term = fold(query).replaceAll('-', '_');
   const matches = options.filter(
      (item) => !term || fold(item.label).includes(term) || item.code.includes(term)
   );
   const index = Math.max(
      0,
      matches.findIndex((item) => item.code === cursor)
   );
   const active = matches[index];
   const selected = options.find((item) => item.code === value);

   useEffect(() => {
      list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
   }, [index, query]);

   /** Focus the search and center the active option without moving the page. No inputs.
    * @returns Nothing.
    */
   function focusSelection() {
      input.current?.focus({ preventScroll: true });
      const menu = list.current;
      const option = menu?.children[index];
      if (!menu || !option) return;
      const bounds = option.getBoundingClientRect();
      menu.scrollTop +=
         bounds.top - menu.getBoundingClientRect().top + (bounds.height - menu.clientHeight) / 2;
   }

   /** Commit the indicated option and restore keyboard focus.
    * @param code Selected option code.
    * @returns Nothing.
    */
   function choose(code: string) {
      popup.current?.hidePopover();
      trigger.current?.focus();
      if (code !== value) change(code);
   }

   return (
      <div className="search-select">
         <label htmlFor={id}>{label}</label>
         <button
            type="button"
            className="row"
            id={id}
            ref={trigger}
            title={selected?.label}
            popoverTarget={id + '-picker'}
            aria-haspopup="dialog"
         >
            {icon}
            <bdi className="grow ellipsis">{selected?.label}</bdi>
            <ChevronDown size={16} />
         </button>
         <div
            ref={popup}
            popover="auto"
            role="dialog"
            aria-label={label}
            id={id + '-picker'}
            className="option-picker"
            onBeforeToggle={(event) => {
               if (event.newState === 'open') move(value);
            }}
            onToggle={(event) => {
               if (event.newState === 'open') {
                  focusSelection();
               } else {
                  search('');
               }
            }}
         >
            <div className="search row">
               <Search size={16} />
               <input
                  ref={input}
                  className="grow"
                  role="combobox"
                  aria-label={'Buscar en ' + label}
                  aria-controls={id + '-options'}
                  aria-expanded="true"
                  aria-autocomplete="list"
                  aria-activedescendant={active ? id + '-' + active.code : undefined}
                  autoComplete="off"
                  placeholder="Buscar..."
                  value={query}
                  onChange={(e) => {
                     search(e.target.value);
                     move('');
                  }}
                  onKeyDown={(event) => {
                     if (event.nativeEvent.isComposing) return;
                     if (event.key === 'Tab') {
                        popup.current?.hidePopover();
                        trigger.current?.focus();
                        return;
                     }
                     if (!active) return;
                     if (event.key === 'Enter') {
                        event.preventDefault();
                        choose(active.code);
                     } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                        event.preventDefault();
                        const next = index + (event.key === 'ArrowDown' ? 1 : -1);
                        move(matches[(next + matches.length) % matches.length].code);
                     }
                  }}
               />
            </div>
            <div ref={list} id={id + '-options'} role="listbox" aria-label={label}>
               {matches.map((item) => (
                  <div
                     className="row"
                     role="option"
                     id={id + '-' + item.code}
                     key={item.code}
                     aria-selected={item.code === value}
                     data-active={item === active}
                     onMouseDown={(event) => event.preventDefault()}
                     onClick={() => choose(item.code)}
                  >
                     <bdi className="grow">{item.label}</bdi>
                     {item.code === value && <Check size={16} />}
                  </div>
               ))}
            </div>
            {!active && (
               <p role="status" className="muted">
                  Sin resultados
               </p>
            )}
         </div>
      </div>
   );
}

/** Adjust a normalized setting with the same percentage for the track and the readout.
 * @param props Percentage control.
 * @param props.label Name of the slider.
 * @param props.caption Optional content displayed in place of the plain label.
 * @param props.value Current multiplier, where one represents 100 percent.
 * @param props.min Minimum selectable percentage.
 * @param props.max Maximum selectable percentage.
 * @param props.step Distance between selectable percentages.
 * @param props.change Receives the selected fraction.
 * @returns A labeled slider with a percentage readout.
 */
export function Percentage({
   label,
   caption,
   value,
   min = 0,
   max = 100,
   step = 1,
   change,
}: {
   label: string;
   caption?: ReactNode;
   value: number;
   min?: number;
   max?: number;
   step?: number;
   change: (value: number) => void;
}) {
   const percent = Math.round((value * 100) / step) * step;
   const track: CSSProperties & { '--level': string } = {
      '--level': ((percent - min) * 100) / (max - min) + '%',
   };
   return (
      <label className="percentage">
         {caption ?? label}
         <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={percent}
            style={track}
            aria-label={label}
            aria-valuetext={percent + ' %'}
            onChange={(event) => change(event.target.valueAsNumber / 100)}
         />
         <span className="muted">{percent} %</span>
      </label>
   );
}

/** Style a native select without replacing its keyboard behavior.
 * @param props Selection controls.
 * @param props.label Accessible purpose.
 * @param props.value Active option key.
 * @param props.change Receives the new option key.
 * @param props.children Native options.
 * @param props.icon Optional leading symbol.
 * @param props.id Identifier for an external label.
 * @param props.required Whether the form requires a nonempty value.
 * @returns Decorated select.
 */
export function Select({
   label,
   value,
   change,
   children,
   icon,
   id,
   required,
}: {
   label: string;
   value: string;
   change: (v: string) => void;
   children: ReactNode;
   icon?: ReactNode;
   id?: string;
   required?: boolean;
}) {
   return (
      <div className={'select ' + (icon ? 'leading' : '')}>
         {icon}
         <select
            id={id}
            required={required}
            aria-label={label}
            value={value}
            onChange={(e) => change(e.target.value)}
         >
            {children}
         </select>
         <ChevronDown size={16} />
      </div>
   );
}
