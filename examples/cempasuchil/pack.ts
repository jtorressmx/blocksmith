import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { transformSync } from 'esbuild';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { PNG } from 'pngjs';
import { z } from 'zod';

import { checkDesign, selectModel, storedFamily } from '../../server/core/workshop/model-schema.ts';
import { bedrockGeometry } from '../../server/game/mods/bedrock-entity.ts';
import { bedrockAnimation } from '../../server/game/mods/bedrock-motion.ts';
import { bedrockPacks } from '../../server/game/mods/bedrock-pack.ts';
import { entityMesh } from '../../server/game/mods/entity-mesh.ts';
import { gameMotion } from '../../server/game/mods/entity-motion.ts';
import { json } from '../../server/game/mods/pack.ts';
import { bedrock1_26_70 as release } from '../../shared/mod-releases.ts';
import { defaultEntity } from '../../shared/mod-rules.ts';

/** Read a local workshop archive and validate its painted design.
 * @param name File stem relative to this example.
 * @returns Family, parts, painting and textured entity mesh.
 */
function workshop(name: string) {
   const files = unzipSync(readFileSync(join(import.meta.dirname, name + '.bsmodel')));
   const { family } = z
      .object({ family: storedFamily })
      .parse(JSON.parse(strFromU8(files['project.json'])));
   const { structure, design } = selectModel(family),
      grid = checkDesign(design);
   if (!grid.cuboids || !('cuboids' in design)) throw Error('Expected textured cuboids');
   return {
      family,
      structure,
      grid,
      design,
      mesh: entityMesh(grid.size, grid.cuboids, grid.palette),
   };
}

/** Rasterize workshop face pixels into an opaque or cutout game texture.
 * @param rows Pixel keys in image order, period for transparent.
 * @param palette Hex colors by key.
 * @param scale Integer replication for the pack icon.
 * @returns PNG bytes.
 */
function sprite(rows: string[], palette: Record<string, string>, scale = 1) {
   const width = rows[0].length * scale,
      height = rows.length * scale,
      png = new PNG({ width, height });
   for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
         const key = rows[Math.floor(y / scale)][Math.floor(x / scale)];
         if (key === '.') continue;
         if (!palette[key]) throw Error('Missing color ' + key);
         png.data.writeUInt32BE(parseInt(palette[key].slice(1) + 'ff', 16), (y * width + x) * 4);
      }
   return PNG.sync.write(png);
}

const source = workshop('monarca');
const spec = { ...defaultEntity('Monarca', source.grid.size), namespace: 'flor', path: 'monarca' };
const { assets: rp, behavior: bp, identifier } = bedrockPacks('entity', spec, release.version, 1);
const manifest = z
   .object({
      header: z.object({ uuid: z.uuid(), version: z.array(z.number()) }).passthrough(),
      modules: z.array(z.unknown()),
      dependencies: z.array(z.unknown()).optional(),
   })
   .passthrough();
const behavior = manifest.parse(JSON.parse(strFromU8(bp['manifest.json'])));
behavior.modules.push({
   type: 'script',
   language: 'javascript',
   uuid: '9984172a-fcaf-45ac-917a-fc198cdc810c',
   entry: 'scripts/main.js',
   version: [1, 0, 1],
});
behavior.dependencies?.push({
   module_name: '@minecraft/server',
   version: release.modules['@minecraft/server'],
});
bp['manifest.json'] = json(behavior);
bp['scripts/main.js'] = Buffer.from(
   transformSync(readFileSync(join(import.meta.dirname, 'main.ts'), 'utf8'), {
      loader: 'ts',
      format: 'esm',
      target: 'es2020',
   }).code
);

