import { z } from 'zod';

import { blockSpec } from '../../../shared/block-mod.ts';
import { compileFabric } from './fabric-compiler.ts';
import { signatures } from './fabric-runtime.ts';
import { json } from './pack.ts';

const tiers = {
   wood: 'field_8922',
   stone: 'field_8927',
   iron: 'field_8923',
   gold: 'field_8929',
   diamond: 'field_8930',
   netherite: 'field_22033',
};
const tools = {
   sword: 'class_1829',
   pickaxe: 'class_1810',
   axe: 'class_1743',
   shovel: 'class_1821',
   hoe: 'class_1794',
};
export const toolSpec = blockSpec.pick({ path: true, name: true }).extend({
   type: z.enum(['sword', 'pickaxe', 'axe', 'shovel', 'hoe']),
   tier: z.enum(['wood', 'stone', 'iron', 'gold', 'diamond', 'netherite']),
   damage: z
      .int()
      .min(0)
      .max(100)
      .describe('Base damage modifier before the material bonus and player base damage.'),
   speed: z
      .number()
      .min(-3.9)
      .max(10)
      .describe('Attack speed modifier added to the player base of 4.'),
});
type Tool = z.infer<typeof toolSpec>;
export type ToolTier = Tool['tier'];

/** Generate a native tool with the tier's durability, mining rules and repair material.
 * @param namespace Validated registry owner.
 * @param tool Checked item profile and attribute modifiers.
 * @returns Scoped Fabric registration code.
 */
function registration(namespace: string, tool: Tool) {
   const sword = tool.type === 'sword';
   return `{
      var id = class_2960.method_60655("${namespace}", "${tool.path}");
      var tier = class_1834.${tiers[tool.tier]};
      var attributes = ${sword ? 'class_1829.method_57394' : 'class_1766.method_57346'}(tier,${tool.damage},${tool.speed}f);
      var item = new ${tools[tool.type]}(tier,new class_1792$class_1793().method_57348(attributes));
      class_2378.method_10230(class_7923.field_41178,id,item);
      ItemGroupEvents.modifyEntriesEvent(class_7706.${sword ? 'field_40202' : 'field_41060'})
         .register(entries -> entries.method_45421(item));
   }`;
}

/** Compile one initializer for all handheld items and package the selected artwork.
 * @param namespace Shared Fabric identifier.
 * @param items Native item profiles with transparent workshop sprites.
 * @returns Common entrypoint and generated JAR entries.
 */
export async function toolFiles(namespace: string, items: { spec: Tool; png: Buffer }[]) {
   const name = 'Tools_' + namespace;
   const body = items.map(({ spec }) => registration(namespace, spec)).join('\n');
   const source = `package blocksmith.generated;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.itemgroup.v1.ItemGroupEvents;
import net.minecraft.*;
public final class ${name} implements ModInitializer {
   /** Register native weapons and mining tools. No inputs or return value. */
   @Override public void onInitialize() { ${body} }
}`;
   const declarations: Record<string, string> = {
      class_1935: 'interface class_1935 {}',
      class_1832: 'interface class_1832 {}',
      class_1834: `class class_1834 implements class_1832 { public static class_1834 ${Object.values(tiers).join(',')}; }`,
      class_1792$class_1793:
         'class class_1792$class_1793 { public native class_1792$class_1793 method_57348(class_9285 attributes); }',
      class_9285: 'class class_9285 {}',
      class_1766:
         'class class_1766 { public static native class_9285 method_57346(class_1832 tier,float damage,float speed); }',
      class_7706: 'class class_7706 { public static class_5321 field_40202,field_41060; }',
      class_5321: 'class class_5321 {}',
   };
   for (const type of Object.values(tools))
      declarations[type] = `class ${type} implements class_1935 {
         public ${type}(class_1832 tier,class_1792$class_1793 settings) {}
         ${type === tools.sword ? 'public static native class_9285 method_57394(class_1832 tier,int damage,float speed);' : ''}
      }`;
   const files = await compileFabric({ [name]: source }, declarations, signatures);
   const assets = 'assets/' + namespace + '/';
   const tags = new Map<string, string[]>();
   for (const { spec, png } of items) {
      files[assets + 'textures/item/' + spec.path + '.png'] = png;
      files[assets + 'models/item/' + spec.path + '.json'] = json({
         parent: 'minecraft:item/handheld',
         textures: { layer0: namespace + ':item/' + spec.path },
      });
      const ids = tags.get(spec.type) ?? [];
      ids.push(namespace + ':' + spec.path);
      tags.set(spec.type, ids);
   }
   for (const [type, values] of tags)
      files['data/minecraft/tags/item/' + type + 's.json'] = json({ replace: false, values });
   return { files, main: 'blocksmith.generated.' + name };
}
