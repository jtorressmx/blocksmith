import { pixels } from '../../../shared/behavior.ts';
import { corners, normals, sides } from '../../../shared/faces.ts';
import {
   animatedSpec,
   animalSpec,
   type EntitySpec,
   entitySpec,
   reactiveEntity,
} from '../../../shared/mod-rules.ts';
import type { Point } from '../../../shared/types.ts';
import { UserError } from '../../core/limits.ts';
import type { EntityMesh } from './entity-mesh.ts';
import { animalGoals, animalMethods } from './fabric-animal.ts';
import { compileFabric } from './fabric-compiler.ts';
import { entityApi, entityIntermediary1211 } from './fabric-entity-signatures.ts';
import { type Hostile, hostileMethods } from './fabric-hostile.ts';
import { motionRenderer, playback } from './fabric-motion.ts';

/** Separate server-safe registration from client-only rendering.
 * @param namespace Validated mod ID or project-specific species key.
 * @returns Fabric initializer names grouped by loading environment.
 */
export function entityEntrypoints(namespace: string): { main: string[]; client: string[] } {
   return {
      main: ['blocksmith.generated.Entity_' + namespace],
      client: ['blocksmith.generated.Render_' + namespace],
   };
}

/** Create the entity factory and the selected native AI goals.
 * @param name Simple class name for the common initializer.
 * @param spec Validated identity, hitbox, attributes and movement settings.
 * @param mesh Selected geometry with optional gameplay clips.
 * @param hostile Optional project-only monster behavior for a v1 creature.
 * @returns Server-safe Java source without client classes.
 */
function creature(name: string, spec: EntitySpec, mesh: EntityMesh, hostile?: Hostile): string {
   const animal = 'panic' in spec;
   const goals = animal
      ? animalGoals(spec)
      : [
           spec.swim && 'field_6201.method_6277(0, new class_1347(this));',
           hostile && 'field_6185.method_6277(1, new class_1400(this, class_1657.class, true));',
           hostile && 'field_6201.method_6277(1, new class_1366(this, 1.0, false));',
           spec.wander && `field_6201.method_6277(${hostile ? 2 : 1}, new class_1394(this, 1.0));`,
           spec.look &&
              `field_6201.method_6277(${hostile ? 3 : 2}, new class_1361(this, class_1657.class, 8f, 1f));`,
        ]
           .filter(Boolean)
           .join('\n         ');
   return `package blocksmith.generated;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.object.builder.v1.entity.FabricDefaultAttributeRegistry;
import net.minecraft.*;

public final class ${name} implements ModInitializer {
   static final class_1299 TYPE = class_1299$class_1300.method_5903(Creature::new, class_1311.${hostile ? 'field_6302' : 'field_6294'})
      .method_17687(${spec.width}f, ${spec.height}f)
      .method_5905(null);

   /** Register the type and its living attributes. No inputs or return value. */
   @Override
   public void onInitialize() {
      var id = class_2960.method_60655("${spec.namespace}", "${spec.path}");
      class_2378.method_10230(class_7923.field_41177, id, TYPE);
      var attributes = ${
         hostile
            ? `class_1588.method_26918()
         .method_26868(class_5134.field_23721, ${hostile.damage}d)
         .method_26868(class_5134.field_23717, ${hostile.range}d)`
            : 'class_1308.method_26828()'
      }
         .method_26868(class_5134.field_23716, ${spec.health}d)
         .method_26868(class_5134.field_23719, ${spec.speed}d);
      FabricDefaultAttributeRegistry.register(TYPE, attributes);
   }

   public static final class Creature extends ${hostile ? 'class_1588' : animal ? 'class_1429' : 'class_1314'} {
      /** Construct a persistent creature for a summoned or saved entity.
       * @param type Registered entity type.
       * @param world World containing the creature.
       */
      public Creature(class_1299 type, class_1937 world) {
         super(type, world);
         method_5971();
         ${hostile ? `field_6194 = ${hostile.experience};` : ''}
         ${animal && spec.paddle ? 'method_5941(class_7.field_18,0f);' : ''}
      }

      /** Install the selected goals in priority order. No inputs or return value. */
      @Override
      protected void method_5959() {
         ${goals}
      }
      ${animal ? animalMethods(spec) : ''}
      ${hostile ? hostileMethods(hostile) : ''}
      ${mesh.motion ? playback(mesh.motion) : ''}
   }
}`;
}

