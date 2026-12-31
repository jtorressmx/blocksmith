import { z } from 'zod';

import {
   type Behavior,
   type BehaviorEvent,
   type BehaviorObject,
   orderedRules,
   pixels,
   type TestEvent,
} from '../../../shared/behavior.ts';
import { blockContact, partContact } from '../../../shared/block-contact.ts';
import { surface } from '../../../shared/cuboids.ts';
import type { ModConfiguration, ModKind, ModTarget } from '../../../shared/mod-rules.ts';
import { appearance, AppearanceError, type ModelFamily } from '../../../shared/model-family.ts';
import { UserError } from '../../core/limits.ts';
import { dataFile } from '../resources/registry.ts';

type Kind = BehaviorObject['target']['kind'];
type Datum = 'number' | 'boolean' | 'item';
type Operations = { data: Record<string, Datum>; actions: string[] };
type Capability = Operations & { events: BehaviorEvent[] };
const inventories = new Map<string, Map<string, number>>();

/** Read item IDs from the same versioned registry as the rest of the workshop.
 * @param version Exact Java release selected by the adapter.
 * @returns Accepted non-air item IDs and their vanilla stack limits.
 */
function inventory(version: string) {
   const cached = inventories.get(version);
   if (cached) return cached;
   const list = z
      .array(z.object({ name: z.string(), stackSize: z.int().positive() }))
      .safeParse(dataFile(version, 'items'));
   if (!list.success)
      throw new UserError('Falta el catálogo de artículos para Minecraft ' + version + '.');
   const ids = new Map(list.data.map((entry) => ['minecraft:' + entry.name, entry.stackSize]));
   ids.delete('minecraft:air');
   inventories.set(version, ids);
   return ids;
}
const item: Capability = {
   events: ['inventoryTick'],
   data: { selected: 'boolean' },
   actions: ['heal'],
};
const entity: Capability = {
   events: ['tick', 'use', 'hurt'],
   data: { target: 'boolean', distance: 'number', visible: 'boolean' },
   actions: ['targetNearest', 'navigate', 'damage', 'clearTarget', 'signal'],
};
const block: Capability = {
   events: ['tick', 'use'],
   data: { slot: 'item', slotCount: 'number' },
   actions: ['consume', 'store', 'drop'],
};
const adapters: Partial<
   Record<ModTarget['adapter'], Partial<Record<ModKind, Partial<Record<Kind, Capability>>>>>
> = {
   'fabric-1.21.1-v4': {
      block: { block, item, part: block, pixel: block },
      entity: { entity, part: entity, pixel: entity },
      item: { item },
   },
};

/** Derive discovery and validation from the same event-specific capability map.
 * @param adapter Exact versioned implementation.
 * @param kind Registered parent.
 * @returns Per-object event fields and operations, or an explicit unsupported result.
 */
export function capabilities(adapter: ModTarget['adapter'], kind: ModKind) {
   const profile = adapters[adapter]?.[kind];
   if (!profile)
      return { supported: false, reason: 'No composable behavior runtime for this adapter.' };
   const objects: Record<string, Record<string, Operations>> = {};
   for (const [key, cap] of Object.entries(profile)) {
      const events: Record<string, Operations> = {};
      objects[key] = events;
      for (const event of cap.events) {
         const data = { ...cap.data };
         const actions = ['set', 'add', ...cap.actions];
         if (event === 'use') {
            data.held = 'item';
            if (kind === 'block') {
               data.heldCount = 'number';
               actions.push('insert', 'take');
            }
         }
         if (key === 'pixel') {
            data.painted = 'boolean';
            actions.push('paint');
         }
         if (kind === 'block' && event === 'use' && (key === 'pixel' || key === 'part'))
            data.hit = 'boolean';
         events[event] = { data, actions };
      }
   }
   return {
      supported: true,
      objects,
      conditions: ['eq', 'ne', 'lt', 'lte', 'gt', 'gte'],
      semantics: [
         'All conditions must match. Rules run once per event in ascending priority and observe earlier writes. Use state.<id> for local integer or boolean fields. Integers saturate at ±1000000. Up to 64 rules total.',
         'Server ticks at 20 Hz while loaded. Use is a main-hand parent interaction. Parts have local state and receive parent events, without independent colliders. Up to four pixel switches per parent. Paint selects its alternate RGB, false restores the original.',
         ...(kind === 'entity'
            ? [
                 'No part or pixel hit test on entities. targetNearest selects the closest living non-creative, non-spectator player strictly within radius. Target is transient. Missing target disables distance tests, navigation and damage. visible requires line of sight. clearTarget stops navigation. signal needs an event bound to one transient animation.',
              ]
            : []),
         ...(kind === 'block'
            ? [
                 'Block use exposes hit on parts and pixels. The native outline hit selects the direct owner of the struck cuboid and the addressed face pixel. Other objects receive the same parent event. Test with hit.at (cuboid origin), face, u and v. One persistent slot. insert fills from a matching held stack up to capacity (default 1). consume removes one matching unit. store creates one unit if empty. take transfers the slot to an empty main hand. drop creates one new item at offset from the base using native block drops. Guard production with slot and slotCount. Rehearse with held and heldCount. Unmet action guards skip that action only. Check slot and held before changing state. Use minecraft:<id> or empty.',
              ]
            : []),
         ...(kind !== 'entity'
            ? [
                 'Item state is stored on each registered inventory stack, separately from placed blocks. inventoryTick is player inventory only. heal affects the carrier.',
              ]
            : []),
      ],
   };
}

