import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { texturePatterns, type TexturePattern } from '../../shared/texture-patterns.ts';
import { textureOptions, textureSize, textureSpec } from '../core/texture-input.ts';
import {
   composeTexture,
   generateTexture,
   renderBlockPreview,
} from '../game/resources/texture-gen.ts';
import { failure, query, reply } from './protocol.ts';

const patternDescriptions: Record<TexturePattern, string> = {
   solid: 'Uniform fill with optional grain.',
   bricks: 'Masonry bond with offset mortar joints.',
   planks: 'Wooden boards with staggered joints.',
   checkerboard: 'Alternating 4×4 blocks of two colors.',
   stripes_h: 'Horizontal two-pixel stripes.',
   stripes_v: 'Vertical two-pixel stripes.',
   grid: 'One-pixel lines on a 4×4 grid.',
   diagonal: 'Two-pixel-wide diagonal stripes.',
   noise: 'Seeded variation between both colors.',
   gradient_v: 'Vertical transition from base to accent.',
   gradient_h: 'Horizontal transition from base to accent.',
   border: 'One-pixel outline around the tile.',
   diamond: 'Centered diamond on an accent background.',
   hexagonal: 'Offset pattern on an 8×8 cell.',
   cobblestone: 'Irregular stone layout with offset joints.',
   tiles: 'Square tiles with beveled edge highlights.',
};

const layerSpec = z.strictObject({
   texture: textureSpec.describe('Procedural source for this layer.'),
   blend: z.enum(['normal', 'multiply', 'screen', 'overlay']),
   opacity: z.number().min(0).max(1).describe('Layer visibility from zero to one.'),
});

const faceSpec = z.strictObject({
   top: textureSpec.describe('Texture for the upper face.'),
   side: textureSpec.describe('Texture for the right face.'),
   front: textureSpec.describe('Texture for the left face.'),
});

/** Return a native PNG and a brief description using the same response shape for all texture tools.
 * @param details Metadata accompanying the preview.
 * @param draw Synchronous renderer receiving no arguments.
 * @returns An MCP tool result with the image or a recoverable tool error.
 */
function picture(details: object, draw: () => Buffer): CallToolResult {
   try {
      return {
         content: [
            { type: 'text', text: JSON.stringify(details) },
            { type: 'image', mimeType: 'image/png', data: draw().toString('base64') },
         ],
      };
   } catch (error) {
      return failure(error);
   }
}

/** Register procedural texture discovery, generation, composition and preview tools.
 * @param server Local MCP host accepting tool registrations.
 * @returns Nothing.
 */
export function registerTextures(server: McpServer): void {
   server.registerTool(
      'list_texture_patterns',
      {
         description: 'List supported patterns for procedural texture tools.',
         annotations: query,
         inputSchema: {},
      },
      () =>
         reply(() =>
            texturePatterns.map((name) => ({ name, description: patternDescriptions[name] }))
         )
   );

   server.registerTool(
      'generate_texture',
      {
         description:
            'Generate an original square block texture as a PNG. Choose a pattern from list_texture_patterns, colors and optional transparency, grain and seed.',
         annotations: query,
         inputSchema: textureSpec.extend({ size: textureSize }),
      },
      ({ size = 16, ...spec }) =>
         picture(
            {
               ...spec,
               accentColor: spec.accentColor ?? spec.baseColor,
               alpha: spec.alpha ?? 255,
               noise: spec.noise ?? 0,
               size,
            },
            () => generateTexture(textureOptions(spec, size))
         )
   );

   server.registerTool(
      'compose_texture',
      {
         description:
            'Composite up to eight procedural texture layers into one PNG. Layers run bottom to top. Each layer has its own pattern, blend mode and opacity.',
         annotations: query,
         inputSchema: z.strictObject({
            layers: z.array(layerSpec).min(1).max(8),
            size: textureSize,
         }),
      },
      ({ layers, size = 16 }) =>
         picture({ layers: layers.length, size, summary: layers }, () =>
            composeTexture({
               size,
               layers: layers.map((layer) => ({
                  ...layer,
                  texture: textureOptions(layer.texture, size),
               })),
            })
         )
   );

   server.registerTool(
      'preview_block_texture',
      {
         description:
            'Render a 48×48 isometric block preview from independent procedural textures on the top, front and side faces.',
         annotations: query,
         inputSchema: faceSpec,
      },
      (faces) =>
         picture({ size: 48, faces }, () =>
            renderBlockPreview({
               top: textureOptions(faces.top),
               front: textureOptions(faces.front),
               side: textureOptions(faces.side),
            })
         )
   );
}
