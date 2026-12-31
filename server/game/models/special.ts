import type { CollisionBox, Point } from '../../../shared/types.ts';
import { bed } from './bed.ts';
import { chest } from './chest.ts';
import { sides, type Element, type Shape } from './shapes.ts';
import { heads } from '../resources/skins.ts';
import { pixels } from '../resources/texture.ts';
import { skinBox } from './skin-box.ts';
import { statue } from './statue.ts';
import type { State } from '../states/state.ts';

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

/** Fit the installed face, ears and muzzle to a standing or wall-mounted head.
 * @param state Decorative head and its mounting properties.
 * @returns North-facing pieces, using a particle cube for unavailable skins.
 */
function head(state: State): Element[] {
   const kind = state.id.replace(/_(?:wall_)?(?:head|skull)$/, '');
   const texture = 'entity/' + heads.get(kind);
   const wall = state.id.includes('_wall_');
   const y = wall ? 8 : 4,
      z = wall ? 12 : 8;
   if (!pixels(state.entry.assets, texture)) return [box([4, y - 4, z - 4], [12, y + 4, z + 4])];
   if (kind === 'dragon') {
      const parts = [
         skinBox(texture, [8, y, z], [16, 16, 16], 112, 30, 0.5, 256, 256),
         skinBox(texture, [8, y - 1, z - 8], [12, 5, 16], 176, 44, 0.5, 256, 256),
         skinBox(texture, [8, y - 3.25, z - 8], [12, 4, 16], 176, 65, 0.5, 256, 256),
      ];
      for (const x of [5, 11]) {
         parts.push(skinBox(texture, [x, y + 5, z + 1], [2, 4, 6], 0, 0, 0.5, 256, 256));
         parts.push(skinBox(texture, [x, y + 0.75, z - 10], [2, 2, 4], 112, 0, 0.5, 256, 256));
      }
      return parts;
   }
   if (kind === 'piglin')
      return [
         skinBox(texture, [8, y, z], [10, 8, 8], 0, 0),
         skinBox(texture, [8, y - 1.5, z - 4.5], [4, 4, 1], 31, 1),
         skinBox(texture, [2.5, y + 0.5, z], [1, 5, 4], 39, 6),
         skinBox(texture, [13.5, y + 0.5, z], [1, 5, 4], 51, 6),
      ];
   const height = kind.endsWith('skeleton') || kind === 'creeper' ? 32 : 64;
   return [skinBox(texture, [8, y, z], [8, 8, 8], 0, 0, 1, 64, height)];
}

/** Map the plain pottery side and neck sheets without requiring custom sherd data.
 * @param state Decorated pot from the current installation.
 * @returns A raised rim and textured sides, or particle geometry for missing sheets.
 */
function pot(state: State): Element[] {
   const base = 'entity/decorated_pot/decorated_pot_base';
   const side = 'entity/decorated_pot/decorated_pot_side';
   const body = box([1, 0, 1], [15, 13, 15]);
   if (!pixels(state.entry.assets, base) || !pixels(state.entry.assets, side))
      return [body, box([5, 13, 5], [11, 16, 11])];
   for (const face of ['north', 'east', 'south', 'west'] as const)
      body.faces[face] = { texture: side, uv: [1, 0, 15, 13] };
   body.faces.up = { texture: base, uv: [0, 6.5, 7, 13.5] };
   body.faces.down = { texture: base, uv: [7, 6.5, 14, 13.5] };
   const neck = skinBox(base, [8, 13.5, 8], [6, 1, 6], 0, 5, 1, 32, 32);
   const lip = skinBox(base, [8, 15, 8], [8, 2, 8], 0, 0, 1, 32, 32);
   return [body, neck, lip];
}

/**
 * Resolve static liquid surfaces for Java states normally drawn by a dedicated renderer.
 * @param state Effective level, with sources and falling streams taking the high surface.
 * @returns One bounded column with a tintable sprite and adjacent-face culling.
 */
