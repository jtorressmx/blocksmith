import { PNG } from 'pngjs';

import { type Side, sides } from '../../../shared/faces.ts';
import type { EntitySpec } from '../../../shared/mod-rules.ts';
import { bedrockGoals, bedrockLoot, lifeStages } from './bedrock-animal.ts';
import { bedrockMotion, bedrockSignals } from './bedrock-motion.ts';
import { bedrockPacks } from './bedrock-pack.ts';
import type { EntityMesh } from './entity-mesh.ts';
import type { GameMotion } from './entity-motion.ts';
import { animalTest, json } from './pack.ts';

const faceSource: Record<Side, Side> = {
   north: 'south',
   south: 'north',
   east: 'west',
   west: 'east',
   up: 'up',
   down: 'down',
};

/** Turn the workshop's +Z front toward Bedrock's -Z front. Bedrock reverses the model
 * X axis and both UV axes of the horizontal faces, cancelling those parts of the half turn.
 * @param identifier Geometry key referenced by the client entity.
 * @param mesh Rest cuboids and native per-face atlas rectangles in workshop pixels.
 * @returns A static root or a hierarchy of pivoted bones using the same six UV mappings per cube.
 */
export function bedrockGeometry(identifier: string, mesh: EntityMesh): Buffer {
   const [width, height, depth] = mesh.size;
   const cubes: {
      origin: number[];
      size: number[];
      uv: Partial<Record<Side, { uv: number[]; uv_size: number[] }>>;
   }[] = [];
   for (const {
      at: [x, y, z],
      size,
      faces,
   } of mesh.boxes) {
      const uv: Partial<Record<Side, { uv: number[]; uv_size: number[] }>> = {};
      for (const side of sides) {
         const face = faces[faceSource[side]];
         uv[side] = { uv: [face.u, face.v], uv_size: [face.width, face.height] };
      }
      cubes.push({ origin: [x - width / 2, y, depth / 2 - z - size[2]], size, uv });
   }
   return json({
      format_version: '1.12.0',
      'minecraft:geometry': [
         {
            description: {
               identifier,
               texture_width: mesh.atlas,
               texture_height: mesh.atlas,
               visible_bounds_width: Math.ceil(Math.hypot(width, depth) / 16),
               visible_bounds_height: Math.ceil(height / 16),
               visible_bounds_offset: [0, height / 32, 0],
            },
            bones: mesh.motion
               ? mesh.motion.joints.map(({ id, parent, pivot: [x, y, z], boxes }, index) => {
                    const parentName =
                       parent > 0 ? 'part_' + mesh.motion?.joints[parent].id : 'root';
                    return {
                       name: index ? 'part_' + id : 'root',
                       parent: index ? parentName : undefined,
                       pivot: index ? [x - width / 2, y, depth / 2 - z] : [0, 0, 0],
                       cubes: boxes.length ? boxes.map((box) => cubes[box]) : undefined,
                    };
                 })
               : [{ name: 'root', pivot: [0, 0, 0], cubes }],
         },
      ],
   });
}

/** Choose spawn egg colors from the most common opaque texels, excluding empty atlas space.
 * @param png Native RGBA atlas with at least one painted face.
 * @returns The two dominant colors, using a white overlay for monochrome models.
 */
function eggColors(png: Uint8Array) {
   const { data } = PNG.sync.read(Buffer.from(png));
   const palette = new Map<number, number>();
   for (let pixel = 0; pixel < data.length; pixel += 4) {
      if (!data[pixel + 3]) continue;
      const color = data.readUIntBE(pixel, 3);
      palette.set(color, (palette.get(color) ?? 0) + 1);
   }
   const [base, overlay] = [...palette].sort((a, b) => b[1] - a[1]);
   return {
      base_color: '#' + base[0].toString(16).padStart(6, '0'),
      overlay_color: overlay ? '#' + overlay[0].toString(16).padStart(6, '0') : '#ffffff',
   };
}

/** Register a passive creature without attack goals or automatic world spawning.
 * @param identifier Namespaced entity ID shared with the client.
 * @param spec Validated collision dimensions, attributes and optional goals.
 * @param version Supported behavior format for the selected engine.
 * @param loot Relative path for the adult death drops.
 * @param motion Optional programs using synchronized action signals.
 * @returns A behavior document usable with /summon and a creative spawn egg.
 */
