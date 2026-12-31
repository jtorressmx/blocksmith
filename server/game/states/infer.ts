import { record } from '../resources/json.ts';
import type { Metadata } from '../resources/registry.ts';

const preferred = [
   'false',
   'none',
   'north',
   'y',
   '0',
   'bottom',
   'straight',
   'lower',
   'left',
   'single',
   'foot',
];

const submersible =
   /(?:^|_)(?:leaves|rail|stairs|slab|shelf|chest|sign|wall|fence|trapdoor|bars|chain|pane|coral|coral_fan|coral_wall_fan|grate|copper_golem_statue|lightning_rod|candle|campfire|sculk_sensor|amethyst_bud)$/;
const wetBlocks = new Set([
   'mangrove_propagule',
   'mangrove_roots',
   'ladder',
   'glow_lichen',
   'resin_clump',
   'barrier',
   'light',
   'dried_ghast',
   'sea_pickle',
   'conduit',
   'scaffolding',
   'ice_crystal',
   'amethyst_cluster',
   'sculk_vein',
   'sculk_shrieker',
   'icicle',
   'pointed_dripstone',
   'sulfur_spike',
   'big_dripleaf',
   'big_dripleaf_stem',
   'small_dripleaf',
   'hanging_roots',
   'decorated_pot',
   'heavy_core',
]);

/** Supply nonvisual state domains omitted from modern block model selectors.
 * @param id Bare identifier already present in the installed archive.
 * @param add Receives a property and pipe-separated values for this block only.
 * @returns Nothing. Existing selector values are retained.
 */
function physicalStates(id: string, add: (key: string, values: string) => void) {
   const levels = '0|1|2|3|4|5|6|7|8|9|10|11|12|13|14|15';
   const directions = 'north|south|east|west';
   const head = id !== 'piston_head' && /_(?:head|skull)$/.test(id);
   if (
      submersible.test(id) ||
      wetBlocks.has(id) ||
      (id.endsWith('lantern') && !['sea_lantern', 'jack_o_lantern'].includes(id))
   )
      add('waterlogged', 'false');
   if (id === 'composter') add('level', '0|1|2|3|4|5|6|7|8');
   if (id.endsWith('_leaves')) {
      add('distance', '1|2|3|4|5|6|7');
      add('persistent', 'false');
   }
   if (id === 'scaffolding') add('distance', '0|1|2|3|4|5|6|7');
   if (
      (id.endsWith('_sapling') && !id.startsWith('potted_') && id !== 'bamboo_sapling') ||
      id === 'mangrove_propagule' ||
      id === 'bamboo'
   )
      add('stage', '0|1');
   if (id === 'bamboo') add('leaves', 'none|small|large');
   if (['cactus', 'fire', 'sugar_cane'].includes(id)) add('age', levels);
   if (['kelp', 'weeping_vines', 'twisting_vines', 'cave_vines'].includes(id))
      add('age', levels + '|16|17|18|19|20|21|22|23|24|25');
   if (id === 'pink_petals' || id === 'wildflowers') add('flower_amount', '1|2|3|4');
   if (id.endsWith('campfire')) add('signal_fire', 'false');
   if (id === 'bubble_column') add('drag', 'true');
   if (id.endsWith('_bed')) add('occupied', 'false');
   if (id.endsWith('chest') && id !== 'ender_chest') add('type', 'single|left|right');
   if (id.endsWith('copper_golem_statue'))
      add('copper_golem_pose', 'standing|sitting|running|star');
   if (id === 'decorated_pot') add('cracked', 'false');
   if (
      id.endsWith('chest') ||
      id.endsWith('_wall_banner') ||
      id.endsWith('copper_golem_statue') ||
      id === 'decorated_pot' ||
      (head && id.includes('_wall_'))
   )
      add('facing', directions);
   if ((head && !id.includes('_wall_')) || (id.endsWith('_banner') && !id.includes('_wall_')))
      add('rotation', levels);
   if (id === 'moving_piston' || id.endsWith('shulker_box')) add('facing', directions + '|up|down');
   if (id === 'moving_piston') add('type', 'normal|sticky');
   if (
      head ||
      /_(?:door|trapdoor|fence_gate)$/.test(id) ||
      ['bell', 'tripwire', 'lectern', 'note_block'].includes(id)
   )
      add('powered', 'false');
   if (id === 'dispenser' || id === 'dropper') add('triggered', 'false');
   if (id === 'tripwire') add('disarmed', 'false');
   if (id === 'hopper') add('enabled', 'true');
   if (id === 'lectern') add('has_book', 'false');
   if (id.endsWith('redstone_ore')) add('lit', 'false');
   if (id === 'tnt') add('unstable', 'false');
   if (id === 'creaking_heart') add('natural', 'false');
   if (id === 'sculk_shrieker') add('shrieking', 'false');
   if (id.endsWith('sculk_sensor') || ['redstone_wire', 'daylight_detector', 'target'].includes(id))
      add('power', levels);
   if (id === 'note_block') {
      add(
         'instrument',
         'harp|basedrum|snare|hat|bass|flute|bell|guitar|chime|xylophone|iron_xylophone|cow_bell|didgeridoo|bit|banjo|pling|trumpet|trumpet_exposed|trumpet_oxidized|trumpet_weathered|zombie|skeleton|creeper|dragon|wither_skeleton|piglin|custom_head'
      );
      add('note', levels + '|16|17|18|19|20|21|22|23|24');
   }
   if (id === 'jukebox') {
      add('has_record', 'false');
      add('playlist_mode', 'false');
   }
   if (id === 'potent_sulfur') add('potent_sulfur_state', 'dry|wet|dormant|erupting|continuous');
}

