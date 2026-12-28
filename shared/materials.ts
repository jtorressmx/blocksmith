export const stackProperties = [
   'candles',
   'eggs',
   'flower_amount',
   'layers',
   'pickles',
   'segment_amount',
];
const stack = new RegExp('\\b(?:' + stackProperties.join('|') + ')=([1-9]\\d*)\\b');
const attached = /^(?:minecraft:)?(?:glow_lichen|resin_clump|sculk_vein)\[/;

/**
 * Count placement items for a validated Java block state, independently of occupied cells.
 * @param state Canonical state including its effective properties.
 * @returns Items used at this position, zero for parts placed by a companion cell.
 */
export function quantity(state: string): number {
   if (/\b(?:half=upper|part=head)\b/.test(state)) return 0;
   if (/^(?:minecraft:)?piston_head\[/.test(state)) return 0;
   if (/\btype=double\b/.test(state)) return 2;
   if (attached.test(state))
      return state.match(/\b(?:north|south|east|west|up|down)=true\b/g)?.length ?? 1;
   const count = stack.exec(state);
   return count ? Number(count[1]) : 1;
}
