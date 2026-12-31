import {
   Box,
   ChevronLeft,
   ChevronRight,
   Grid3x3,
   Layers2,
   Minus,
   Navigation2,
   Plus,
   Scan,
   X,
} from 'lucide-react';
import {
   useContext,
   useEffect,
   useEffectEvent,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
} from 'react';

import type { Build, Point } from '@shared/types.ts';
import { blockLabel, BlockNames } from '@/blocks/blockNames.ts';
import { message } from '@/api/client.ts';
import { Swatch } from '@/blocks/Swatch.tsx';
import { number } from '@/app/workspace.ts';
import { address, position } from './levels.ts';
import { paint } from './paint.ts';
import {
   type Camera,
   type Cell,
   fit,
   fitLayer,
   focus,
   type Grid,
   hit,
   magnify,
   project,
} from './projection.ts';
import type { sprites } from './sprites.ts';

type Drag = { id: number; x: number; y: number; start: Camera; moved: boolean };

/** Draw an indexed north-up plan, clipping work to the visible cells.
 * @param props Plan context.
 * @param props.build Snapshot with canonical states.
 * @param props.context Complete snapshot for rendering surrounding tiles only.
 * @param props.grid Precomputed project index.
 * @param props.height Selected Y coordinate.
 * @param props.highlight Optional block ID to isolate.
 * @param props.clearHighlight Removes the current material filter. Takes no inputs.
 * @param props.target Optional area to center without selecting a block.
 * @param props.pick Receives the clicked or keyboard-confirmed map coordinates.
 * @returns A navigable layer map with orientation, height and the selected block.
 */
