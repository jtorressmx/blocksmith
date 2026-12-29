export const displayModes = ['unlit', 'blocks', 'lit'] as const;
export type DisplayMode = (typeof displayModes)[number];

export const defaultBrightness = 0.5;