/** Check object addresses against actual painted geometry and rig identifiers.
 * @param program Behavior tree.
 * @param resolved Effective workshop appearance.
 * @param block Check contact with exposed block surfaces.
 * @returns The first missing target or unsupported pixel address.
 */
export function addressProblem(
   program: Behavior,
   resolved: ReturnType<typeof appearance>,
   block = false
) {
   const { design, structure } = resolved;
   for (const { target, id, rules } of program.objects) {
      if (
         block &&
         'cuboids' in design &&
         design.cuboids &&
         rules.some((r) => r.when.some((c) => c.data === 'hit'))
      ) {
         if (target.kind === 'part' && !partContact(design.cuboids, structure, target.partId))
            return id + ' requiere una cara expuesta en la pieza ' + target.partId + '.';
         if (target.kind === 'pixel' && !blockContact(design.cuboids, target))
            return id + ' requiere un píxel expuesto para detectar el impacto.';
      }
      if (target.kind === 'part' && !structure?.parts.some((p) => p.id === target.partId))
         return id + ' requiere la pieza ' + target.partId + '.';
      if (target.kind === 'pixel') {
         const box =
            'cuboids' in design &&
            design.cuboids?.find((box) => box.at.every((v, i) => v === target.at[i]));
         if (!box) return id + ' requiere un prisma en ' + target.at.join(', ') + '.';
         const { width, height } = surface(box, target.face);
         if (target.u >= width || target.v >= height)
            return id + ' queda fuera de ' + target.face + ' (' + width + ' × ' + height + ').';
      }
   }
}

/** Reject unsupported programs before persistence or one-off export.
 * @param family Complete family including events and poses.
 * @param mod Parsed version pin and settings.
 * @param target Matched adapter.
 * @returns Nothing. Throws a public, scoped correction for invalid references, types or operations.
 */
