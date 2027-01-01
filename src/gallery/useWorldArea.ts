import { useEffect, useState } from 'react';

import { type ChunkPosition, type WorldPreview, type WorldSelection } from '@shared/overworld.ts';
import { message, worldArea } from '@/api/client.ts';

type Mode = 'all' | 'saved' | 'none';
type Filter = { save: string; mode: Mode; changed: Set<string> };
type Frame = { save: string; key: string; map?: WorldPreview; error?: string };
export type Tile = { x: number; z: number; saved: boolean; prepared: boolean; included: boolean };

/** Read the surrounding window on chunk changes, manual refresh or return from the game.
 * @param target Valid selected position, or undefined while editing the form.
 * @returns The latest frame for the same source and any error for this exact view.
 */
function useWindow(target?: WorldSelection) {
   const [frame, setFrame] = useState<Frame>();
   const [refresh, setRefresh] = useState(0);
   /** Recheck the active save without resetting manual selection. No inputs.
    * @returns Nothing.
    */
   function reload() {
      setRefresh((value) => value + 1);
   }
   const { save, version, radius } = target ?? {};
   const x = Math.floor((target?.x ?? 0) / 16) * 16,
      z = Math.floor((target?.z ?? 0) / 16) * 16;
   const key = JSON.stringify([save, version, x, z, radius, refresh]);
   useEffect(() => {
      if (!save || !version || !radius) return;
      const controller = new AbortController();
      const { signal } = controller;
      window.addEventListener('focus', reload, { signal });
      const timer = setTimeout(() => {
         const input = { version, save, x, z, radius };
         void worldArea({ ...input, margin: 2 }, signal)
            .catch((error: unknown) => {
               if (signal.aborted) throw error;
               return worldArea(input, signal);
            })
            .then(
               (map) => {
                  if (!signal.aborted) setFrame({ key, save, map });
               },
               (error: unknown) => {
                  if (!signal.aborted) setFrame({ key, save, error: message(error) });
               }
            );
      }, 90);
      return () => {
         clearTimeout(timer);
         controller.abort();
      };
   }, [key, save, version, x, z, radius]);
   /** Warm the in-memory generator cache and show the returned terrain.
    * @param chunks Currently selected chunk pairs.
    * @param signal Cancels generation if the dialog closes.
    * @returns Completion after the map has been updated.
    */
   async function prepare(chunks: ChunkPosition[], signal: AbortSignal) {
      if (!target) return;
      const map = await worldArea(
         { ...target, margin: frame?.map?.width === target.radius * 32 ? 0 : 2 },
         signal,
         chunks
      );
      if (!signal.aborted)
         setFrame((current) => (current?.key === key ? { save: target.save, key, map } : current));
   }
   return {
      prepare,
      reload,
      map: frame?.save === save ? frame?.map : undefined,
      error: frame?.key === key ? frame.error : undefined,
      pending: !!target && frame?.key !== key,
   };
}

/** Track the exact selected chunks independently from the larger preview window.
 * @param target Active world and location.
 * @returns Viewport, filter controls and project-ready absolute chunk coordinates.
 */
export function useWorldArea(target?: WorldSelection) {
   const window = useWindow(target);
   const { map } = window;
   const [choice, setChoice] = useState<Filter>();
   const save = target?.save ?? '';
   const filter = choice?.save === save ? choice : undefined;
   const mode = filter?.mode ?? (map && !map.canGenerate ? 'saved' : 'all');
   const side = (target?.radius ?? 0) * 2;
   const west = Math.floor((target?.x ?? 0) / 16) - side / 2;
   const north = Math.floor((target?.z ?? 0) / 16) - side / 2;
   const tiles: Tile[] = [];
   const chunks: ChunkPosition[] = [];
   const missing = new Set(map?.missing.map(([x, z]) => x + ',' + z));
   const warmed = new Set(map?.prepared.map(([x, z]) => x + ',' + z));
   const ready =
      !!map &&
      !!target &&
      map.x <= west * 16 &&
      map.z <= north * 16 &&
      map.x + map.width >= (west + side) * 16 &&
      map.z + map.width >= (north + side) * 16;
   let generate = 0,
      prepared = 0;
   if (ready) {
      for (let z = north; z < north + side; z++) {
         for (let x = west; x < west + side; x++) {
            const key = x + ',' + z,
               cached = warmed.has(key),
               saved = !missing.has(key) && !cached;
            const included =
               (mode === 'all' || (mode === 'saved' && saved)) !== !!filter?.changed.has(key);
            tiles.push({ x, z, saved, prepared: cached, included });
            if (included) {
               chunks.push([x, z]);
               if (cached) prepared++;
               else if (!saved) generate++;
            }
         }
      }
   }
   /** Replace the manual selection with a preset.
    * @param mode New selection rule for all visible chunks.
    * @returns Nothing.
    */
   function preset(mode: Mode) {
      setChoice({ save, mode, changed: new Set() });
   }
   /** Toggle a chunk by its absolute position, preserving choices while panning.
    * @param tile Visible cell under the pointer or keyboard focus.
    * @returns Nothing.
    */
   function toggle(tile: Tile) {
      const key = tile.x + ',' + tile.z;
      const changed = new Set(filter?.changed);
      if (!changed.delete(key)) changed.add(key);
      setChoice({ save, mode, changed });
   }
   return {
      ...window,
      side,
      west,
      north,
      tiles,
      chunks,
      generate,
      prepared,
      ready,
      mode: filter?.changed.size ? undefined : mode,
      preset,
      toggle,
   };
}
