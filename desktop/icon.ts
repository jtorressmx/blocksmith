import { readFile } from 'node:fs/promises';

import { Resvg } from '@resvg/resvg-js';

/** Rasterize the existing voxel logo into a Windows icon with multiple PNG resolutions.
 * @param source Absolute path to the original SVG.
 * @returns An ICO file including its image directory.
 */
export async function icon(source: string) {
   const svg = (await readFile(source, 'utf8')).replace(
      'viewBox="0 0 40 44"',
      'viewBox="-2 0 44 44"'
   );
   const sizes = [16, 24, 32, 48, 64, 128, 256];
   const header = Buffer.alloc(6 + 16 * sizes.length);
   header.writeUInt16LE(1, 2);
   header.writeUInt16LE(sizes.length, 4);
   const images: Buffer[] = [header];
   let offset = header.length;
   for (const [i, size] of sizes.entries()) {
      const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
      const row = 6 + i * 16;
      header[row] = header[row + 1] = size % 256;
      header.writeUInt16LE(1, row + 4);
      header.writeUInt16LE(32, row + 6);
      header.writeUInt32LE(png.length, row + 8);
      header.writeUInt32LE(offset, row + 12);
      images.push(png);
      offset += png.length;
   }
   return Buffer.concat(images);
}
