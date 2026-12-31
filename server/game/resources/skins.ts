import type { Entity } from '../../../shared/types.ts';

export const skins: Record<Entity['id'], string[]> = {
   cow: ['cow/cow_temperate', 'cow/temperate_cow', 'cow/cow'],
   pig: ['pig/pig_temperate', 'pig/temperate_pig', 'pig/pig'],
   chicken: ['chicken/chicken_temperate', 'chicken/temperate_chicken', 'chicken'],
   sheep: ['sheep/sheep'],
   cat: ['cat/cat_tabby', 'cat/tabby'],
   villager: ['villager/villager'],
   armor_stand: ['armorstand/armorstand', 'armorstand/wood'],
   minecart: ['minecart/minecart', 'minecart'],
   bee: ['bee/bee'],
   wolf: ['wolf/wolf', 'wolf/wolf_pale'],
   iron_golem: ['iron_golem/iron_golem', 'iron_golem'],
   snow_golem: ['snow_golem/snow_golem', 'snow_golem'],
   horse: ['horse/horse_brown'],
   goat: ['goat/goat'],
   rabbit: ['rabbit/rabbit_brown', 'rabbit/brown'],
   fox: ['fox/fox'],
};
export const woolLayers = ['sheep/sheep_wool', 'sheep/sheep_fur'];
export const villagerLayer = 'villager/type/plains';
