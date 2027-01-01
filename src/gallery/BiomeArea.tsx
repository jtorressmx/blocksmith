import { useEffect, useMemo, useState } from 'react';

import type { BiomeInput } from '@shared/biome-schema.ts';
import { type Biome, biomeTypes, mapLimit, type XZ } from '@shared/biome.ts';
import { biomeArea, message } from '@/api/client.ts';
import { biomeNames, number } from '@/app/workspace.ts';
import { Select } from '@/components/Controls.tsx';

const profiles = ['Valle', 'Laguna', 'Meseta'] as const;
const spans = [64, 128, 192, 2 * mapLimit];
type Form = { biome: Biome; profile: (typeof profiles)[number]; span: number };
type Preview = Awaited<ReturnType<typeof biomeArea>>;

/** Scale a starting landscape to the selected footprint while preserving a level approach.
 * @param form Starting terrain options.
 * @param form.biome Native map climate.
 * @param form.profile Relief and outline.
 * @param form.span Maximum horizontal span in blocks.
 * @returns Editable terrain instructions shared by preview and creation.
 */
function designFor({ biome, profile, span }: Form): BiomeInput {
   const half = span / 2;
   const ice = ['ice_spikes', 'frozen_peaks', 'snowy_taiga', 'snowy_plains'].includes(biome);
   const rock = ice
      ? 'packed_ice'
      : biome === 'desert'
        ? 'sandstone'
        : biome === 'badlands'
          ? 'terracotta'
          : 'stone';
   /** Resolve a grid coordinate expressed as a percentage of the half-width.
    * @param n Relative distance from the map center.
    * @returns Signed integer in the selected grid.
    */
   function scale(n: number) {
      return Math.round((n * half) / 100);
   }
   /** Scale a path or outline from normalized coordinates.
    * @param points Ordered east and south offsets.
    * @returns Grid vertices in the chosen size.
    */
   function path(points: XZ[]): XZ[] {
      return points.map(([x, z]) => [scale(x), scale(z)]);
   }
   const spawn: XZ = [0, scale(62)];
   if (profile === 'Meseta')
      return {
         biome,
         spawn,
         outline: path([
            [-100, -58],
            [-66, -100],
            [68, -100],
            [100, -52],
            [100, 58],
            [55, 100],
            [-62, 100],
            [-100, 55],
         ]),
         height: 64 - scale(12),
         strokes: [
            {
               path: path([
                  [0, -26],
                  [0, 33],
               ]),
               radius: scale(45),
               height: 64,
               fade: scale(17),
            },
         ],
      };
   if (profile === 'Laguna')
      return {
         biome,
         spawn,
         outline: path([
            [-92, -45],
            [-36, -90],
            [31, -100],
            [100, -38],
            [94, 26],
            [55, 87],
            [-8, 100],
            [-78, 63],
            [-100, 14],
         ]),
         waterY: ice ? undefined : 63,
         strokes: [
            {
               path: path([
                  [-25, -10],
                  [8, -22],
                  [30, -10],
                  [38, 14],
               ]),
               radius: scale(27),
               fade: scale(14),
               height: ice ? 63 : 57,
               surface: ice ? 'blue_ice' : 'sand',
            },
            {
               path: path([
                  [-62, -46],
                  [-28, -67],
                  [32, -78],
               ]),
               radius: scale(5),
               height: 64 + scale(18),
               fade: scale(22),
               surface: rock,
            },
         ],
      };
   return {
      biome,
      spawn,
      outline: path([
         [-93, -50],
         [-41, -100],
         [36, -86],
         [92, -52],
         [77, 0],
         [100, 47],
         [34, 100],
         [-45, 85],
         [-100, 30],
         [-74, -4],
      ]),
      strokes: [
         {
            path: path([
               [-77, 23],
               [-51, -15],
               [-58, -58],
               [-17, -82],
            ]),
            height: 64 + scale(24),
            radius: scale(7),
            fade: scale(32),
            surface: rock,
         },
         {
            path: path([
               [31, -71],
               [70, -45],
               [52, 16],
               [81, 47],
            ]),
            height: 64 + scale(17),
            radius: scale(4),
            fade: scale(28),
            surface: rock,
         },
         {
            path: path([
               [-30, -12],
               [5, -32],
            ]),
            height: 64,
            radius: scale(18),
            fade: scale(15),
         },
      ],
   };
}

