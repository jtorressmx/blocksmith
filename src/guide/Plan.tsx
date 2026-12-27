import { Minus, Plus, Scan } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { Build } from '../../shared/types.ts';
import { message } from '../client.ts';
import { address, type sections } from './levels.ts';
import type { sprites } from './sprites.ts';

type Grid = ReturnType<typeof sections>;
type Cursor = { x: number; z: number };

/** Fit a pannable rectangular window around an active coordinate.
 * @param axis First domain coordinate.
 * @param length Span of the project along one axis.
 * @param span Maximum cells per view.
 * @param focus Current selection on this axis.
 * @returns First visible coordinate, clamped to the domain.
 */
function start(axis: number, length: number, span: number, focus: number) {
   return Math.max(axis, Math.min(axis + length - span, focus - Math.floor(span / 2)));
}

/** Draw an indexed north-up plan, clipping work to the visible cells.
 * @param props Plan context.
 * @param props.build Snapshot with canonical states.
 * @param props.grid Precomputed project index.
 * @param props.height Selected Y coordinate.
 * @param props.highlight Optional block ID to isolate.
 * @returns Keyboard and pointer navigable layer map.
 */
export function Plan({
   build,
   grid,
   height,
   highlight,
}: {
   build: Build;
   grid: Grid;
   height: number;
   highlight: string;
}) {
   const canvas = useRef<HTMLCanvasElement>(null);
   const [images, load] = useState<Awaited<ReturnType<typeof sprites>>>();
   const [error, fail] = useState('');
   const [span, scale] = useState(36);
   const [cursor, select] = useState<Cursor>(() => {
      const [x, , z] = build.blocks.find((block) => block[1] === height) ?? build.blocks[0];
      return { x, z };
   });
   const [center, pan] = useState<Cursor>(cursor);
   const cols = Math.min(grid.width, span),
      rows = Math.min(grid.depth, span);
   const x0 = start(grid.left, grid.width, cols, center.x);
   const z0 = start(grid.top, grid.depth, rows, center.z);
   const cells = grid.levels.get(height)?.cells;
   const index = cells?.get(address(cursor.x, cursor.z));
   useEffect(() => {
      let active = true;
      import('./sprites.ts')
         .then((m) => m.sprites(build))
         .then((result) => {
            if (active) load(result);
         })
         .catch((e) => {
            if (active) fail(message(e));
         });
      return () => {
         active = false;
      };
   }, [build]);
   useEffect(() => {
      const ctx = canvas.current?.getContext('2d');
      if (!ctx || !cells) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, cols * 32, rows * 32);
      for (let z = 0; z < rows; z++)
         for (let x = 0; x < cols; x++) {
            const at = cells.get(address(x0 + x, z0 + z));
            ctx.fillStyle = (x + z) % 2 ? '#23282d' : '#282e33';
            ctx.fillRect(x * 32, z * 32, 31, 31);
            if (at === undefined) continue;
            ctx.globalAlpha = highlight && grid.names[at] !== highlight ? 0.17 : 1;
            const tile = images?.[at];
            if (tile) ctx.drawImage(tile, x * 32, z * 32, 31, 31);
            else {
               ctx.fillStyle = '#839690';
               ctx.fillRect(x * 32 + 6, z * 32 + 6, 19, 19);
            }
            ctx.globalAlpha = 1;
         }
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.strokeRect((cursor.x - x0) * 32 + 1.5, (cursor.z - z0) * 32 + 1.5, 29, 29);
   }, [cells, cols, rows, x0, z0, cursor, grid, images, highlight]);
   /** Reveal a valid coordinate while retaining the view until its edge.
    * @param x Requested world column.
    * @param z Requested world row.
    * @returns Nothing.
    */
   function move(x: number, z: number) {
      const point = {
         x: Math.max(grid.left, Math.min(grid.left + grid.width - 1, Math.round(x))),
         z: Math.max(grid.top, Math.min(grid.top + grid.depth - 1, Math.round(z))),
      };
      select(point);
      if (point.x < x0 || point.x >= x0 + cols || point.z < z0 || point.z >= z0 + rows) pan(point);
   }
   /** Change the visible extent around the selected cell.
    * @param size New maximum number of rows or columns.
    * @returns Nothing.
    */
   function zoom(size: number) {
      scale(size);
      pan(cursor);
   }
   return (
      <div className="plan">
         <div className="map-tools row">
            <span className="muted grow">Arriba es norte · X hacia la derecha · Z hacia abajo</span>
            <button
               className="icon"
               title="Alejar plano"
               aria-label="Alejar plano"
               disabled={span >= 72}
               onClick={() => zoom(span * 2)}
            >
               <Minus size={17} />
            </button>
            <button
               className="icon"
               title="Restablecer escala"
               aria-label="Restablecer escala"
               onClick={() => zoom(36)}
            >
               <Scan size={17} />
            </button>
            <button
               className="icon"
               title="Acercar plano"
               aria-label="Acercar plano"
               disabled={span <= 9}
               onClick={() => zoom(span / 2)}
            >
               <Plus size={17} />
            </button>
         </div>
         <div className="map-frame">
            <canvas
               ref={canvas}
               style={{ width: 'min(100cqw,' + (100 * cols) / rows + 'cqh)' }}
               width={cols * 32}
               height={rows * 32}
               tabIndex={0}
               aria-label="Plano de la capa. Selecciona un bloque con el puntero o las flechas."
               onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  move(
                     x0 + Math.floor((cols * (e.clientX - box.left)) / box.width),
                     z0 + Math.floor((rows * (e.clientY - box.top)) / box.height)
                  );
               }}
               onKeyDown={(e) => {
                  if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
                  e.preventDefault();
                  move(
                     cursor.x + Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
                     cursor.z + Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
                  );
               }}
            />
         </div>
         <div className="map-readout row">
            <form
               className="row"
               key={cursor.x + ':' + cursor.z}
               onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  move(Number(form.get('x')), Number(form.get('z')));
               }}
            >
               <label>
                  X
                  <input
                     name="x"
                     type="number"
                     required
                     defaultValue={cursor.x}
                     min={grid.left}
                     max={grid.left + grid.width - 1}
                  />
               </label>
               <label>
                  Z
                  <input
                     name="z"
                     type="number"
                     required
                     defaultValue={cursor.z}
                     min={grid.top}
                     max={grid.top + grid.depth - 1}
                  />
               </label>
               <button className="btn">Ir</button>
            </form>
            <code className="grow" aria-live="polite">
               {error || (index === undefined ? 'Aire' : build.palette[index])}
            </code>
         </div>
      </div>
   );
}
