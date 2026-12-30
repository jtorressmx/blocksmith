import { z } from 'zod';

import { localId } from './animation-schema.ts';

const id = localId;
const ids = z.array(id).min(1).max(32);
const name = z.string().trim().min(1).max(80);
const named = { id, name: name.optional() };
const scope = { variantIds: ids.optional(), stateIds: ids.optional() };
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const unit = z.number().min(0).max(1);
const scalar = z.number().min(0).max(8);
const duration = z.int().min(1).max(30000);
const delay = z.int().min(0).max(30000);
const coord = z.number().min(-512).max(512);
const vector = z.tuple([coord, coord, coord]);
const length = z.number().positive().max(128);
const curve = z.enum(['step', 'linear', 'smooth', 'easeIn', 'easeOut', 'easeInOut']);
export const visualAssetId = z.string().regex(/^[a-f0-9]{64}$/);
export const textureSource = z.strictObject({
   edition: z.literal('java'),
   version: z.string().regex(/^[\w.-]{1,80}$/),
   key: z.string().regex(/^particle\/[a-z0-9_-]{1,100}$/),
});
const texture = z
   .strictObject({
      ...named,
      assetId: visualAssetId.optional(),
      local: textureSource.optional(),
      rows: z.array(z.string().min(1).max(32)).min(1).max(32).optional(),
      palette: z.record(z.string().regex(/^[a-zA-Z0-9]$/), color).optional(),
   })
   .describe(
      'Either pixel rows with palette and . for transparent, or an imported assetId. Include local for installed references.'
   );
const origin = z
   .strictObject({
      partId: id.optional(),
      anchorId: id.optional(),
      position: vector.optional(),
      offset: vector.optional(),
   })
   .describe(
      'Rest pixels. Center by default, part pivot or anchor when bound. Position replaces the default point, offset is relative.'
   );
const evolution = {
   color: color.optional(),
   endColor: color.optional(),
   opacity: unit.optional(),
   endOpacity: unit.optional(),
   intensity: scalar.optional(),
   endIntensity: scalar.optional(),
   fadeInMs: delay.optional(),
   fadeOutMs: delay.optional(),
   easing: curve.optional(),
};
const particle = z
   .strictObject({
      ...named,
      ...evolution,
      shape: z.enum(['pixel', 'square', 'cube', 'shard', 'spark', 'sprite']).optional(),
      colors: z.array(color).min(1).max(16).optional(),
      textureIds: z.array(id).min(1).max(16).optional().describe('Ordered pixel sprite frames.'),
      frameMs: z.int().min(32).max(4000).optional(),
      size: length.optional(),
      endSize: length.or(z.literal(0)).optional(),
      scale: vector.optional(),
      orientation: z.enum(['camera', 'xy', 'xz', 'yz']).optional(),
      rotation: coord.optional(),
      spin: z.number().min(-1440).max(1440).optional(),
      lifeMs: duration.max(5000).optional(),
      variation: unit.max(0.9).optional(),
      velocity: vector.optional(),
      acceleration: vector.optional(),
      gravity: coord.optional(),
      drag: scalar.optional(),
      spread: length.optional(),
      noise: scalar.optional(),
      attractor: vector.optional(),
      attraction: scalar.optional(),
      orbitHz: z.number().min(-4).max(4).optional(),
   })
   .describe(
      'Pixel units per second, degrees, positive gravity pulls down. Variation shortens life. Attraction target is relative to origin. Default life 600 ms.'
   );
const emitter = z
   .strictObject({
      ...named,
      origin: origin.optional(),
      particleId: id,
      shape: z
         .enum(['point', 'line', 'box', 'plane', 'sphere', 'disk', 'ring', 'cone', 'surface'])
         .optional(),
      extent: vector.optional(),
      radius: length.optional(),
      space: z.enum(['local', 'detached']).optional(),
      rate: z.number().min(0.1).max(80).optional(),
      count: z.int().min(1).max(128).optional(),
      durationMs: duration.optional(),
      delayMs: delay.optional(),
   })
   .describe(
      'One burst unless rate in bursts/second. Line follows extent, plane uses XZ, cone faces +Y. Surface requires partId. Local follows pose, detached freezes birth transform.'
   );
