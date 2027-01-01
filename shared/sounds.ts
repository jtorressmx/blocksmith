export const effects = {
   rain: 'weather.rain',
   thunder: 'entity.lightning_bolt.thunder',
   water: 'block.water.ambient',
   lava: 'block.lava.ambient',
   fire: 'block.fire.ambient',
   campfire: 'block.campfire.crackle',
   furnace: 'block.furnace.fire_crackle',
   portal: 'block.portal.ambient',
   underwater: 'ambient.underwater.loop',
   enterWater: 'ambient.underwater.enter',
   leaveWater: 'ambient.underwater.exit',
   wade: 'entity.player.swim',
} as const;

export type SoundEvent = (typeof effects)[keyof typeof effects] | `block.${string}.step`;

export type InteractionEvent =
   | `block.${string}.${string}`
   | `entity.${string}.ambient`
   | `entity.${'item_frame' | 'glow_item_frame'}.${'rotate_item' | 'add_item' | 'remove_item'}`;
