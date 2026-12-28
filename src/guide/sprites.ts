import type { Build } from '../../shared/types.ts';
import { loadAtlas } from '../scene/atlas.ts';
import { loadModels } from '../scene/models.ts';

/** Pick top-facing symbols, projecting bed halves in their placed directions and baking tints.
 * @param build Project with a nonempty palette.
 * @returns One canvas tile per texture and tint or oriented entity state, indexed by palette ID.
 */
export async function sprites(build: Build) {
   const models = await loadModels(build);
   const faces = models.map(
      (m) =>
         m.faces.find(
            (f) =>
               f.cull?.[1] === 1 ||
               (f.texture.startsWith('entity/bed/') &&
                  f.vertices.every((p) => p[1] === f.vertices[0][1]))
         ) ?? m.faces[0]
   );
   const {
      texture,
      tiles,
      pixels: side,
   } = await loadAtlas(
      build.version,
      faces.map((f) => ({ opaque: false, faces: f ? [f] : [] }))
   );
   const image = texture.image;
   const rendered = new Map<string, HTMLCanvasElement>();
   try {
      return faces.map((face, index) => {
         if (!face) return;
         const bed = face.texture.startsWith('entity/bed/');
         const key = bed ? build.palette[index] : face.texture + ':' + face.tint;
         const known = rendered.get(key);
         if (known) return known;
         const loc = tiles.get(face.texture);
         const tile = document.createElement('canvas');
         tile.width = tile.height = side;
         const context = tile.getContext('2d');
         if (!loc || !context) return;
         let x = loc.x;
         let y = loc.y;
         if (bed) {
            const [a, b, , d] = face.vertices;
            context.setTransform(
               d[0] - a[0],
               d[2] - a[2],
               b[0] - a[0],
               b[2] - a[2],
               a[0] * side,
               a[2] * side
            );
            x += face.uv[0][0] * loc.size;
            y += face.uv[0][1] * loc.size;
         }
         context.drawImage(
            image,
            Math.round(x * image.width),
            Math.round(y * image.height),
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