function fluid(state: State): Element {
   const level = Number(state.fields.level ?? 0);
   const height = ((8 - (level >= 8 ? 0 : level)) * 16) / 9;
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
   if (id === 'snow')
      elements.push(box([0, 0, 0], [16, 2 * Number(state.fields.layers), 16], 'block/snow'));
   const metalStatue = id.endsWith('copper_golem_statue') && statue(state);
   if (metalStatue && metalStatue.length) elements.push(...metalStatue);
   else if (id.endsWith('copper_golem_statue')) {
      const pose = state.fields.copper_golem_pose;
      const seated = pose === 'sitting';
      const star = pose === 'star';
      const y = seated ? 2 : 4;
      const copper = 'block/' + id.replace(/^waxed_/, '').replace('copper_golem_statue', 'copper');
      const metal = copper === 'block/copper' ? 'block/copper_block' : copper;
      const parts = [
         box([5, y, 6], [11, y + 4, 10], metal),
         box([4, y + 4, 5], [12, y + 9, 11], metal),
         box([7, y + 5, 3], [9, y + 7, 5], metal),
         box([7.5, y + 9, 7.5], [8.5, y + 11, 8.5], metal),
         box([7, y + 11, 7], [9, y + 12, 9], metal),
      ];
      for (const side of [-1, 1]) {
         const x = 8 + side * (star ? 3 : 1.5);
         const stride = pose === 'running' ? 1.5 * side : 0;
         parts.push(box([x - 1, 0, seated ? 3 : 7 + stride], [x + 1, y, 9 + stride], metal));
         const arm = 8 + side * (star ? 5 : 4);
         parts.push(
            star
               ? box([arm - 2, y + 2, 7], [arm + 2, y + 4, 9], metal)
               : box([arm - 1, y - 1, 7 - stride], [arm + 1, y + 4, 9 - stride], metal)
         );
         const eye = 8 + side * 2;
         parts.push(box([eye - 0.5, y + 6, 4.9], [eye + 0.5, y + 7, 5], 'block/black_concrete'));
      }
      elements.push(...orient(state, parts));
   }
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
   if (id === 'decorated_pot') elements.push(...pot(state));
   if (id === 'end_gateway') elements.push(box([0, 0, 0], [16, 16, 16]));
   if (id === 'end_portal') elements.push(box([0, 0, 0], [16, 12, 16]));
   if (id.endsWith('_skull') || id.endsWith('_head')) elements.push(...orient(state, head(state)));
   return { ...source, elements };
}

/** Build an approximate Bedrock preview when no local model matches the state.
 * @param state Validated placement with orientation and connections.
 * @param boxes Native collision shapes in block units, including connected posts.
 * @returns Visible material geometry, preserving deliberately invisible blocks.
 */
export function bedrockShape(state: State, boxes: CollisionBox[]): Shape {
   const { id, fields } = state;
   const result = special(state, { elements: [], textures: { particle: 'block/' + id } });
   const { elements } = result;
   if (elements.length || ['barrier', 'invisible_bedrock', 'light', 'structure_void'].includes(id))
      return result;
   if (id.endsWith('torch')) {
      const wall = id.includes('wall_');
      const z = wall ? 12 : 7;
      elements.push(
         ...orient(state, [
            box([7, 0, z], [9, 8, z + 2], 'block/oak_planks'),
            box([7, 8, z], [9, 10, z + 2]),
         ])
      );
   } else if (id.endsWith('lantern') && !id.endsWith('sea_lantern')) {
      const y = fields.hanging === 'true' ? 5 : 0;
      elements.push(
         box([5, y, 5], [11, y + 7, 11]),
         box([6, y + 7, 6], [10, y + 9, 10], 'block/iron_block')
      );
      if (y) elements.push(box([7, 14, 7], [9, 16, 9], 'block/iron_block'));
   } else if (id === 'ladder') {
      const rails = [2, 12].map((x) => box([x, 0, 14], [x + 2, 16, 16]));
      for (let y = 1; y < 16; y += 4) rails.push(box([4, y, 14], [12, y + 1, 16]));
      elements.push(...orient(state, rails));
   } else if (boxes.length) {
      for (const [x, y, z, u, v, w] of boxes) {
         const piece = box([x * 16, y * 16, z * 16], [u * 16, Math.min(v, 1) * 16, w * 16]);
         for (const side of sides) {
            const axis =
               side === 'east' || side === 'west' ? 0 : side === 'up' || side === 'down' ? 1 : 2;
            const positive = side === 'east' || side === 'south' || side === 'up';
            if (positive ? piece.to[axis] === 16 : piece.from[axis] === 0)
               piece.faces[side] = { texture: '#particle', cullface: side };
         }
         elements.push(piece);
      }
   } else if (/rail$|carpet$|pressure_plate$|wire$/.test(id))
      elements.push(box([0, 0, 0], [16, 1, 16]));
   else elements.push(box([2, 0, 7], [14, 13, 9]), box([7, 0, 2], [9, 13, 14]));
   return result;
}
