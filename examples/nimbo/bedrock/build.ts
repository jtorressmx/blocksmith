import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { transformSync } from 'esbuild';
import { unzipSync, strFromU8 } from 'fflate';
import { PNG } from 'pngjs';
import { z } from 'zod';

import {
   checkDesign,
   selectModel,
   storedFamily,
} from '../../../server/core/workshop/model-schema.ts';
import { bedrockGeometry } from '../../../server/game/mods/bedrock-entity.ts';
import { bedrockAnimation } from '../../../server/game/mods/bedrock-motion.ts';
import { bedrockPacks } from '../../../server/game/mods/bedrock-pack.ts';
import { entityMesh } from '../../../server/game/mods/entity-mesh.ts';
import { gameMotion } from '../../../server/game/mods/entity-motion.ts';
import { json } from '../../../server/game/mods/pack.ts';
import { bedrock1_26_70 as release } from '../../../shared/mod-releases.ts';
import { defaultEntity } from '../../../shared/mod-rules.ts';

const root = join(import.meta.dirname, '..');
const workshop = unzipSync(readFileSync(join(root, 'nimbo.bsmodel')));
const { family } = z
   .object({ family: storedFamily })
   .parse(JSON.parse(strFromU8(workshop['project.json'])));
const { design, structure } = selectModel(family);
const grid = checkDesign(design);
if (!grid.cuboids) throw Error('Nimbo needs the original painted cuboids');
const mesh = entityMesh(grid.size, grid.cuboids, grid.palette);
const fabric = unzipSync(readFileSync(join(root, 'nimbo-fabric-1.21.1.zip')));
const media = unzipSync(fabric['mods/nimbo-copas-1.0.0.jar'], {
   filter: (f) => f.name.startsWith('assets/copas/') && /\.(ogg|png)$/.test(f.name),
});
const spec = { ...defaultEntity('Nimbo', grid.size), namespace: 'copas', path: 'nimbo' };
const {
   assets: rp,
   behavior: bp,
   identifier,
   archive,
} = bedrockPacks('entity', spec, release.version, 1);
rp['pack_icon.png'] = bp['pack_icon.png'] = media['assets/copas/icon.png'];
const manifest = z
   .object({
      format_version: z.number(),
      header: z.record(z.string(), z.unknown()),
      modules: z.array(z.unknown()),
      dependencies: z.array(z.unknown()),
   })
   .parse(JSON.parse(strFromU8(bp['manifest.json'])));
manifest.modules.push({
   type: 'script',
   language: 'javascript',
   entry: 'scripts/main.js',
   version: [1, 0, 1],
   uuid: 'f03f56e1-20b7-46ec-8e17-c7af49956808',
});
manifest.dependencies.push({
   module_name: '@minecraft/server',
   version: release.modules['@minecraft/server'],
});
bp['manifest.json'] = json(manifest);
bp['scripts/main.js'] = Buffer.from(
   transformSync(readFileSync(join(import.meta.dirname, 'main.ts'), 'utf8'), {
      loader: 'ts',
      format: 'esm',
      target: 'es2020',
   }).code
);
bp['entities/nimbo.json'] = json({
   format_version: release.version,
   'minecraft:entity': {
      description: {
         identifier,
         is_spawnable: false,
         is_summonable: true,
         properties: {
            'copas:pose': { type: 'int', range: [0, 4], default: 0, client_sync: true },
         },
      },
      components: {
         'minecraft:type_family': { family: ['nimbo', 'mob'] },
         'minecraft:health': { value: 20, max: 20 },
         'minecraft:collision_box': { width: 0.98, height: 1.55 },
         'minecraft:physics': {},
         'minecraft:pushable_by_block': {},
         'minecraft:knockback_resistance': { value: 1 },
         'minecraft:nameable': {},
         'minecraft:persistent': {},
         'minecraft:movement': { value: 0 },
         'minecraft:behavior.float': { priority: 1 },
         'minecraft:breathable': { total_supply: 15, suffocate_time: 0 },
      },
      component_groups: {
         'copas:celebrating': {
            'minecraft:damage_sensor': { triggers: [{ cause: 'all', deals_damage: 'no' }] },
         },
      },
      events: { 'copas:victoria': { add: { component_groups: ['copas:celebrating'] } } },
   },
});
const actions = ['reposo', 'tiro', 'cura', 'risa', 'nube', 'pasos'];
const aliases: Record<string, string> = {};
const animations: Record<string, object> = {},
   states: Record<string, object> = {};
const pose = "q.property('copas:pose')";
for (const id of actions) {
   const clip = family.animations?.find((c) => c.id === id);
   if (!clip?.eventIds?.[0]) throw Error('Missing workshop clip ' + id);
   const trigger = id === 'reposo' ? 'idle' : id === 'pasos' ? 'walk' : 'hurt';
   const motion = gameMotion(family, {}, structure, grid, [
      { trigger, eventId: clip.eventIds[0], animationId: id },
   ]);
   mesh.motion = motion;
   aliases[id] = 'animation.copas.nimbo.' + id;
   animations[aliases[id]] = bedrockAnimation(motion.clips[0], motion);
   states[id] = {
      animations: [id],
      blend_transition: 0.075,
      transitions: actions.flatMap((target, i) =>
         target === id
            ? []
            : [
                 {
                    [target]:
                       i === 5
                          ? pose + ' == 0 && q.is_moving'
                          : i === 0
                            ? pose + ' == 0 && !q.is_moving'
                            : pose + ' == ' + i,
                 },
              ]
      ),
   };
}
const geometry = 'geometry.copas.nimbo',
   controller = 'controller.animation.copas.nimbo';