/** Choose the installed block family's default where alphabetical model order differs.
 * @param id Bare block identifier.
 * @param key Selector or nonvisual property.
 * @returns Preferred value, subject to the available domain.
 */
function initial(id: string, key: string) {
   if (key === 'facing') {
      if (id === 'hopper') return 'down';
      if (id === 'observer') return 'south';
      if (
         id.endsWith('shulker_box') ||
         id.endsWith('_rod') ||
         id.includes('amethyst') ||
         id === 'ice_crystal'
      )
         return 'up';
   }
   if (
      key === 'waterlogged' &&
      (/_coral(?:_wall_fan|_fan)?$/.test(id) || id === 'sea_pickle' || id === 'conduit')
   )
      return 'true';
   if (key === 'rotation' && /_(?:sign|banner)$/.test(id)) return '8';
   if (key === 'level' && id === 'light') return '15';
   if (key === 'shape' && id.endsWith('rail')) return 'north_south';
   if (key === 'mode') return id === 'structure_block' ? 'load' : 'start';
   if (key === 'type' && id.endsWith('chest')) return 'single';
   if (
      (key === 'bottom' && id === 'pale_moss_carpet') ||
      key === 'tip' ||
      key === 'drag' ||
      key === 'enabled' ||
      id.endsWith('_mushroom_block') ||
      id === 'mushroom_stem'
   )
      return 'true';
   return newDefaults[key];
}

const newDefaults: Record<string, string> = {
   distance: '7',
   side_chain: 'unconnected',
   face: 'wall',
   attachment: 'floor',
   orientation: 'north_up',
   vertical_direction: 'up',
   thickness: 'tip',
   sculk_sensor_phase: 'inactive',
   creaking_heart_state: 'uprooted',
   vault_state: 'inactive',
   trial_spawner_state: 'inactive',
   flower_amount: '1',
};

/**
 * Derive known visual properties for releases newer than the physical state dictionary.
 * @param id Bare name used to identify translucent materials and wall connections.
 * @param definition Blockstate variants and multipart conditions from the selected JAR.
 * @param version Release used to restrict nonvisual properties to modern clients.
 * @returns Supported properties with conventional defaults inferred from local resources.
 */
export function infer(id: string, definition: Record<string, unknown>, version: string): Metadata {
   const choices = new Map<string, Set<string>>();
   /**
    * Add the alternatives allowed by one visual condition.
    * @param key Name of a state property.
    * @param values Pipe-delimited alternatives.
    * @returns Nothing.
    */
   function add(key: string, values: string): void {
      if (!/^[a-z][a-z0-9_]*$/.test(key)) return;
      const options = choices.get(key) ?? new Set<string>();
      for (const value of values.split('|')) {
         if (/^[a-z0-9_]+$/.test(value)) options.add(value);
         if (value === 'true' || value === 'false') {
            options.add('false');
            options.add('true');
         }
      }
      if (options.size) choices.set(key, options);
   }
   /**
    * Collect clauses from nested boolean branches.
    * @param clause One multipart predicate.
    * @param depth Nesting level for the recursion bound.
    * @returns Nothing.
    */
   function visit(clause: unknown, depth: number): void {
      if (!record(clause) || depth > 12) return;
      for (const [key, value] of Object.entries(clause)) {
         if (typeof value === 'string') add(key, value);
         if (Array.isArray(value)) for (const item of value) visit(item, depth + 1);
      }
   }
   if (record(definition.variants)) {
      for (const key of Object.keys(definition.variants)) {
         for (const entry of key.split(',')) {
            const [property, value] = entry.split('=');
            if (value) add(property, value);
         }
      }
   }
   if (Array.isArray(definition.multipart)) {
      for (const part of definition.multipart) if (record(part)) visit(part.when, 0);
   }
   const modern = /^26\./.test(version);
   if (id === 'water' || id === 'lava') add('level', '0|1|2|3|4|5|6|7|8|9|10|11|12|13|14|15');
   if (modern) physicalStates(id, add);
   const properties: Metadata['properties'] = {};
   const defaults: Metadata['defaults'] = {};
   for (const [key, values] of choices) {
      if (id.endsWith('_wall') && values.has('low') && values.has('tall')) values.add('none');
      properties[key] = [...values];
      const value = modern && initial(id, key);
      defaults[key] =
         value && values.has(value)
            ? value
            : (preferred.find((option) => values.has(option)) ?? properties[key][0]);
   }
   if (id.endsWith('_wall') && choices.get('up')?.has('true')) defaults.up = 'true';
   if (
      properties.lit &&
      ['campfire', 'soul_campfire', 'redstone_torch', 'redstone_wall_torch'].includes(id)
   )
      defaults.lit = 'true';
   const transparent =
      /(?:^|_)(?:glass|leaves|grate|spawner)$/.test(id) ||
      [
         'ice',
         'frosted_ice',
         'beacon',
         'honey_block',
         'slime_block',
         'vault',
         'water',
         'lava',
         'bubble_column',
      ].includes(id);
   const filter =
      id === 'tinted_glass'
         ? 15
         : id.endsWith('_leaves') ||
             [
                'ice',
                'frosted_ice',
                'water',
                'bubble_column',
                'lava',
                'honey_block',
                'slime_block',
             ].includes(id)
           ? 1
           : 0;
   return { properties, defaults, transparent, filter };
}
