import type { Face, Model } from '../../../shared/types.ts';
import { collision } from './collision.ts';
import { corners, mapping, normals } from './faces.ts';
import { emission, lightMask } from './light.ts';
import { resources, type Resources } from '../resources/resources.ts';
import { shape, sides, type Element, type Shape } from './shapes.ts';
import { bedrockShape, special } from './special.ts';
import { parse, type State } from '../states/state.ts';
import { resolveKey } from '../resources/texture.ts';
import { tint } from './tint.ts';
import { position, spin, texel } from './transform.ts';
import { variants, type Variant } from './variants.ts';

const meshes = new WeakMap<Resources, Map<string, Model>>();

/**
 * Test for a complete unit cube before allowing it to hide adjacent faces.
 * @param element Local element before blockstate rotation.
 * @returns Whether the six unit boundaries coincide with this element's sides.
 */
function fillsCell(element: Element): boolean {
   return (
      !element.rotation?.angle &&
      element.from.every((value) => value === 0) &&
      element.to.every((value) => value === 16)
   );
}

/**
 * Append renderable faces with their material layers and Java shading hints.
 * @param result Mutable block mesh receiving the quads.
 * @param assets Client archive used to resolve texture references.
 * @param state Block and effective property values.
 * @param part Chosen rotation and model application.
 * @param source Flattened Java geometry and texture bindings.
 * @returns Nothing.
 */
function append(
   result: Model,
   assets: Resources,
   state: State,
   part: Variant,
   source: Shape
): void {
   for (const element of source.elements) {
      const offset = result.faces.length;
      for (const side of sides) {
         const surface = element.faces[side];
         if (!surface) continue;
         const key = resolveKey(assets, source.textures, surface.texture);
         if (!key) continue;
         const points = corners(side, element.from, element.to);
         const face: Face = {
            vertices: points.map((point) => position(point, element, part)),
            uv: mapping(surface, side, points).map((coord) => texel(coord, side, part)),
            texture: key,
         };
         if (
            (state.id.endsWith('chest') && element.from[1] >= 7) ||
            (state.id === 'bell' && key === 'gold_block')
         )
            face.moving = true;
         if (state.id === 'water' || state.id === 'bubble_column') face.fluid = 'water';
         if (state.id === 'lava') face.fluid = 'lava';
         if (surface.cullface) face.cull = spin(normals[surface.cullface], part);
         if (surface.tintindex !== undefined && surface.tintindex >= 0) face.tint = tint(state);
         if (element.shade === false) face.shade = false;
         if (source.ambientOcclusion === false) face.ambientOcclusion = false;
         if (element.light_emission) face.light = element.light_emission;
         result.faces.push(face);
      }
      if (!state.entry.transparent && result.faces.length - offset === 6 && fillsCell(element))
         result.opaque = true;
   }
}

/** Fit the water source to a submerged block without changing the solid or its collision.
 * @param result Mutable host model receiving the extra surfaces.
 * @param state Validated host including any slab half.
 * @param water Source model with the installation's water texture and tint.
 * @returns Nothing.
 */
function waterlog(result: Model, state: State, water: Model): void {
   const slab = state.id.endsWith('_slab') ? state.fields.type : undefined;
   if (slab === 'double') return;
   const base = slab === 'bottom' ? 0.5 : 0;
   const cap = slab === 'top' ? 0.5 : 1;
   const inset = 1 / 512;
   for (const face of water.faces) {
      const side = face.cull;
      if (!side || (side[1] < 0 && base) || (side[1] > 0 && cap < 1)) continue;
      const vertices: Face['vertices'] = [];
      for (const [x, y, z] of face.vertices) {
         vertices.push([
            x - side[0] * inset,
            Math.max(base, Math.min(cap, y)) + (side[1] < 0 ? inset : 0),
            z - side[2] * inset,
         ]);
      }
      result.faces.push({ ...face, vertices, fluid: 'waterlogged' });
   }
}

/**
 * Turn one validated palette state into a viewer-ready local mesh.
 * @param version Edition-specific release with optional local preview artwork.
 * @param input Vanilla block id and optional property overrides.
 * @returns Solid and fluid quads, occlusion and lighting metadata, and collision boxes.
 */
export function model(version: string, input: string): Model {
   const assets = resources(version);
   const state = parse(assets, input);
   const cache = meshes.get(assets) ?? new Map<string, Model>();
   const known = cache.get(state.canonical);
   if (known) return known;
   meshes.set(assets, cache);
   const result: Model = {
      faces: [],
      opaque: false,
      collision: collision(state),
      emission: emission(state),
      filter: state.entry.filter ?? 0,
   };
   for (const part of variants(state)) {
      const source = shape(assets, part.model);
      append(
         result,
         assets,
         state,
         part,
         source.elements.length && state.id !== 'bell' ? source : special(state, source)
      );
   }
   if (!result.faces.length && assets.bedrock)
      append(
         result,
         assets,
         state,
         { model: state.id, x: 0, y: 0, uvlock: false },
         bedrockShape(state, result.collision)
      );
   if (result.opaque) result.filter = 15;
   else {
      const mask = lightMask(state.id, result.faces);
      if (mask) result.lightMask = mask;
   }
   if (
      (state.id !== 'water' && state.fields.waterlogged === 'true') ||
      ['kelp', 'kelp_plant', 'seagrass', 'tall_seagrass'].includes(state.id)
   ) {
      result.filter = Math.max(1, result.filter);
      waterlog(result, state, model(version, 'water'));
   }
   const oldest = cache.keys().next().value;
   if (cache.size >= 512 && oldest !== undefined) cache.delete(oldest);
   cache.set(state.canonical, result);
   return result;
}