bp['entities/monarca.json'] = json({
   format_version: release.version,
   'minecraft:entity': {
      description: { identifier, is_spawnable: true, is_summonable: true },
      components: {
         'minecraft:type_family': { family: ['monarca', 'mob'] },
         'minecraft:physics': { has_gravity: false, has_collision: true },
         'minecraft:health': { value: 3, max: 3 },
         'minecraft:collision_box': { width: 1.03, height: 0.72 },
         'minecraft:pushable_by_block': {},
         'minecraft:can_fly': {},
         'minecraft:despawn': { despawn_from_distance: { min_distance: 42, max_distance: 52 } },
      },
   },
});
const motion = gameMotion(source.family, {}, source.structure, source.grid, [
   { trigger: 'idle', eventId: 'vuelo', animationId: 'aleteo' },
]);
source.mesh.motion = motion;
rp['models/entity/monarca.geo.json'] = bedrockGeometry('geometry.flor.monarca', source.mesh);
rp['textures/entity/monarca.png'] = source.mesh.png;
rp['animations/monarca.animation.json'] = json({
   format_version: '1.8.0',
   animations: { 'animation.flor.aleteo': bedrockAnimation(motion.clips[0], motion) },
});
rp['entity/monarca.entity.json'] = json({
   format_version: '1.10.0',
   'minecraft:client_entity': {
      description: {
         identifier,
         materials: { default: 'entity_alphatest' },
         textures: { default: 'textures/entity/monarca' },
         geometry: { default: 'geometry.flor.monarca' },
         animations: { aleteo: 'animation.flor.aleteo' },
         scripts: { animate: ['aleteo'] },
         render_controllers: ['controller.render.default'],
         spawn_egg: { base_color: '#241837', overlay_color: '#ff9427' },
      },
   },
});