export function Plan({
   build,
   context,
   grid,
   height,
   highlight,
   clearHighlight,
   target,
   pick,
}: {
   build: Build;
   context?: Build;
   grid: Grid;
   height: number;
   highlight: string;
   clearHighlight: () => void;
   target?: Point;
   pick?: (at: Point) => void;
}) {
   const canvas = useRef<HTMLCanvasElement>(null);
   const drag = useRef<Drag | null>(null);
   const pending = useRef<number | null>(null);
   const [lines, setLines] = useState(true);
   const [reference, showReference] = useState(false);
   const [images, load] = useState<Awaited<ReturnType<typeof sprites>>>();
   const [error, fail] = useState('');
   const [frame, resize] = useState({ width: 0, height: 0 });
   const [camera, pan] = useState(() => {
      const zoom = Math.max(grid.width, grid.depth) / 48;
      return target ? focus(grid, target[0], target[2], Math.max(1, zoom)) : fit(grid);
   });
   const [cursor, select] = useState<Cell | undefined>(() => {
      if (target) return;
      const [x, , z] = build.blocks.find((block) => block[1] === height) ?? build.blocks[0];
      return { x, z };
   });
   const view = useMemo(() => project(grid, frame, camera), [grid, frame, camera]);
   const cells = grid.levels.get(height)?.cells;
   const lower = grid.levels.get(height - 1)?.cells;
   const matches = useMemo(() => {
      const keys: number[] = [];
      if (highlight && cells) {
         for (const [key, at] of cells) if (grid.names[at] === highlight) keys.push(key);
         keys.sort((a, b) => a - b);
      }
      return keys;
   }, [cells, grid, highlight]);
   const selected = cursor ? matches.indexOf(address(cursor.x, cursor.z)) : -1;
   const [previousHighlight, remember] = useState(highlight);
   if (previousHighlight !== highlight) {
      remember(highlight);
      if (matches.length && selected < 0) {
         const point = position(matches[0]);
         select(point);
         if (view.zoom > 1) pan(focus(grid, point.x + 0.5, point.z + 0.5, view.zoom));
      }
   }
   const index = cursor && cells?.get(address(cursor.x, cursor.z));
   const worldX = cursor && cursor.x + grid.offset[0];
   const worldY = height + grid.offset[1];
   const worldZ = cursor && cursor.z + grid.offset[2];
   const titles = useContext(BlockNames);
   const name = blockLabel(titles, index === undefined ? 'minecraft:air' : grid.names[index]);
   const properties =
      index === undefined ? '' : build.palette[index].slice(grid.names[index].length);
   const block = !cursor ? '' : properties ? name + ' ' + properties : name;
   useEffect(() => {
      let active = true;
      import('./sprites.ts')
         .then((m) => m.sprites(context ?? build))
         .then((result) => {
            if (active) load(result);
         })
         .catch((e) => {
            if (active) fail(message(e));
         });
      return () => {
         active = false;
      };
   }, [build, context]);
   useLayoutEffect(() => {
      const node = canvas.current;
      if (!node) return;
      const observer = new ResizeObserver(() =>
         resize({ width: node.clientWidth, height: node.clientHeight })
      );
      observer.observe(node);
      return () => {
         observer.disconnect();
         if (pending.current !== null) cancelAnimationFrame(pending.current);
         pending.current = null;
      };
   }, []);
   /** Paint the latest input at most once per screen refresh. No inputs.
    * @returns Nothing.
    */
   const draw = useEffectEvent(() => {
      pending.current = null;
      const node = canvas.current;
      if (!node || !cells || !frame.width || !frame.height) return;
      const source = grid.context ?? grid;
      const visible = source.levels.get(height)?.cells;
      if (visible)
         paint(node, view, visible, source.names, images, highlight, cursor, {
            lines,
            active: grid.context && cells,
            below: reference && lower ? source.levels.get(height - 1)?.cells : undefined,
            zoneBelow: grid.context && lower,
         });
   });
   useLayoutEffect(() => {
      pending.current ??= requestAnimationFrame(draw);
   }, [cells, frame, view, grid, height, images, highlight, cursor, lines, reference]);
   useEffect(() => {
      const node = canvas.current;
      if (!node) return;
      /** Normalize wheel units and anchor the zoom at the block under the pointer.
       * @param event Wheel input over the plan.
       * @returns Nothing.
       */
      const wheel = (event: WheelEvent) => {
         if (event.ctrlKey || event.metaKey || !event.deltaY) return;
         event.preventDefault();
         if (drag.current) return;
         const box = node.getBoundingClientRect();
         const x = event.clientX - box.left,
            y = event.clientY - box.top;
         const pixels =
            event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? frame.height : 1);
         const factor = Math.exp(-Math.max(-200, Math.min(200, pixels)) / 500);
         pan((current) => magnify(grid, frame, current, factor, x, y));
      };
      node.addEventListener('wheel', wheel, { passive: false });
      return () => node.removeEventListener('wheel', wheel);
   }, [grid, frame]);

   /** Keep keyboard selection within the build and reveal new cells at the edge.
    * @param x Requested world column.
    * @param z Requested world row.
    * @returns Nothing.
    */
   function move(x: number, z: number) {
      const point = {
         x: Math.max(grid.left, Math.min(grid.left + grid.width - 1, x)),
         z: Math.max(grid.top, Math.min(grid.top + grid.depth - 1, z)),
      };
      select(point);
      const dx = point.x + 0.5 - camera.x;
      const dz = point.z + 0.5 - camera.z;
      const edgeX = Math.max(0, view.width / view.unit / 2 - 0.5);
      const edgeZ = Math.max(0, view.height / view.unit / 2 - 0.5);
      if (Math.abs(dx) > edgeX || Math.abs(dz) > edgeZ) {
         pan({
            x: point.x + 0.5 - Math.max(-edgeX, Math.min(edgeX, dx)),
            z: point.z + 0.5 - Math.max(-edgeZ, Math.min(edgeZ, dz)),
            zoom: view.zoom,
         });
      }
   }
   /** Reveal a matching block, keeping fitted plans still and magnifying tiny cells.
    * @param step Direction through the highlighted positions in reading order.
    * @returns Nothing. Traversal wraps at either end of the list.
    */
   function locate(step: -1 | 1) {
      if (!matches.length) return;
      const start = selected < 0 && step < 0 ? 0 : selected;
      const point = position(matches[(start + step + matches.length) % matches.length]);
      select(point);
      const zoom = view.unit < 20 ? (view.zoom * 20) / view.unit : view.zoom;
      if (zoom > 1) pan(focus(grid, point.x + 0.5, point.z + 0.5, zoom));
   }
   /** Frame this layer and restore a visible selection if the previous cell is empty. No inputs.
    * @returns Nothing. Coordinate picking remains under manual control.
    */
   function frameLayer() {
      pan(fitLayer(grid, view, height));
      if (pick || index !== undefined) return;
      const first = matches[0] ?? cells?.keys().next().value;
      if (first !== undefined) select(position(first));
   }
   /** Scale the plan in small steps around the current view center.
    * @param factor Multiplicative change to zoom.
    * @returns Nothing.
    */
   function zoom(factor: number) {
      pan((current) => magnify(grid, frame, current, factor));
   }
   return (
      <div className="plan">
         <div className="map-tools row">
            <span className="map-north row" title="Norte hacia arriba">
               <Navigation2 size={17} />
               Norte
            </span>
            <div className="map-layers row" role="group" aria-label="Vista del plano">
               <button
                  className="icon"
                  title="Cuadrícula"
                  aria-label="Cuadrícula"
                  aria-pressed={lines}
                  onClick={() => setLines(!lines)}
               >
                  <Grid3x3 size={17} />
               </button>
               <button
                  aria-label="Mostrar capa inferior"
                  title={
                     lower
                        ? 'Mostrar los bloques en Y ' + (worldY - 1)
                        : 'No hay bloques en Y ' + (worldY - 1)
                  }
                  aria-pressed={!!lower && reference}
                  disabled={!lower}
                  onClick={() => showReference(!reference)}
               >
                  <Layers2 size={17} />
                  <span>Capa inferior</span>
               </button>
            </div>
            <div className="map-zoom row" role="group" aria-label="Escala del plano">
               <button
                  className="icon"
                  title="Alejar plano"
                  aria-label="Alejar plano"
                  disabled={view.zoom <= 0.5}
                  onClick={() => zoom(0.8)}
               >
                  <Minus size={17} />
               </button>
               <button
                  title="Ajustar al plano completo (0)"
                  aria-label="Ajustar al plano completo"
                  aria-keyshortcuts="0"
                  onClick={() => pan(fit(grid))}
               >
                  {number(Math.round(view.zoom * 100))}%
               </button>
               <button
                  className="icon"
                  title="Acercar plano"
                  aria-label="Acercar plano"
                  disabled={view.zoom >= view.maxZoom}
                  onClick={() => zoom(1.25)}
               >
                  <Plus size={17} />
               </button>
               <button
                  className="icon"
                  title="Enfocar capa actual"
                  aria-label="Enfocar capa actual"
                  onClick={frameLayer}
               >
                  <Scan size={17} />
               </button>
            </div>
         </div>
         <div className="map-frame">
            <canvas
               ref={canvas}
               tabIndex={0}
               aria-label={`Plano de la capa Y ${worldY}. X crece hacia la derecha y Z hacia abajo. Selecciona con clic o flechas, arrastra para desplazar y usa la rueda para cambiar la escala.`}
               aria-description={cursor && `X ${worldX}, Y ${worldY}, Z ${worldZ}. ${block}`}
               onPointerDown={(e) => {
                  if (!e.isPrimary || e.button !== 0 || drag.current) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = {
                     id: e.pointerId,
                     x: e.clientX,
                     y: e.clientY,
                     start: camera,
                     moved: false,
                  };
               }}
               onPointerMove={(e) => {
                  const action = drag.current;
                  if (!action || action.id !== e.pointerId) return;
                  const dx = e.clientX - action.x,
                     dy = e.clientY - action.y;
                  if (!action.moved && Math.hypot(dx, dy) < 4) return;
                  action.moved = true;
                  pan(
                     focus(
                        grid,
                        action.start.x - dx / view.unit,
                        action.start.z - dy / view.unit,
                        view.zoom
                     )
                  );
               }}
               onLostPointerCapture={(e) => {
                  if (drag.current?.id === e.pointerId) drag.current = null;
               }}
               onPointerUp={(e) => {
                  const action = drag.current;
                  if (!action || action.id !== e.pointerId) return;
                  drag.current = null;
                  if (action.moved) return;
                  const box = e.currentTarget.getBoundingClientRect();
                  const point = hit(view, e.clientX - box.left, e.clientY - box.top);
                  if (
                     point &&
                     (!grid.context ||
                        (point.x >= grid.left &&
                           point.x < grid.left + grid.width &&
                           point.z >= grid.top &&
                           point.z < grid.top + grid.depth))
                  ) {
                     select(point);
                     pick?.([point.x, height, point.z]);
                  }
               }}
               onKeyDown={(e) => {
                  if (e.ctrlKey || e.altKey || e.metaKey) return;
                  if (e.key === 'Enter' && pick && cursor) {
                     e.preventDefault();
                     pick([cursor.x, height, cursor.z]);
                     return;
                  }
                  if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0') {
                     e.preventDefault();
                     if (e.key === '0') pan(fit(grid));
                     else zoom(e.key === '-' ? 0.8 : 1.25);
                     return;
                  }
                  if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
                  e.preventDefault();
                  move(
                     (cursor?.x ?? Math.floor(camera.x)) +
                        Number(e.key === 'ArrowRight') -
                        Number(e.key === 'ArrowLeft'),
                     (cursor?.z ?? Math.floor(camera.z)) +
                        Number(e.key === 'ArrowDown') -
                        Number(e.key === 'ArrowUp')
                  );
               }}
            />
         </div>
         <div className="plan-footer row">
            <div className="map-block grow" aria-live="polite">
               {index !== undefined ? (
                  <Swatch build={build} state={build.palette[index]} />
               ) : (
                  <Box size={26} className="muted" aria-hidden="true" />
               )}
               <bdi className={'ellipsis ' + (error ? 'error' : '')} title={error || block}>
                  {error || (cursor ? name : 'Selecciona un bloque')}
               </bdi>
               <div className="row muted">
                  <span>X {worldX ?? '—'}</span>
                  <span>Y {worldY}</span>
                  <span>Z {worldZ ?? '—'}</span>
               </div>
            </div>
            {highlight && (
               <div
                  className="map-matches row"
                  role="group"
                  aria-label={'Localizar ' + blockLabel(titles, highlight)}
               >
                  <button
                     className="icon"
                     title="Bloque anterior"
                     aria-label="Bloque anterior"
                     onClick={() => locate(-1)}
                  >
                     <ChevronLeft size={18} />
                  </button>
                  <span aria-live="polite">
                     {selected < 0 ? '—' : number(selected + 1)} / {number(matches.length)}
                  </span>
                  <button
                     className="icon"
                     title="Bloque siguiente"
                     aria-label="Bloque siguiente"
                     onClick={() => locate(1)}
                  >
                     <ChevronRight size={18} />
                  </button>
                  <button
                     className="icon"
                     title="Quitar resaltado (Esc)"
                     aria-label="Quitar resaltado"
                     onClick={clearHighlight}
                  >
                     <X size={17} />
                  </button>
               </div>
            )}
         </div>
      </div>
   );
}
