export const displayStyles = ['unlit', 'lit'] as const;
export type DisplayStyle = (typeof displayStyles)[number];

export const displayModes = [...displayStyles, 'sky'] as const;
export type DisplayMode = (typeof displayModes)[number];

export const defaultBrightness = 0.5;
