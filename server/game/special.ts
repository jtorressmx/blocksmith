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
   for (const side of sides) element.faces[side] = { texture };
   return element;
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
   return { elements, textures: source.textures };
}
