import type { Point } from '../../shared/types.ts';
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
 * @returns Static preview geometry, preserving intentionally invisible blocks.
 */
export function special(state: State, source: Shape): Shape {
   const { id } = state;
   const elements: Element[] = [];
   if (['water', 'bubble_column', 'lava'].includes(id)) elements.push(fluid(state));
   if (id.endsWith('_sign') || id.endsWith('_banner')) elements.push(...display(state));
   return { elements, textures: source.textures };
}
