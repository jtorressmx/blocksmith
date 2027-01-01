import type { Animation } from './animation-schema.ts';
import type { Cuboid } from './cuboids.ts';
import type { ModConfiguration } from './mod-rules.ts';
import type { ModelPart, Structure } from './model-parts.ts';
import type { ModelPlan } from './model-plan.ts';
import type { SoundDefinition, SoundLink, SoundSource } from './sound-schema.ts';
import type { Edition } from './versions.ts';
import type { Texture, Visuals } from './visual-schema.ts';
import type { Brush, ModelSummary, VoxelDesign } from './voxels.ts';

export const categories = ['block', 'item', 'creature', 'decoration'] as const;
export type Purpose = {
   represents?: string;
   use?: string;
   category?: (typeof categories)[number] | { other: string; reason: string };
   interactions?: string[];
   target?: { edition?: Edition; version?: string };
   pending?: string[];
};

type Colors = VoxelDesign['palette'];
type Member = { id: string; name: string; description?: string };

export type Variant<D> = Member &
   ({ design: D } | { colors: Colors } | { patch: Brush[] }) & {
      structure?: Structure | null;
      partOverrides?: ModelPart[];
   };
type Override = { variantId: string; modelId?: string; colors?: Colors };
export type ModelState = Member & {
   variantId?: string;
   variantIds?: string[];
   modelId?: string;
   colors?: Colors;
   overrides?: Override[];
};
export type ModelEvent = Member & {
   conditions?: string[];
   partIds?: string[];
   anchorIds?: string[];
   stateIds?: string[];
   variantIds?: string[];
};
export type Appearance = { variantId?: string; stateId?: string };
export type Scope = Pick<ModelEvent, 'variantIds' | 'stateIds'>;

/** Check availability on one already compatible variant and condition.
 * @param scope Optional restrictions on an event or clip.
 * @param variantId Selected identity, including base, before geometry substitution.
 * @param stateId Selected condition, omitted for the unconditioned appearance.
 * @returns Whether the definition applies to the current selection.
 */
export function inScope(scope: Scope, variantId: string, stateId?: string): boolean {
   return (
      (!scope.variantIds || scope.variantIds.includes(variantId)) &&
      (!scope.stateIds || (stateId !== undefined && scope.stateIds.includes(stateId)))
   );
}
export type ModelFamily<D = VoxelDesign> = {
   style?: ModelSummary['style'];
   design: D;
   purpose?: Purpose;
   plan?: ModelPlan;
   mod?: ModConfiguration;
   variants: Variant<D>[];
   states: ModelState[];
   structure?: Structure;
   pixelsPerBlock?: number;
   events?: ModelEvent[];
   animations?: Animation[];
   visuals?: Visuals;
   sounds?: SoundDefinition[];
   soundLinks?: SoundLink[];
};
export type MinecraftResource =
   | ({ kind: 'sound'; file?: string } & SoundSource)
   | ({ kind: 'texture'; file: string } & NonNullable<Texture['local']>);
export type IndependentSound = { source: 'user' | 'generated' | 'procedural'; name: string };
type ResourceInfo = {
   minecraftResources?: Record<string, MinecraftResource>;
   independentSounds?: Record<string, IndependentSound>;
};
export type PublishedModel = ModelSummary & ModelFamily & ResourceInfo;
export type StaticDesign = Pick<VoxelDesign, 'size' | 'palette'> & {
   cells: string;
   cuboids?: Cuboid[];
};
export type WorkshopModel = ModelSummary & ModelFamily<StaticDesign> & ResourceInfo;

export class AppearanceError extends Error {}

/** Pick a valid appearance for a scope, preferring an existing selection where possible.
 * @param family Family definitions before any substitution.
 * @param scope Availability constraints of one validated clip.
 * @param preferred Current selection, absent for a default review.
 * @returns A compatible identity and condition.
 */