function entityBehavior(
   identifier: string,
   spec: EntitySpec,
   version: string,
   loot: string,
   motion?: GameMotion
): Buffer {
   const { width, height, health, speed, swim, wander, look } = spec;
   const animal = 'panic' in spec;
   const { properties, events } = bedrockSignals(spec.namespace, motion);
   return json({
      format_version: animal ? '1.21.80' : version,
      'minecraft:entity': {
         description: { identifier, is_spawnable: true, is_summonable: true, properties },
         ...(animal ? lifeStages(identifier, spec, loot, events) : {}),
         components: {
            'minecraft:type_family': { family: [spec.namespace, 'mob'] },
            'minecraft:health': { value: health, max: health },
            'minecraft:collision_box': { width, height },
            'minecraft:physics': {},
            'minecraft:breathable': { total_supply: 15, suffocate_time: 0 },
            'minecraft:nameable': {},
            'minecraft:movement': { value: speed },
            'minecraft:movement.basic': {},
            'minecraft:jump.static': {},
            [animal && spec.paddle ? 'minecraft:navigation.generic' : 'minecraft:navigation.walk']:
               {
                  avoid_damage_blocks: true,
                  avoid_water: !swim,
                  can_swim: swim,
                  can_path_over_water: swim,
               },
            ...(animal
               ? bedrockGoals(spec)
               : {
                    'minecraft:behavior.float': swim ? { priority: 1 } : undefined,
                    'minecraft:behavior.random_stroll': wander ? { priority: 2 } : undefined,
                    'minecraft:behavior.look_at_player': look ? { priority: 3 } : undefined,
                 }),
         },
      },
   });
}

/** Export a passive entity with optional joint animations with optional horizontal tracking of nearby players.
 * @param spec Validated identity, dimensions, movement and behavior settings.
 * @param mesh Resolved static appearance in sixteenth-block units.
 * @param revision Published model revision for upgrading both packs together.
 * @param version Unqualified supported catalog release.
 * @returns An installable .mcaddon linking the entity definition to its visible resources.
 */
export function bedrockEntity(
   spec: EntitySpec,
   mesh: EntityMesh,
   revision: number,
   version: string
): Buffer {
   const { identifier, assets, behavior, archive } = bedrockPacks(
      'entity',
      spec,
      version,
      revision
   );
   const key = spec.namespace + '.' + spec.path;
   const model = 'geometry.' + key;
   const texture = 'textures/entity/' + key;
   const look = 'animation.' + key + '.look';
   if ('panic' in spec)
      behavior['functions/' + spec.namespace + '/test.mcfunction'] = animalTest(spec);
   const loot = 'loot_tables/entities/' + key + '.json';
   if ('panic' in spec && spec.loot.length) behavior[loot] = bedrockLoot(spec);
   behavior['entities/' + key + '.json'] = entityBehavior(
      identifier,
      spec,
      version,
      loot,
      mesh.motion
   );
   assets['models/entity/' + key + '.geo.json'] = bedrockGeometry(model, mesh);
   assets[texture + '.png'] = mesh.png;
   const motion = mesh.motion && bedrockMotion(key, spec.namespace, mesh.motion, assets);
   const animate = [...(spec.look ? ['look'] : []), ...(motion ? ['bs_motion'] : [])];
   assets['entity/' + key + '.entity.json'] = json({
      format_version: '1.10.0',
      'minecraft:client_entity': {
         description: {
            identifier,
            materials: { default: 'entity' },
            textures: { default: texture },
            geometry: { default: model },
            render_controllers: ['controller.render.default'],
            spawn_egg: eggColors(mesh.png),
            animations: animate.length
               ? { ...(spec.look ? { look } : {}), ...motion?.aliases }
               : undefined,
            scripts: animate.length ? { ...motion?.scripts, animate } : undefined,
         },
      },
   });
   if (spec.look) {
      assets['animations/' + key + '.animation.json'] = json({
         format_version: '1.8.0',
         animations: {
            [look]: {
               loop: true,
               bones: { root: { rotation: [0, 'query.target_y_rotation', 0] } },
            },
         },
      });
   }
   return archive();
}