const shine = {
   ...evolution,
   pulseHz: z.number().positive().max(2).optional(),
   minimum: unit.optional(),
   glow: length.optional(),
   lightRadius: length.optional(),
   waveMs: delay.optional(),
};
const material = z
   .strictObject({
      ...named,
      ...scope,
      ...shine,
      regions: z
         .array(
            z.strictObject({
               partId: id.optional(),
               symbols: z.string().min(1).max(64).optional(),
               at: vector.optional(),
               size: vector.optional(),
               faces: z
                  .array(z.enum(['-x', '+x', '-y', '+y', '-z', '+z']))
                  .min(1)
                  .max(6)
                  .optional(),
            })
         )
         .min(1)
         .max(16),
   })
   .describe(
      'Union of surface masks. Fields within each intersect. Independent additive emission, optional halo and approximate nearby light.'
   );
const light = z.strictObject({ ...named, ...shine, origin: origin.optional() });
const trail = z.strictObject({
   ...named,
   ...evolution,
   origin,
   mode: z.enum(['segments', 'pixels']).optional(),
   width: length.optional(),
   length: length.optional(),
   historyMs: duration.max(2000).optional(),
   samples: z.int().min(2).max(64).optional(),
});
const component = z.strictObject({
   kind: z.enum(['emitter', 'material', 'trail', 'light', 'effect']),
   id,
   delayMs: delay.optional(),
   durationMs: duration.optional(),
   intensity: scalar.optional(),
   origin: origin.optional(),
});
const effect = z
   .strictObject({
      ...named,
      ...scope,
      name,
      description: z.string().max(500).optional(),
      purpose: z.string().max(500).optional(),
      category: name.optional(),
      durationMs: duration.min(50),
      mode: z.enum(['once', 'loop']).optional(),
      seed: z.uint32().optional(),
      components: z.array(component).min(1).max(24),
   })
   .describe(
      'Reusable composition. Child times are relative. A single emitter needs just one component.'
   );
const link = z
   .strictObject({
      id,
      ...scope,
      effectId: id,
      trigger: z.union([
         z.strictObject({ eventId: id }),
         z.strictObject({ stateId: id }),
         z.strictObject({ animationId: id, markerId: id }),
         z.strictObject({ animationId: id, phase: z.enum(['start', 'end']) }),
         z.strictObject({ animationId: id, timeMs: z.int().min(0).max(300000) }),
      ]),
      origin: origin.optional(),
      transition: z.enum(['stop', 'fade', 'finish']).optional(),
   })
   .describe(
      'Prefer stable marker IDs shared with audio. State loops persist across clip transitions. Outgoing cues stop by default, fade over 250 ms or finish their current cycle.'
   );
export const visuals = z.strictObject({
   textures: z.array(texture).max(32).optional(),
   particles: z.array(particle).max(64).optional(),
   emitters: z.array(emitter).max(64).optional(),
   materials: z.array(material).max(32).optional(),
   lights: z.array(light).max(16).optional(),
   trails: z.array(trail).max(32).optional(),
   effects: z.array(effect).max(64).optional(),
   links: z.array(link).max(128).optional(),
});
const changes = z.strictObject({
   textures: z
      .array(texture.partial().required({ id: true }))
      .max(32)
      .optional(),
   particles: z
      .array(particle.partial().required({ id: true }))
      .max(64)
      .optional(),
   emitters: z
      .array(emitter.partial().required({ id: true }))
      .max(64)
      .optional(),
   materials: z
      .array(material.partial().required({ id: true }))
      .max(32)
      .optional(),
   lights: z
      .array(light.partial().required({ id: true }))
      .max(16)
      .optional(),
   trails: z
      .array(trail.partial().required({ id: true }))
      .max(32)
      .optional(),
   effects: z
      .array(effect.partial().required({ id: true }))
      .max(64)
      .optional(),
   links: z
      .array(link.partial().required({ id: true }))
      .max(128)
      .optional(),
});
export const visualEdit = z.strictObject({
   upsert: changes.optional(),
   remove: z.partialRecord(visuals.keyof(), ids).optional(),
});
export type Visuals = z.infer<typeof visuals>;
export type VisualEdit = z.infer<typeof visualEdit>;
export type VisualOrigin = z.infer<typeof origin>;
export type Effect = z.infer<typeof effect>;
export type VisualLink = z.infer<typeof link>;
export type Particle = z.infer<typeof particle>;
export type Emitter = z.infer<typeof emitter>;
export type Material = z.infer<typeof material>;
export type Trail = z.infer<typeof trail>;
export type Texture = z.infer<typeof texture>;
export type Sprite = { width: number; height: number; rgba: Uint8Array };
