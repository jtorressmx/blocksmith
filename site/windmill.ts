import { windmill } from '../server/design/windmill.ts';
import { SEA_LEVEL } from '../shared/layers.ts';
import type { Brush, VoxelDesign } from '../shared/voxels.ts';

const pigments: Record<string, string> = {
   andesite: '#798592',
   grass_block: '#91cf42',
   dandelion: '#ffdc50',
   dirt: '#a8603a',
   fern: '#589a32',
   azure_bluet: '#fffcde',
   poppy: '#ff5740',
   short_grass: '#73ae35',
   coarse_dirt: '#c18b5c',
   dirt_path: '#efbc63',
   cobblestone: '#9ca6ac',
   oak_door: '#ad6127',
   oak_trapdoor: '#d7944c',
   dark_oak_log: '#633928',
   smooth_sandstone: '#ffe4a7',
   bricks: '#d4502b',
   bell: '#ffce30',
   barrel: '#a46745',
   smoker: '#444450',
   spruce_planks: '#97502b',
   white_wool: '#fff9e6',
};

/** Convert Blocksmith's windmill template to colored voxels at build time. No inputs.
 * @returns A compact grid and the meadow level from which the demonstration starts.
 */
export function windmillDemo() {
   const { blocks, palette: states } = windmill();
   const palette: Record<string, string> = {};
   const symbols = states.map((state, index) => {
      const material = state.split('[')[0];
      const symbol = String.fromCharCode(65 + index);
      if (!pigments[material]) throw new Error('Missing windmill color: ' + material);
      palette[symbol] = pigments[material];
      return symbol;
   });
   const xs = blocks.map(([x]) => x);
   const ys = blocks.map(([, y]) => y);
   const zs = blocks.map(([, , z]) => z);
   const x0 = Math.min(...xs),
      y0 = Math.min(...ys),
      z0 = Math.min(...zs);
   const paint: Brush[] = blocks.map(([x, y, z, index]) => ({
      at: [x - x0, y - y0, z - z0],
      color: symbols[index],
   }));
   const design: VoxelDesign = {
      palette,
      size: [Math.max(...xs) - x0 + 1, Math.max(...ys) - y0 + 1, Math.max(...zs) - z0 + 1],
      steps: [{ label: 'Molino de viento', paint }],
   };
   return { design, ground: SEA_LEVEL - y0 };
}
