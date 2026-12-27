import type { Build } from '../../shared/types.ts';
import { loadAtlas } from '../scene/atlas.ts';
import { loadModels } from '../scene/models.ts';

/** Pick top-facing textures for schematic symbols and bake their Java tints once.
 * @param build Project with a nonempty palette.
 * @returns One canvas tile per distinct texture and tint, indexed by state.
 */
export async function sprites(build: Build) {
   const models = await loadModels(build);
   const faces = models.map((m) => m.faces.find((f) => f.cull?.[1] === 1) ?? m.faces[0]);
   const { texture, tiles, scale } = await loadAtlas(
      build.version,
      faces.map((f) => ({ opaque: false, faces: f ? [f] : [] }))
   );
   const image = texture.image;
   const side = image.width * scale;
   const rendered = new Map<string, HTMLCanvasElement>();
   try {
      return faces.map((face) => {
         if (!face) return;
         const key = face.texture + ':' + face.tint;
         const known = rendered.get(key);
         if (known) return known;
         const loc = tiles.get(face.texture);
         const tile = document.createElement('canvas');
         tile.width = tile.height = Math.round(side);
         const context = tile.getContext('2d');
         if (!loc || !context) return;
         context.drawImage(
            image,
            Math.round(loc.x * image.width),
            Math.round(loc.y * image.height),
            side,
            side,
            0,
            0,
            side,
            side
         );
         if (face.tint !== undefined) {
            const pixels = context.getImageData(0, 0, tile.width, tile.height);
            for (let i = 0; i < pixels.data.length; i += 4) {
               for (let c = 0; c < 3; c++)
                  pixels.data[i + c] *= ((face.tint >> ((2 - c) * 8)) & 255) / 255;
            }
            context.putImageData(pixels, 0, 0);
         }
         rendered.set(key, tile);
         return tile;
      });
   } finally {
      texture.dispose();
   }
}
