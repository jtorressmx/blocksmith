import { z } from 'zod';

import { localId } from './animation-schema.ts';
import { sides } from './faces.ts';
import type { ModKind } from './mod-rules.ts';

const index = z.int().min(0).max(4095);
const integer = z.int().min(-1000000).max(1000000);
const scalar = z.union([integer, z.boolean()]);
const item = z.string().regex(/^minecraft:[a-z0-9_]+$/);
const target = z.discriminatedUnion('kind', [
   z.strictObject({ kind: z.literal('block') }),
   z.strictObject({ kind: z.literal('entity') }),
   z.strictObject({ kind: z.literal('item') }),
   z.strictObject({ kind: z.literal('part'), partId: localId }),
   z.strictObject({
      kind: z.literal('pixel'),
      at: z.tuple([index, index, index]).describe('Origin of the painted cuboid in model pixels.'),
      face: z.enum(sides),
      u: index.describe('Zero-based column from the left, looking at the outer face.'),
      v: index.describe('Zero-based row from the top.'),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
   }),
]);

export const behaviorEvent = z.enum(['tick', 'use', 'hurt', 'inventoryTick']);
const conditionSchema = z.strictObject({
   data: z
      .string()
      .min(1)
      .max(64)
      .describe('state.<id> or a data key available on this event and object.'),
   op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte']),
   value: z.union([z.boolean(), z.number().min(-1000000).max(1000000), item, z.literal('empty')]),
});
const action = z.discriminatedUnion('op', [
   z.strictObject({ op: z.literal('set'), state: localId, value: scalar }),
   z.strictObject({ op: z.literal('add'), state: localId, value: integer }),
   z.strictObject({ op: z.literal('targetNearest'), radius: z.number().positive().max(64) }),
   z.strictObject({ op: z.literal('navigate'), speed: z.number().positive().max(3) }),
   z.strictObject({ op: z.literal('damage'), amount: z.number().min(0.1).max(100) }),
   z.strictObject({ op: z.literal('clearTarget') }),
   z.strictObject({
      op: z.literal('insert'),
      item,
      capacity: z
         .int()
         .min(1)
         .max(64)
         .optional()
         .describe(
            'Fill the private slot up to this count, default one. Cannot exceed the item stack limit.'
         ),
   }),
   z.strictObject({
      op: z.literal('drop'),
      item,
      offset: z
         .tuple([z.int().min(-1).max(1), z.int().min(0).max(8), z.int().min(-1).max(1)])
         .describe(
            'Spawn one new item at this cell offset from the base, in blocks. Use consume separately.'
         ),
   }),
   z.strictObject({ op: z.literal('consume'), item }),
   z.strictObject({ op: z.literal('store'), item }),
   z.strictObject({ op: z.literal('take') }),
   z.strictObject({ op: z.literal('paint'), enabled: z.boolean() }),
   z.strictObject({ op: z.literal('heal'), amount: z.number().min(0.1).max(20) }),
   z.strictObject({ op: z.literal('signal'), eventId: localId }),
]);
export const behaviorObject = z.strictObject({
   id: localId,
   target,
   state: z.array(z.strictObject({ id: localId, initial: scalar })).max(16),
   rules: z
      .array(
         z.strictObject({
            id: localId,
            event: behaviorEvent,
            priority: z
               .int()
               .min(0)
               .max(1000)
               .describe('Unique per event across objects. Lower runs first.'),
            when: z.array(conditionSchema).max(8),
            actions: z.array(action).min(1).max(8),
         })
      )
      .min(1)
      .max(32),
});
export const behaviorSchema = z.strictObject({ objects: z.array(behaviorObject).min(1).max(16) });
export type Behavior = z.infer<typeof behaviorSchema>;
export type BehaviorObject = Behavior['objects'][number];
export type BehaviorAction = z.infer<typeof action>;
export type BehaviorEvent = z.infer<typeof behaviorEvent>;

