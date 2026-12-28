import type { Point } from '../../shared/types.ts';
import { bed } from './bed.ts';
import { chest } from './chest.ts';
import { sides, type Element, type Shape } from './shapes.ts';
import type { State } from './state.ts';

/**
 * Build a box using only a sprite reference from the installed game.
 * @param from Lower bounds in model units.
 * @param to Upper bounds in model units.
 * @param texture Block texture reference, defaulting to the model particle sprite.
 * @returns An unrotated textured cuboid.
 */
function box(from: Point, to: Point, texture = '#particle'): Element {
   const element: Element = { from, to, faces: {} };
   const oversized = from.some((value) => value < 0) || to.some((value) => value > 16);
   for (const side of sides)
      element.faces[side] = oversized ? { texture, uv: [0, 0, 16, 16] } : { texture };
   return element;
}

/**
 * Rotate a group around the block center using facing or sixteen-way standing rotation.
 * @param state Effective placement properties.
 * @param elements Cuboids modeled facing north.
 * @returns The same cuboids oriented for this placement.
 */
function orient(state: State, elements: Element[]): Element[] {
   const { facing, rotation } = state.fields;
   const angle = facing
      ? -90 * ['north', 'east', 'south', 'west'].indexOf(facing)
      : 180 - Number(rotation ?? 0) * 22.5;
   if (angle)
      for (const element of elements) element.rotation = { angle, axis: 'y', origin: [8, 8, 8] };
   return elements;
}

/**
 * Build a static sign or banner without text or custom banner pattern data.
 * @param state Wood or dye id plus hanging, standing and wall placement properties.
 * @returns Supports and display surfaces oriented to the given state.
 */
function display(state: State): Element[] {
   const wall = state.id.includes('_wall_');
   const elements: Element[] = [];
   if (state.id.endsWith('_banner')) {
      const fabric = 'block/' + state.id.replace(/_(wall_)?banner$/, '_wool');
      const z = wall ? 14 : 7;
      const top = wall ? 15 : 30;
      if (!wall) elements.push(box([7, 0, 7], [9, top, 9]));
      elements.push(box([1, top - 24, z - 1], [15, top, z], fabric));
      elements.push(box([1, top - 1, z], [15, top, z + 2]));
   } else if (state.id.endsWith('_hanging_sign')) {
      elements.push(box([1, 1, 7], [15, 10, 9]));
      for (const x of [3, 12])
         elements.push(box([x, 10, 7.5], [x + 1, 16, 8.5], 'block/iron_block'));
      if (wall) elements.push(box([0, 14, 7], [16, 16, 9]));
   } else if (wall) elements.push(box([-2, 4, 14], [18, 14, 16]));
   else elements.push(box([7, 0, 7], [9, 9, 9]), box([-2, 9, 7], [18, 19, 9]));
   return orient(state, elements);
}

/**
 * Build the selected half of a bed or the closed silhouette of a storage block.
 * @param state Block material, facing and multi-block placement.
 * @returns Oriented bed or chest geometry, with block sprites for unsupported entity layouts.
 */
function furniture(state: State): Element[] {
   if (state.id.endsWith('_bed')) {
      const frame = bed(state);
      if (frame) return orient(state, frame);
      const fabric = 'block/' + state.id.replace(/_bed$/, '_wool');
      const head = state.fields.part === 'head';
      const z = head ? 0 : 13;
      const pieces = [
         box([0, 3, 0], [16, 5, 16]),
         box([0, 5, 0], [16, 9, 16], fabric),
         box([0, 0, z], [3, 3, z + 3]),
         box([13, 0, z], [16, 3, z + 3]),
      ];
      if (head) pieces.push(box([2, 9, 1], [14, 10, 6], 'block/white_wool'));
      return orient(state, pieces);
   }
   if (state.id.endsWith('shulker_box')) return [box([0, 0, 0], [16, 16, 16])];
   const pieces = chest(state);
   if (pieces) return orient(state, pieces);
   const left = state.fields.type === 'right' ? 0 : 1;
   const right = state.fields.type === 'left' ? 16 : 15;
   const lock = right === 16 ? 14 : left === 0 ? 0 : 7;
   return orient(state, [
      box([left, 0, 1], [right, 9, 15]),
      box([left, 9, 1], [right, 10, 15], 'block/black_concrete'),
      box([left, 10, 1], [right, 14, 15]),
      box([lock, 7, 0], [lock + 2, 11, 1], 'block/iron_block'),
   ]);
}

/**
 * Resolve static liquid surfaces for Java states normally drawn by a dedicated renderer.
 * @param state Effective level, with sources and falling streams taking the high surface.
 * @returns One bounded column with a tintable sprite and adjacent-face culling.
 */
function fluid(state: State): Element {
   const level = Number(state.fields.level ?? 0);
   const height = level >= 8 ? 16 : ((8 - level) * 16) / 9;
   const column = box([0, 0, 0], [16, height, 16]);
   for (const side of sides)
      column.faces[side] = { texture: '#particle', cullface: side, tintindex: 0 };
   return column;
}

/**
 * Provide static geometry when the client model delegates rendering to Java code.
 * @param state Validated block state.
 * @param source Game model containing particle texture bindings.
 * @returns Static preview geometry, preserving shading and intentionally invisible blocks.
 */
export function special(state: State, source: Shape): Shape {
   const { id } = state;
   const elements: Element[] = [];
   if (['water', 'bubble_column', 'lava'].includes(id)) elements.push(fluid(state));
   if (id.endsWith('_sign') || id.endsWith('_banner')) elements.push(...display(state));
   if (id.endsWith('_bed') || id.endsWith('chest') || id.endsWith('shulker_box'))
      elements.push(...furniture(state));
   if (id === 'bell') {
      elements.push(
         ...source.elements,
         box([5, 6, 5], [11, 13, 11], 'block/gold_block'),
         box([4, 4, 4], [12, 6, 12], 'block/gold_block'),
         box([7, 3, 7], [9, 4, 9], 'block/gold_block')
      );
   }
   if (id === 'conduit') elements.push(box([5, 5, 5], [11, 11, 11]));
   if (id === 'decorated_pot')
      elements.push(box([1, 0, 1], [15, 13, 15]), box([5, 13, 5], [11, 16, 11]));
   if (id === 'end_gateway') elements.push(box([0, 0, 0], [16, 16, 16]));
   if (id === 'end_portal') elements.push(box([0, 0, 0], [16, 12, 16]));
   if (id.endsWith('_skull') || id.endsWith('_head')) {
      const sprite = id.startsWith('skeleton')
         ? 'block/bone_block_side'
         : id.startsWith('creeper') || id.startsWith('zombie')
           ? 'block/green_wool'
           : '#particle';
      const head = id.includes('_wall_')
         ? box([4, 4, 8], [12, 12, 16], sprite)
         : box([4, 0, 4], [12, 8, 12], sprite);
      elements.push(...orient(state, [head]));
   }
   return { ...source, elements };
}
