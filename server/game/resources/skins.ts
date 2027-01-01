import type { Mob } from '../../../shared/types.ts';

export const skins: Record<Mob['id'], string[]> = {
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

export const heads = new Map([
   ['skeleton', 'skeleton/skeleton'],
   ['wither_skeleton', 'skeleton/wither_skeleton'],
   ['zombie', 'zombie/zombie'],
   ['creeper', 'creeper/creeper'],
   ['player', 'player/wide/steve'],
   ['piglin', 'piglin/piglin'],
   ['dragon', 'enderdragon/dragon'],
]);
export const copper = [
   'copper_golem',
   'copper_golem_exposed',
   'copper_golem_weathered',
   'copper_golem_oxidized',
].map((name) => 'copper_golem/' + name);
export const pottery = ['decorated_pot/decorated_pot_base', 'decorated_pot/decorated_pot_side'];