export const testEvent = z.strictObject({
   event: behaviorEvent,
   repeat: z.int().min(1).max(2000).optional(),
   playerDistance: z
      .number()
      .nonnegative()
      .max(1024)
      .optional()
      .describe('Distance to one survival player. Omit to simulate player loss.'),
   visible: z.boolean().optional(),
   held: z
      .union([item, z.literal('empty')])
      .optional()
      .describe('Main hand at the start of this step. One unit unless heldCount is supplied.'),
   heldCount: z.int().min(1).max(64).optional(),
   hit: z
      .strictObject({
         at: z
            .tuple([index, index, index])
            .optional()
            .describe('Origin of the struck cuboid. Defaults to [0,0,0].'),
         face: z.enum(sides),
         u: index,
         v: index,
      })
      .optional(),
   selected: z.boolean().optional(),
});
export type TestEvent = z.infer<typeof testEvent>;

/** Resolve stable dispatch order shared by rehearsal and code generation.
 * @param program Validated behavior owned by one registration.
 * @returns All rules with their local state owner, in ascending priority.
 */
export function orderedRules(program: Behavior) {
   return program.objects
      .flatMap((object) => object.rules.map((rule) => ({ object, rule })))
      .sort((a, b) => a.rule.priority - b.rule.priority);
}

/** Assign a deterministic bit to each editable texel. No dependence on rule order.
 * @param program Optional v4 behavior.
 * @returns Pixel addresses paired with their state owners.
 */
export function pixels(program?: Behavior) {
   return (program?.objects ?? []).flatMap(({ id, target }) =>
      target.kind === 'pixel' ? [{ id, ...target }] : []
   );
}

/** Compare typed data in the same order as generated Java guards.
 * @param actual Observed data or undefined for an absent target.
 * @param condition Typed comparison including operation and literal.
 * @returns Whether the predicate is satisfied.
 */
function matches(actual: unknown, condition: z.infer<typeof conditionSchema>) {
   const { op, value } = condition;
   if (actual === undefined) return false;
   switch (op) {
      case 'eq':
         return actual === value;
      case 'ne':
         return actual !== value;
      case 'lt':
         return typeof actual === 'number' && typeof value === 'number' && actual < value;
      case 'lte':
         return typeof actual === 'number' && typeof value === 'number' && actual <= value;
      case 'gt':
         return typeof actual === 'number' && typeof value === 'number' && actual > value;
      case 'gte':
         return typeof actual === 'number' && typeof value === 'number' && actual >= value;
   }
}

export type BehaviorState = Record<string, number | boolean | string>;

/** Start an isolated rehearsal with a fresh instance and an empty inventory.
 * @param program Validated objects and initial values.
 * @param kind Registered parent for the shared event data.
 * @returns Mutable copy for one simulation, keyed by stable object and state identifiers.
 */
export function initialState(program: Behavior, kind: ModKind) {
   const state: BehaviorState = {};
   if (kind !== 'item') state.held = 'empty';
   if (kind === 'block') {
      state.slot = 'empty';
      state.slotCount = 0;
      state.heldCount = 0;
   }
   if (kind === 'entity') state.target = false;
   for (const { id, target, state: fields } of program.objects) {
      for (const field of fields) state[id + '.' + field.id] = field.initial;
      if (target.kind === 'pixel') state[id + '.painted'] = false;
   }
   return state;
}

/** Rehearse a single event or a bounded run. Navigation, damage and healing are requests only.
 * @param program Validated rules for one profile.
 * @param previous State after the previous step, left untouched.
 * @param input Synthetic observations at the start of each repetition.
 * @param partId Owner of the struck block cuboid, if assigned.
 * @returns Rule counts, external action requests, resulting instance and net changes.
 */