/** Bake the workshop's outward corners, UVs and normals in bounded JVM methods.
 * @param mesh Validated rest cuboids with an opaque, square texture atlas.
 * @returns Java constants split before reaching the 64 KiB method limit.
 */
function vertexData(mesh: EntityMesh): string {
   const batches: number[][] = [];
   const [width, , depth] = mesh.size;
   for (const [index, box] of mesh.boxes.entries()) {
      if (index % 16 === 0) batches.push([]);
      const batch = batches[batches.length - 1];
      const [x, y, z] = box.at;
      const [w, h, d] = box.size;
      const end: Point = [x + w, y + h, z + d];
      for (const side of sides) {
         const tile = box.faces[side];
         for (const [i, [a, b, c]] of corners(side, box.at, end).entries()) {
            const u = tile.u + (i >= 2 ? tile.width : 0);
            const v = tile.v + (i === 1 || i === 2 ? tile.height : 0);
            batch.push(
               (a - width / 2) / 16,
               b / 16,
               (c - depth / 2) / 16,
               u / mesh.atlas,
               v / mesh.atlas,
               ...normals[side]
            );
         }
      }
   }
   const methods = batches.map(
      (values, i) => `
      /** Load one batch of static vertices. No inputs.
       * @return XYZ, UV and normal components for each vertex.
       */
      private static float[] batch${i}() {
         return new float[] { ${values.join('f,')}f };
      }`
   );
   const calls = batches.map((_, i) => `batch${i}()`);
   return `private static final float[][] VERTICES = { ${calls.join(', ')} };${methods.join('\n')}`;
}

/** Generate a client-only renderer that applies the entity pose to the rest mesh.
 * @param name Simple client initializer name.
 * @param common Common initializer that owns the registered type.
 * @param spec Validated identity and hitbox size for the texture and shadow.
 * @param mesh Atlas coordinates and geometry in sixteenths of a block.
 * @param motionRoot Asset directory containing this species' animation data.
 * @returns Java source for renderer registration and drawing.
 */
function renderer(
   name: string,
   common: string,
   spec: EntitySpec,
   mesh: EntityMesh,
   motionRoot: string
): string {
   const visual = 'behavior' in spec && pixels(spec.behavior).length > 0;
   const heading = spec.look
      ? 'class_3532.method_17821(delta, ((class_1309) entity).field_6259, ((class_1309) entity).field_6241)'
      : 'yaw';
   return `package blocksmith.generated;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.rendering.v1.EntityRendererRegistry;
import net.minecraft.*;

public final class ${name} implements ClientModInitializer {
   /** Bind the entity to its renderer. No inputs or return value. */
   @Override
   public void onInitializeClient() {
      EntityRendererRegistry.register(${common}.TYPE, Renderer::new);
   }

   private static final class Renderer extends class_897 {
      private static final class_2960 TEXTURE = class_2960.method_60655("${spec.namespace}", "textures/entity/${spec.path}.png");
      ${vertexData(mesh)}
      ${mesh.motion ? motionRenderer(mesh.motion, mesh.size, common, motionRoot) : ''}

      /** Emit a contiguous range from one baked vertex batch.
       * @param data XYZ, UV and face normal tuples.
       * @param first First float offset.
       * @param end Exclusive float offset.
       * @param matrices Current joint transform.
       * @param out Texture consumer.
       * @param light Packed lighting value.
       */
      private static void draw(float[] data,int first,int end,class_4587 matrices,class_4588 out,int light) {
         var pose = matrices.method_23760();
         for (int i=first;i<end;i+=8) {
            out.method_56824(pose, data[i], data[i+1], data[i+2])
               .method_39415(-1)
               .method_22913(data[i+3], data[i+4])
               .method_22922(class_4608.field_21444)
               .method_60803(light)
               .method_60831(pose, data[i+5], data[i+6], data[i+7]);
         }
      }

      /** Set up the shadow and vanilla dispatcher.
       * @param context Render services for the active client.
       */
      Renderer(class_5617$class_5618 context) {
         super(context);
         field_4673 = ${spec.width / 2}f;
      }

      /** Resolve the entity texture.
       * @param entity Rendered creature.
       * @return Resource ID of the exported atlas.
       */
      @Override
      public class_2960 method_3931(class_1297 entity) {
         ${
            visual
               ? `int color=((${common}.Creature)entity).color();
         if(color!=0)return class_2960.method_60655("${spec.namespace}","textures/entity/${spec.path}_"+color+".png");`
               : ''
         }
         return TEXTURE;
      }

      /** Draw the selected pose, retaining vanilla name and leash rendering.
       * @param entity Rendered creature.
       * @param yaw Interpolated heading in degrees, zero toward +Z.
       * @param delta Tick interpolation factor.
       * @param matrices Camera-relative model stack.
       * @param buffers Active frame's vertex consumers.
       * @param light Packed sky and block light.
       */
      @Override
      public void method_3936(class_1297 entity, float yaw, float delta, class_4587 matrices, class_4597 buffers, int light) {
         super.method_3936(entity, yaw, delta, matrices, buffers, light);
         if (entity.method_5767()) return;
         matrices.method_22903();
         try {
            ${'panic' in spec ? 'if (((class_1309)entity).method_6109()) matrices.method_22905(0.5f,0.5f,0.5f);' : ''}
            float heading = ${heading};
            matrices.method_22907(class_7833.field_40716.rotationDegrees(-heading));
            var out = buffers.getBuffer(class_1921.method_23578(method_3931(entity)));
            ${mesh.motion ? 'animate((' + common + '.Creature)entity,delta,matrices,out,light);' : 'for(float[] data:VERTICES) draw(data,0,data.length,matrices,out,light);'}
         } finally {
            matrices.method_22909();
         }
      }
   }
}`;
}

