import type { Face, Model } from '../../shared/types.ts';
import { corners, mapping, normals } from './faces.ts';
import { emission, lightMask } from './light.ts';
import { resources, type Resources } from './resources.ts';
import { shape, sides, type Element, type Shape } from './shapes.ts';
import { special } from './special.ts';
import { parse, type State } from './state.ts';
import { resolveKey } from './texture.ts';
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

/**
 * Turn one validated palette state into a viewer-ready local mesh.
 * @param version Exact installed release.
 * @param input Vanilla block id and optional property overrides.
 * @returns Renderable quads, light levels and any directional barriers to light.
 */
export function model(version: string, input: string): Model {
   const assets = resources(version);
   const state = parse(assets, input);
   const cache = meshes.get(assets) ?? new Map<string, Model>();
   const known = cache.get(state.canonical);
   if (known) return known;
   const result: Model = {
      faces: [],
      opaque: false,
      emission: emission(state),
      filter: state.entry.filter ?? 0,
   };
   for (const part of variants(state)) {
      const source = shape(assets, part.model);
      append(result, assets, state, part, source.elements.length ? source : special(state, source));
   }
   if (result.opaque) result.filter = 15;
   else {
      if (state.fields.waterlogged === 'true') result.filter = Math.max(1, result.filter);
      const mask = lightMask(state.id, result.faces);
      if (mask) result.lightMask = mask;
   }
   const oldest = cache.keys().next().value;
   if (cache.size >= 512 && oldest !== undefined) cache.delete(oldest);
   cache.set(state.canonical, result);
   meshes.set(assets, cache);
   return result;
}