export function runEvent(
   program: Behavior,
   previous: BehaviorState,
   input: TestEvent,
   partId?: string
) {
   const state = { ...previous };
   const rules = orderedRules(program).filter(({ rule }) => rule.event === input.event);
   const fired = new Map<string, number>();
   const effects = new Map<string, number>();
   const distance = input.playerDistance;
   if (input.held !== undefined) {
      state.held = input.held;
      if ('slot' in state) state.heldCount = input.held === 'empty' ? 0 : (input.heldCount ?? 1);
   }
   const start = { ...state };
   for (let iteration = 0; iteration < (input.repeat ?? 1); iteration++) {
      if (distance === undefined && state.target) state.target = false;
      for (const { object, rule } of rules) {
         const { target, id } = object;
         const key = id + '.';
         const data: Record<string, unknown> = {
            target: state.target,
            distance: state.target ? distance : undefined,
            visible: state.target && (input.visible ?? true),
            held: state.held,
            slot: state.slot,
            slotCount: state.slotCount,
            heldCount: state.heldCount,
            selected: input.selected ?? false,
            painted: state[key + 'painted'],
            hit:
               target.kind === 'part'
                  ? partId === target.partId
                  : target.kind === 'pixel' &&
                    target.at.every((n, i) => n === (input.hit?.at?.[i] ?? 0)) &&
                    input.hit?.face === target.face &&
                    input.hit.u === target.u &&
                    input.hit.v === target.v,
         };
         if (
            !rule.when.every((c) =>
               matches(c.data.startsWith('state.') ? state[key + c.data.slice(6)] : data[c.data], c)
            )
         )
            continue;
         const name = key + rule.id;
         fired.set(name, (fired.get(name) ?? 0) + 1);
         for (const a of rule.actions) {
            switch (a.op) {
               case 'set':
                  state[key + a.state] = a.value;
                  break;
               case 'add':
                  state[key + a.state] = Math.max(
                     -1000000,
                     Math.min(1000000, Number(state[key + a.state]) + a.value)
                  );
                  break;
               case 'targetNearest':
                  state.target = distance !== undefined && distance < a.radius;
                  break;
               case 'clearTarget':
                  state.target = false;
                  break;
               case 'insert': {
                  if (state.held !== a.item || (state.slot !== 'empty' && state.slot !== a.item))
                     break;
                  const moved = Math.min(
                     Number(state.heldCount),
                     (a.capacity ?? 1) - Number(state.slotCount)
                  );
                  if (moved <= 0) break;
                  state.slot = a.item;
                  state.slotCount = Number(state.slotCount) + moved;
                  state.heldCount = Number(state.heldCount) - moved;
                  if (!state.heldCount) state.held = 'empty';
                  break;
               }
               case 'consume':
                  if (state.slot === a.item) {
                     state.slotCount = Number(state.slotCount) - 1;
                     if (!state.slotCount) state.slot = 'empty';
                  }
                  break;
               case 'store':
                  if (state.slot === 'empty') {
                     state.slot = a.item;
                     state.slotCount = 1;
                  }
                  break;
               case 'take':
                  if (state.held === 'empty') {
                     state.held = state.slot;
                     state.heldCount = state.slotCount;
                     state.slot = 'empty';
                     state.slotCount = 0;
                  }
                  break;
               case 'drop': {
                  const effect = name + ' drop ' + a.item + ' @ ' + a.offset.join(',');
                  effects.set(effect, (effects.get(effect) ?? 0) + 1);
                  break;
               }
               case 'paint':
                  state[key + 'painted'] = a.enabled;
                  break;
               default: {
                  if ((a.op === 'damage' || a.op === 'navigate') && !state.target) break;
                  const effect =
                     name +
                     ' ' +
                     a.op +
                     ' ' +
                     ('eventId' in a ? a.eventId : 'speed' in a ? a.speed : a.amount);
                  effects.set(effect, (effects.get(effect) ?? 0) + 1);
               }
            }
         }
      }
   }
   const changes = Object.entries(state).flatMap(([key, after]) =>
      after === start[key] ? [] : [{ key, before: start[key], after }]
   );
   return {
      state,
      changes,
      rules: Object.fromEntries(fired),
      requests: Object.fromEntries(effects),
   };
}