rp['models/entity/nimbo.geo.json'] = bedrockGeometry(geometry, mesh);
rp['textures/entity/nimbo.png'] = mesh.png;
rp['animations/nimbo.animation.json'] = json({ format_version: '1.8.0', animations });
rp['animation_controllers/nimbo.json'] = json({
   format_version: '1.10.0',
   animation_controllers: { [controller]: { initial_state: 'reposo', states } },
});
rp['entity/nimbo.entity.json'] = json({
   format_version: '1.10.0',
   'minecraft:client_entity': {
      description: {
         identifier,
         materials: { default: 'entity_alphatest' },
         textures: { default: 'textures/entity/nimbo' },
         geometry: { default: geometry },
         animations: { ...aliases, encounter: controller },
         scripts: { animate: ['encounter'] },
         render_controllers: ['controller.render.default'],
      },
   },
});

const definitions: Record<string, object> = {};
for (const name of ['mugido', 'tension', 'disparo', 'latido', 'risas', 'vapor']) {
   const path = 'sounds/copas/' + name;
   rp[path + '.ogg'] = media['assets/copas/sounds/' + name + '.ogg'];
   definitions['copas.' + name] = { category: 'hostile', sounds: [path], max_distance: 36 };
}
rp['sounds/sound_definitions.json'] = json({
   format_version: '1.14.0',
   sound_definitions: definitions,
});
for (const [name, count, radius, speed] of [
   ['chispa', 5, 0.42, 0.38],
   ['brillo', 8, 0.63, 0.65],
   ['leche', 23, 0.35, 1.85],
   ['corazon', 12, 0.56, 0.6],
] as const) {
   const texture = 'textures/particle/copas_' + name;
   const bytes = media['assets/copas/textures/particle/' + name + '.png'];
   rp[texture + '.png'] = bytes;
   const { width, height } = PNG.sync.read(Buffer.from(bytes));
   rp['particles/' + name + '.json'] = json({
      format_version: '1.10.0',
      particle_effect: {
         description: {
            identifier: 'copas:' + name,
            basic_render_parameters: { material: 'particles_alpha', texture },
         },
         components: {
            'minecraft:emitter_rate_instant': { num_particles: count },
            'minecraft:emitter_lifetime_once': { active_time: 0.1 },
            'minecraft:emitter_shape_disc': {
               radius,
               plane_normal: 'y',
               surface_only: true,
               direction: 'outwards',
            },
            'minecraft:particle_lifetime_expression': {
               max_lifetime: '0.45 + variable.particle_random_1 * 0.45',
            },
            'minecraft:particle_initial_speed': speed,
            'minecraft:particle_motion_dynamic': {
               linear_acceleration: [0, 1.7, 0],
               linear_drag_coefficient: 1.4,
            },
            'minecraft:particle_appearance_billboard': {
               size: [0.095, 0.095],
               facing_camera_mode: 'lookat_xyz',
               uv: {
                  texture_width: width,
                  texture_height: height,
                  uv: [0, 0],
                  uv_size: [width, height],
               },
            },
         },
      },
   });
}

const milk = 'leche_de_nimbo',
   egg = 'huevo_de_nimbo';
const atlas: Record<string, object> = {};
for (const item of [milk, egg]) {
   const id = 'copas:' + item,
      icon = 'copas_' + item,
      path = 'textures/items/' + icon;
   rp[path + '.png'] = media['assets/copas/textures/item/' + item + '.png'];
   atlas[icon] = { textures: path };
   bp['items/' + item + '.json'] = json({
      format_version: release.version,
      'minecraft:item': {
         description: { identifier: id, menu_category: { category: 'items' } },
         components: {
            'minecraft:icon': { textures: { default: icon } },
            'minecraft:display_name': { value: 'item.' + id + '.name' },
            'minecraft:max_stack_size': item === egg ? 64 : 1,
            ...(item === egg
               ? { 'minecraft:entity_placer': { entity: identifier } }
               : {
                    'minecraft:food': {
                       nutrition: 0,
                       saturation_modifier: 0,
                       can_always_eat: true,
                       using_converts_to: 'minecraft:bucket',
                    },
                    'minecraft:use_modifiers': { use_duration: 1.6, movement_modifier: 0.35 },
                    'minecraft:use_animation': 'drink',
                 }),
         },
      },
   });
}
rp['textures/item_texture.json'] = json({
   resource_pack_name: 'copas',
   texture_name: 'atlas.items',
   texture_data: atlas,
});
bp['recipes/huevo_de_nimbo.json'] = json({
   format_version: '1.21.80',
   'minecraft:recipe_shapeless': {
      description: { identifier: 'copas:huevo_de_nimbo' },
      tags: ['crafting_table'],
      unlock: [{ item: 'copas:' + milk }],
      ingredients: [{ item: 'copas:' + milk }],
      result: { item: 'copas:' + egg, count: 1 },
   },
});
for (const locale of ['es_ES', 'es_MX', 'en_US']) {
   const english = locale === 'en_US';
   rp['texts/' + locale + '.lang'] = Buffer.from(
      'entity.copas:nimbo.name=Nimbo\nitem.copas:leche_de_nimbo.name=' +
         (english ? 'Nimbo milk bucket' : 'Cubeta de leche de Nimbo') +
         '\nitem.copas:huevo_de_nimbo.name=' +
         (english ? 'Nimbo spawn egg' : 'Huevo de Nimbo') +
         '\n'
   );
}
for (const [path, bytes] of Object.entries({ ...bp, ...rp }))
   if (!bytes?.length) throw Error('Missing asset ' + path);
writeFileSync(join(root, 'nimbo-bedrock-' + release.version + '.mcaddon'), archive());
