export const texturePatterns = [
   'solid',
   'bricks',
   'planks',
   'checkerboard',
   'stripes_h',
   'stripes_v',
   'grid',
   'diagonal',
   'noise',
   'gradient_v',
   'gradient_h',
   'border',
   'diamond',
   'hexagonal',
   'cobblestone',
   'tiles',
] as const;

export type TexturePattern = (typeof texturePatterns)[number];
export type TextureSize = 8 | 16 | 32 | 64;
