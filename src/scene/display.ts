export const displayStyles = ['unlit', 'lit'] as const;
export type DisplayStyle = (typeof displayStyles)[number];

export const displayModes = [...displayStyles, 'sky'] as const;
export type DisplayMode = (typeof displayModes)[number];

export const defaultBrightness = 0.5;

export const smoothing = ['off', 'fxaa', 'msaa'] as const;
export const shadowSizes = [0, 512, 1024, 2048] as const;

export type Graphics = Readonly<{
   scale: number;
   antialias: (typeof smoothing)[number];
   shadows: (typeof shadowSizes)[number];
   strength: number;
}>;

export const profiles = [
   {
      name: 'Rendimiento',
      settings: { scale: 0.75, antialias: 'off', shadows: 0, strength: 0.35 },
   },
   {
      name: 'Equilibrado',
      settings: { scale: 1, antialias: 'fxaa', shadows: 1024, strength: 0.35 },
   },
   {
      name: 'Calidad',
      settings: { scale: 1, antialias: 'msaa', shadows: 2048, strength: 0.35 },
   },
] as const satisfies readonly { name: string; settings: Graphics }[];

export const defaultGraphics = profiles[1].settings;

/** Restore a complete, bounded viewer profile from this device. No inputs.
 * @returns The stored controls or the balanced profile for missing or invalid data.
 */
export function savedGraphics(): Graphics {
   try {
      const stored: unknown = JSON.parse(localStorage.getItem('graphics') ?? 'null');
      if (
         stored &&
         typeof stored === 'object' &&
         'scale' in stored &&
         typeof stored.scale === 'number' &&
         stored.scale >= 0.5 &&
         stored.scale <= 1 &&
         'strength' in stored &&
         typeof stored.strength === 'number' &&
         stored.strength >= 0 &&
         stored.strength <= 1 &&
         'antialias' in stored &&
         'shadows' in stored
      ) {
         const { scale, strength } = stored;
         const antialias = smoothing.find((value) => value === stored.antialias);
         const shadows = shadowSizes.find((value) => value === stored.shadows);
         if (antialias && shadows !== undefined) return { scale, strength, antialias, shadows };
      }
   } catch {
      return defaultGraphics;
   }
   return defaultGraphics;
}