/** Generate a summonable Fabric 1.21.1 creature and its client-side renderer.
 * @param spec Identity, dimensions, attributes and AI choices from the catalog.
 * @param spec.namespace Unique Fabric and Minecraft registry namespace.
 * @param spec.path Local entity identifier and texture name.
 * @param spec.name Display name reserved for localization.
 * @param spec.width Square collision footprint in blocks.
 * @param spec.height Collision height above the feet in blocks.
 * @param spec.health Maximum health points.
 * @param spec.speed Movement speed attribute.
 * @param spec.swim Enable floating in water.
 * @param spec.wander Enable land navigation to nearby positions.
 * @param spec.look Track nearby players with the entire rigid model.
 * @param mesh Selected workshop appearance with precomputed atlas rectangles.
 * @param hostile Optional native combat settings, restricted to v1 by the project exporter.
 * @param project Whether to isolate classes and motion data per species.
 * @returns Only generated Java 21 classes keyed by relative JAR path.
 */
export async function fabricEntityClasses(
   spec: EntitySpec,
   mesh: EntityMesh,
   hostile?: Hostile,
   project = false
): Promise<Record<string, Uint8Array>> {
   const checked = (
      'behavior' in spec
         ? reactiveEntity
         : mesh.motion
           ? animatedSpec
           : 'panic' in spec
             ? animalSpec
             : entitySpec
   ).safeParse(spec);
   if (!checked.success)
      throw new UserError('Revisa las propiedades de la criatura antes de compilarla.');
   const { key, motionRoot } = speciesPaths(checked.data, project);
   const entries = entityEntrypoints(key);
   const common = entries.main[0].slice('blocksmith.generated.'.length);
   const client = entries.client[0].slice('blocksmith.generated.'.length);
   return compileFabric(
      {
         [common]: creature(common, checked.data, mesh, hostile),
         [client]: renderer(client, common, checked.data, mesh, motionRoot),
      },
      entityIntermediary1211,
      entityApi
   );
}

/** Isolate project species without renaming legacy assets.
 * @param spec Validated creature identifier.
 * @param project Whether the mod can contain multiple species.
 * @returns Unique JVM suffix and asset directory.
 */
export function speciesPaths(spec: EntitySpec, project: boolean) {
   const { namespace, path } = spec;
   return {
      key: project ? namespace.length + '_' + namespace + '_' + path : namespace,
      motionRoot: project ? namespace + '/entity/' + path : namespace,
   };
}