export function selectionFor<D>(
   family: ModelFamily<D>,
   scope: Scope,
   preferred: Appearance = {}
): Appearance {
   const ids = [
      preferred.variantId ?? 'base',
      ...(scope.variantIds ?? ['base', ...family.variants.map((v) => v.id)]),
   ];
   for (const variantId of ids) {
      for (const stateId of [preferred.stateId, ...(scope.stateIds ?? [undefined])]) {
         if (
            inScope(scope, variantId, stateId) &&
            (!stateId || family.states.some((s) => s.id === stateId && compatible(s, variantId)))
         )
            return { variantId, stateId };
      }
   }
   throw new AppearanceError('No hay una apariencia compatible.');
}

/** Test one selected appearance against a shared or legacy fixed condition.
 * @param state State definition with an optional list of permitted variants.
 * @param variantId Family-local appearance ID including base.
 * @returns Whether this condition can be applied to that appearance.
 */
export function compatible(state: ModelState, variantId: string) {
   return state.variantId
      ? state.variantId === variantId
      : !state.variantIds || state.variantIds.includes(variantId);
}

/** Resolve an inherited skeleton with optional replacement definitions.
 * @param family Published or private family.
 * @param variant Geometry owner, absent for the base.
 * @returns The effective structure or undefined for unarticulated geometry.
 */
export function structureOf<D>(
   family: ModelFamily<D>,
   variant?: Variant<D>
): Structure | undefined {
   const replacements = variant?.partOverrides;
   if (!replacements)
      return variant?.structure === undefined ? family.structure : (variant.structure ?? undefined);
   const parts = family.structure?.parts;
   if (
      variant.structure !== undefined ||
      !parts ||
      replacements.some((r) => !parts.some((p) => p.id === r.id))
   )
      throw new AppearanceError(
         'Solo se pueden sustituir partes existentes de la estructura base.'
      );
   return { parts: parts.map((p) => replacements.find((r) => r.id === p.id) ?? p) };
}

/** Resolve one compatible selection without materializing a matrix of variant/state pairs.
 * @param family One editable family revision or the final grids served to the viewer.
 * @param selection Requested variant and/or state. Legacy conditions select their original variant.
 * @returns Selected identity, effective geometry owner, final colors and matching structure.
 */
export function appearance<D extends VoxelDesign | StaticDesign>(
   family: ModelFamily<D>,
   selection: Appearance = {}
) {
   const state = family.states.find((entry) => entry.id === selection.stateId);
   if (selection.stateId && !state)
      throw new AppearanceError('El estado no pertenece a este elemento.');
   const id = selection.variantId ?? state?.variantId ?? state?.variantIds?.[0] ?? 'base';
   if (state && !compatible(state, id))
      throw new AppearanceError('El estado no es compatible con esta variante.');
   const variant = family.variants.find((entry) => entry.id === id);
   if (id !== 'base' && !variant)
      throw new AppearanceError('La variante «' + id + '» no pertenece a este elemento.');
   const override = state?.overrides?.find((entry) => entry.variantId === id);
   const modelId = override?.modelId ?? state?.modelId ?? id;
   const source = family.variants.find((entry) => entry.id === modelId);
   if (modelId !== 'base' && !source)
      throw new AppearanceError('No existe el modelo «' + modelId + '» para este estado.');
   const original = source && 'design' in source ? source.design : family.design;
   const colors = source && 'colors' in source ? source.colors : undefined;
   const adjustments = override?.colors ?? state?.colors;
   for (const changes of [colors, adjustments]) {
      if (!changes) continue;
      for (const key of Object.keys(changes))
         if (!Object.hasOwn(original.palette, key))
            throw new AppearanceError('El modelo seleccionado no contiene el color «' + key + '».');
   }
   let design =
      colors || adjustments
         ? { ...original, palette: { ...original.palette, ...colors, ...adjustments } }
         : original;
   if (source && 'patch' in source && 'cuboids' in design && design.cuboids)
      throw new AppearanceError('Usa colores o un diseño de prismas para esta variante.');
   if (source && 'patch' in source && 'steps' in design) {
      design = { ...design, steps: [...design.steps, { label: source.name, paint: source.patch }] };
   }
   return { design, variant, state, source, structure: structureOf(family, source) };
}