export function validateBehavior(family: ModelFamily, mod: ModConfiguration, target: ModTarget) {
   const program = mod.spec.behavior;
   if (!program) return;
   const catalog = capabilities(target.adapter, mod.kind);
   if (!catalog.objects)
      throw new UserError(
         'Falta la capacidad behavior en ' + target.adapter + '. Consulta get_mod_rules.'
      );
   const texels = pixels(program);
   if (texels.length > 4) throw new UserError('El perfil admite hasta cuatro píxeles dinámicos.');
   if (orderedRules(program).length > 64) throw new UserError('El perfil admite hasta 64 reglas.');
   const names = new Set<string>(),
      addresses = new Set<string>(),
      priorities = new Set<string>();
   const items = inventory(target.version);
   for (const { id, target: owner, rules, state } of program.objects) {
      const address = JSON.stringify(
         owner.kind === 'pixel' ? { ...owner, color: undefined } : owner
      );
      if (names.has(id) || addresses.has(address))
         throw new UserError('Objeto o destino repetido en ' + id + '.');
      names.add(id);
      addresses.add(address);
      const fields = new Map(state.map((s) => [s.id, typeof s.initial]));
      if (fields.size !== state.length || fields.has('painted'))
         throw new UserError(id + ' requiere campos únicos. painted está reservado.');
      const ids = new Set<string>();
      for (const rule of rules) {
         const at = id + '.' + rule.id + ' · ';
         if (ids.has(rule.id)) throw new UserError(at + 'regla repetida.');
         ids.add(rule.id);
         const priority = rule.event + '.' + rule.priority;
         if (priorities.has(priority))
            throw new UserError(at + 'prioridad repetida en ' + priority + '.');
         priorities.add(priority);
         const allowed = catalog.objects[owner.kind]?.[rule.event];
         if (!allowed)
            throw new UserError(
               at +
                  'falta el evento ' +
                  rule.event +
                  ' para ' +
                  owner.kind +
                  ' en ' +
                  target.adapter +
                  ' / ' +
                  mod.kind +
                  '.'
            );
         for (const c of rule.when) {
            const type = c.data.startsWith('state.')
               ? fields.get(c.data.slice(6))
               : Object.hasOwn(allowed.data, c.data)
                 ? allowed.data[c.data]
                 : undefined;
            if (!type)
               throw new UserError(
                  at +
                     'dato ' +
                     c.data +
                     ' no disponible en ' +
                     rule.event +
                     (c.data === 'hit'
                        ? '. El evento del padre no identifica esa parte o píxel.'
                        : '')
               );
            if (
               type === 'item'
                  ? typeof c.value !== 'string' || (c.value !== 'empty' && !items.has(c.value))
                  : typeof c.value !== type
            )
               throw new UserError(
                  at + c.data + ' requiere ' + type + ' válido. Revisa ' + c.value + '.'
               );
            if (type !== 'number' && !['eq', 'ne'].includes(c.op))
               throw new UserError(at + c.op + ' requiere un número en ' + c.data + '.');
         }
         for (const a of rule.actions) {
            if (!allowed.actions.includes(a.op))
               throw new UserError(
                  at +
                     'acción ' +
                     a.op +
                     ' no disponible para ' +
                     owner.kind +
                     ' en ' +
                     rule.event +
                     '.'
               );
            if ('state' in a && fields.get(a.state) !== typeof a.value)
               throw new UserError(
                  at + a.op + ' requiere state.' + a.state + ' de tipo ' + typeof a.value + '.'
               );
            if ('item' in a && !items.has(a.item))
               throw new UserError(
                  at +
                     a.op +
                     ' requiere un artículo de Minecraft ' +
                     target.version +
                     '. Revisa ' +
                     a.item +
                     '.'
               );
            if (a.op === 'insert' && (a.capacity ?? 1) > (items.get(a.item) ?? 0))
               throw new UserError(
                  at +
                     'insert.capacity supera el máximo de ' +
                     items.get(a.item) +
                     ' para ' +
                     a.item +
                     '.'
               );
            if (a.op === 'signal') {
               const links =
                  mod.kind === 'entity'
                     ? mod.spec.bindings?.filter((b) => b.eventId === a.eventId)
                     : undefined;
               if (
                  links?.length !== 1 ||
                  !['hurt', 'eat', 'milk', 'lay'].includes(links[0].trigger)
               )
                  throw new UserError(
                     at +
                        'signal requiere un único vínculo puntual hurt, eat, milk o lay para ' +
                        a.eventId +
                        '.'
                  );
            }
         }
      }
   }
   try {
      for (const variant of [undefined, ...family.variants]) {
         const problem = addressProblem(
            program,
            appearance(family, { variantId: variant?.id }),
            mod.kind === 'block'
         );
         if (problem) throw new UserError((variant?.id ?? 'base') + ' · ' + problem);
      }
   } catch (error) {
      if (error instanceof AppearanceError) throw new UserError(error.message);
      throw error;
   }
}

/** Check synthetic events against the same adapter that will receive the export.
 * @param target Pinned adapter.
 * @param mod Candidate settings.
 * @param input Test event and observations.
 * @returns Nothing. Throws if an observation cannot occur in game.
 */
export function validateTest(target: ModTarget, mod: ModConfiguration, input: TestEvent) {
   const catalog = capabilities(target.adapter, mod.kind);
   if (!catalog.objects || !Object.values(catalog.objects).some((events) => events[input.event]))
      throw new UserError(
         'Evento no disponible en ' + target.adapter + ' / ' + mod.kind + ' · ' + input.event + '.'
      );
   if (input.hit && (mod.kind !== 'block' || input.event !== 'use'))
      throw new UserError('Solo use sobre un bloque ofrece coordenadas de impacto.');
   if (input.held !== undefined && input.event !== 'use') throw new UserError('held requiere use.');
   if (input.held && input.held !== 'empty' && !inventory(target.version).has(input.held))
      throw new UserError('Artículo no disponible en ' + target.version + ' · ' + input.held + '.');
   if (
      input.heldCount !== undefined &&
      (mod.kind !== 'block' ||
         !input.held ||
         input.held === 'empty' ||
         input.heldCount > (inventory(target.version).get(input.held) ?? 0))
   )
      throw new UserError(
         'heldCount requiere una pila válida en held durante use sobre un bloque.'
      );
   if (input.selected !== undefined && input.event !== 'inventoryTick')
      throw new UserError('selected requiere inventoryTick.');
   if ((input.playerDistance !== undefined || input.visible !== undefined) && mod.kind !== 'entity')
      throw new UserError('La distancia y visibilidad requieren una criatura.');
}