const wand = workshop('lanzapolen').design;
const icon = Array.from({ length: 16 }, () => Array<string>(16).fill('.'));
for (const {
   at: [x, y],
   faces,
} of wand.cuboids ?? []) {
   const pixels = faces?.south?.[0];
   if (!pixels) throw Error('Missing wand face');
   icon[15 - y].splice(x, pixels.length, ...pixels);
}
rp['textures/items/sol.png'] = sprite(
   icon.map((row) => row.join('')),
   wand.palette
);
rp['textures/item_texture.json'] = json({
   resource_pack_name: 'flor',
   texture_name: 'atlas.items',
   texture_data: { flor_sol: { textures: 'textures/items/sol' } },
});
bp['items/lanzapolen.json'] = json({
   format_version: release.version,
   'minecraft:item': {
      description: { identifier: 'flor:lanzapolen', menu_category: { category: 'equipment' } },
      components: {
         'minecraft:display_name': { value: 'Sol de ámbar · Lanzapolen' },
         'minecraft:icon': { textures: { default: 'flor_sol' } },
         'minecraft:max_stack_size': 1,
         'minecraft:hand_equipped': true,
         'minecraft:interact_button': 'Disparar',
         'minecraft:cooldown': { category: 'polen', duration: 0.3 },
         'flor:disparo': {},
      },
   },
});
bp['entities/polen.json'] = json({
   format_version: release.version,
   'minecraft:entity': {
      description: {
         identifier: 'flor:polen',
         is_spawnable: false,
         is_summonable: true,
         spawn_category: 'misc',
      },
      components: {
         'minecraft:type_family': { family: ['projectile', 'polen'] },
         'minecraft:collision_box': { width: 0.34, height: 0.34 },
         'minecraft:physics': {},
         'minecraft:projectile': {
            power: 1.15,
            gravity: 0.002,
            inertia: 1,
            anchor: 'eye_height',
            offset: [0, 0, 0],
            on_hit: {
               impact_damage: { damage: { min: 6, max: 6 }, filter: 'monarca', knockback: false },
            },
         },
         'minecraft:timer': {
            time: { min: 2.5, max: 2.5 },
            looping: false,
            time_down_event: { event: 'flor:fin', target: 'self' },
         },
      },
      component_groups: { 'flor:fin': { 'minecraft:instant_despawn': {} } },
      events: { 'flor:fin': { add: { component_groups: ['flor:fin'] } } },
   },
});
const yellow = { g: '#ffb30a', h: '#ffdf10', j: '#ffef47', w: '#fffeb0' };
rp['textures/entity/polen.png'] = sprite(
   Array.from({ length: 32 }, (_, y) =>
      Array.from({ length: 32 }, (_, x) => 'gjhhjhwh'[(x + 3 * y) % 8]).join('')
   ),
   yellow
);
rp['models/entity/polen.geo.json'] = json({
   format_version: '1.12.0',
   'minecraft:geometry': [
      {
         description: {
            identifier: 'geometry.flor.polen',
            texture_width: 32,
            texture_height: 32,
            visible_bounds_width: 1,
            visible_bounds_height: 1,
            visible_bounds_offset: [0, 0.2, 0],
         },
         bones: [
            {
               name: 'root',
               pivot: [0, 3, 0],
               cubes: [
                  { origin: [-2, 1, -2], size: [4, 4, 4], uv: [0, 0] },
                  ...[0, 1, 2].flatMap((axis) =>
                     [-1, 1].map((side) => ({
                        origin: [0, 1, 2].map(
                           (i) => (i === 1 ? 3 : 0) + (i !== axis ? -1.5 : side === 1 ? 2 : -3)
                        ),
                        size: [0, 1, 2].map((i) => (i === axis ? 1 : 3)),
                        uv: [0, 8],
                     }))
                  ),
               ],
            },
         ],
      },
   ],
});
rp['entity/polen.entity.json'] = json({
   format_version: '1.10.0',
   'minecraft:client_entity': {
      description: {
         identifier: 'flor:polen',
         materials: { default: 'entity_alphatest' },
         textures: { default: 'textures/entity/polen' },
         geometry: { default: 'geometry.flor.polen' },
         render_controllers: ['controller.render.default'],
      },
   },
});
rp['textures/particle/oro.png'] = sprite(
   ['..hh..', '.hwwh.', 'hwjjwh', 'hwjjwh', '.hwwh.', '..hh..'],
   yellow
);
for (const trail of [true, false]) {
   const name = trail ? 'cola' : 'destello';
   rp['particles/' + name + '.json'] = json({
      format_version: '1.10.0',
      particle_effect: {
         description: {
            identifier: 'flor:' + name,
            basic_render_parameters: {
               material: 'particles_alpha',
               texture: 'textures/particle/oro',
            },
         },
         components: {
            'minecraft:emitter_rate_instant': { num_particles: trail ? 3 : 18 },
            'minecraft:emitter_lifetime_once': { active_time: 0.05 },
            'minecraft:emitter_shape_sphere': { radius: 0.09, direction: 'outwards' },
            'minecraft:particle_lifetime_expression': { max_lifetime: trail ? 0.24 : 0.52 },
            'minecraft:particle_initial_speed': trail ? 0.36 : 3.4,
            'minecraft:particle_motion_dynamic': {
               linear_acceleration: [0, -2, 0],
               linear_drag_coefficient: 1.1,
            },
            'minecraft:particle_appearance_billboard': {
               size: [0.09, 0.09],
               facing_camera_mode: 'lookat_xyz',
               uv: { texture_width: 6, texture_height: 6, uv: [0, 0], uv_size: [6, 6] },
            },
         },
      },
   });
}
const grass = workshop('pasto-de-cempasuchil').design;
const faces = grass.cuboids?.[0].faces;
if (!faces?.up || !faces.sides) throw Error('Missing marigold texture');
rp['textures/blocks/hay_block_top.png'] = sprite(faces.up, grass.palette);
rp['textures/blocks/hay_block_side.png'] = sprite(faces.sides, grass.palette);
rp['pack_icon.png'] = bp['pack_icon.png'] = sprite(faces.up, grass.palette, 8);
rp['biomes/plains.client_biome.json'] = json({
   format_version: '1.21.120',
   'minecraft:client_biome': {
      description: { identifier: 'minecraft:plains' },
      components: {
         'minecraft:water_appearance': { surface_color: '#FFDA12', surface_opacity: 0.84 },
         'minecraft:fog_appearance': { fog_identifier: 'minecraft:fog_plains' },
         'minecraft:grass_appearance': { color: '#95ac45' },
         'minecraft:foliage_appearance': { color: '#628c43' },
      },
   },
});

/** Activate the paired packs inside a new archive, with no dependency on installed global resources.
 * @param world Clean MCP world bytes.
 * @returns Standalone Bedrock world.
 */
export function playable(world: Buffer) {
   const files: Record<string, Uint8Array> = unzipSync(world);
   files['world_icon.jpeg'] = readFileSync(join(import.meta.dirname, 'bosque.jpg'));
   for (const [key, entries] of [
      ['behavior', bp],
      ['resource', rp],
   ] as const) {
      const { header } = manifest.parse(JSON.parse(strFromU8(entries['manifest.json'])));
      files['world_' + key + '_packs.json'] = json([
         { pack_id: header.uuid, version: header.version },
      ]);
      for (const [path, bytes] of Object.entries(entries))
         files[key + '_packs/flor/' + path] = bytes;
   }
   return Buffer.from(zipSync(files, { level: 5 }));
}