/** Keep the terrain preview and submit payload on the same version and settings.
 * @param version Active target, absent while another source is selected.
 * @returns Form state, exact design, latest matching preview and any validation error.
 */
export function useBiomeArea(version?: string) {
   const [form, change] = useState<Form>({ biome: 'ice_spikes', profile: 'Valle', span: 128 });
   const design = useMemo(() => designFor(form), [form]);
   const [result, show] = useState<{
      version: string;
      design: BiomeInput;
      preview?: Preview;
      error?: string;
   }>();
   useEffect(() => {
      if (!version) return;
      const controller = new AbortController();
      void biomeArea(version, design, controller.signal).then(
         (preview) => {
            if (!controller.signal.aborted) show({ version, design, preview });
         },
         (error: unknown) => {
            if (!controller.signal.aborted) show({ version, design, error: message(error) });
         }
      );
      return () => controller.abort();
   }, [version, design]);
   const current =
      result && result.version === version && result.design === design ? result : undefined;
   return { form, change, design, preview: current?.preview, error: current?.error };
}

/** Select a bounded biome with a starting terrain profile.
 * @param props Form state.
 * @param props.area Selection and change handler receiving a complete form.
 * @returns Labeled climate, shape and size fields.
 */
export function BiomeFields({ area }: { area: ReturnType<typeof useBiomeArea> }) {
   const { form, change } = area;
   return (
      <>
         <label>
            Bioma
            <Select
               label="Bioma"
               value={form.biome}
               change={(value) => {
                  const biome = biomeTypes.find((id) => id === value);
                  if (biome) change({ ...form, biome });
               }}
            >
               {biomeTypes.map((id) => (
                  <option key={id} value={id}>
                     {biomeNames[id]}
                  </option>
               ))}
            </Select>
         </label>
         <label>
            Relieve
            <Select
               label="Relieve"
               value={form.profile}
               change={(value) => {
                  const profile = profiles.find((id) => id === value);
                  if (profile) change({ ...form, profile });
               }}
            >
               {profiles.map((p) => (
                  <option key={p} value={p}>
                     {p}
                  </option>
               ))}
            </Select>
         </label>
         <label>
            Extensión máxima
            <Select
               label="Extensión máxima"
               value={String(form.span)}
               change={(value) => change({ ...form, span: Number(value) })}
            >
               {spans.map((n) => (
                  <option key={n} value={n}>
                     {n} bloques
                  </option>
               ))}
            </Select>
         </label>
      </>
   );
}

/** Show the protected perimeter and arrival before creating a world.
 * @param props Preview context.
 * @param props.area Current matching preview or server error.
 * @returns North-up terrain map, legend and starting position.
 */
export function BiomeArea({ area }: { area: ReturnType<typeof useBiomeArea> }) {
   const { preview, error } = area;
   return (
      <div className="area-side area-preview">
         <div className="area-heading row">
            <strong>Vista previa</strong>
            {preview && (
               <span className="muted">{number(preview.columns)} bloques de superficie</span>
            )}
         </div>
         <div className="area-map biome-relief">
            {preview ? (
               <img
                  src={'data:image/png;base64,' + preview.image}
                  alt={'Relieve de ' + biomeNames[area.form.biome] + ', con el norte arriba'}
               />
            ) : error ? (
               <p className="area-empty error" role="alert">
                  {error}
               </p>
            ) : (
               <p className="area-empty muted" role="status">
                  Preparando terreno…
               </p>
            )}
         </div>
         {preview && (
            <p className="muted">
               El borde dorado marca la barrera invisible. Aparecerás en el punto rojo, en{' '}
               {preview.spawn.join(', ')}.
            </p>
         )}
      </div>
   );
}
