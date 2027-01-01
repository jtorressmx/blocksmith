import type { FabricTarget } from '../../../../shared/mod-releases.ts';
import type { Catalog } from './library.ts';
import { symbol } from './symbols.ts';
import type { topics } from './topics.ts';

type Step = {
   topic: keyof typeof topics;
   when: string;
   guard: string;
   action: string;
   api: string[];
   resources?: [string, string][];
   negative: string;
};

const events = 'net/fabricmc/fabric/api/entity/event/v1/ServerLivingEntityEvents#';
const recipeBuilders: Record<FabricTarget, string> = {
   'fabric:1.21.1': 'data/server/recipe/ShapelessRecipeJsonBuilder#',
   'fabric:1.21.11': 'data/recipe/ShapelessRecipeJsonBuilder#',
};

const commonSteps: Step[] = [
   {
      topic: 'spawning',
      when: 'Registrar una especie propia en los biomas elegidos.',
      guard: 'Usar la altura MOTION_BLOCKING que incluye hojas. Exigir hojas bajo los pies, cielo visible y volumen libre para la entidad.',
      action:
         'Añadir la especie con peso y tamaño de grupo. En el constructor de Fabric usar UNRESTRICTED con un predicado propio que compruebe el apoyo y la caja de colisión. Respetar los límites de población del grupo.',
      api: [
         'net/fabricmc/fabric/api/biome/v1/BiomeModifications#addSpawn',
         'net/fabricmc/fabric/api/object/builder/v1/entity/FabricEntityType$Builder$Mob#spawnRestriction',
         'entity/SpawnLocationTypes#field_48742',
         'world/Heightmap$Type#field_13197',
         'util/math/BlockPos#method_10074',
         'world/BlockView#method_8320',
         'registry/tag/BlockTags#field_15503',
         'block/AbstractBlock$AbstractBlockState#method_26164',
         'world/BlockRenderView#method_8311',
         'entity/EntityType#method_18386',
         'util/math/Vec3d#method_24955',
         'entity/EntityDimensions#method_30757',
         'world/CollisionView#method_18026',
      ],
      resources: [
         ['tags/block', 'leaves'],
         ['entity_type', 'cow'],
      ],
      negative:
         'Rechazar suelo sin hojas, ramas cubiertas y espacio obstruido. Una etiqueta de hojas por sí sola admite hojas colocadas por jugadores.',
   },
   {
      topic: 'ai',
      when: 'Actualizar el objetivo a distancia en el servidor.',
      guard: 'Jugador válido, vivo, visible, dentro del alcance y con el tiempo de recarga cumplido.',
      action:
         'Elegir objetivo, construir una flecha con la criatura como propietaria, apuntar y añadirla al mundo. Reiniciar el temporizador si se creó.',
      api: [
         'entity/ai/goal/GoalSelector#method_6277',
         'world/EntityView#method_18460',
         'entity/LivingEntity#method_6057',
         'entity/Entity#method_5858',
         'item/Items#field_8107',
         'entity/projectile/ArrowEntity#<init>(Lnet/minecraft/world/World;Lnet/minecraft/entity/LivingEntity;Lnet/minecraft/item/ItemStack;Lnet/minecraft/item/ItemStack;)V',
         'entity/projectile/ProjectileEntity#method_7485',
         'server/world/ServerWorld#method_8649',
      ],
      resources: [
         ['entity_type', 'arrow'],
         ['item', 'arrow'],
      ],
      negative: 'Sin objetivo o con una pared de por medio no se dispara.',
   },
   {
      topic: 'combat',
      when: 'Recibir una fuente de daño en cualquiera de los dos eventos siguientes.',
      guard: 'La víctima es un jugador del servidor. El daño directo procede de una flecha y su propietario es la misma criatura viva que figura como atacante.',
      action:
         'Conservar la identidad del propietario y del proyectil para atribuir el resultado una sola vez.',
      api: [
         'entity/damage/DamageSource#method_5526',
         'entity/damage/DamageSource#method_5529',
         'entity/projectile/ProjectileEntity#method_24921',
         'entity/Entity#method_5805',
      ],
      negative: 'No atribuir al último atacante una muerte por caída, fuego o flecha ajena.',
   },
   {
      topic: 'events',
      when: 'AFTER_DAMAGE, impacto no letal.',
      guard: 'Aplicar la comprobación de autoría, exigir damageTaken > 0 y blocked = false. El valor no descuenta armadura ni encantamientos.',
      action: 'Curar al propietario por impacto válido. El evento no cubre el golpe mortal.',
      api: [events + 'AFTER_DAMAGE', 'entity/LivingEntity#method_6025'],
      negative:
         'Fallar, golpear un escudo o dañar otra especie no cura ni activa la reacción de muerte.',
   },
   {
      topic: 'events',
      when: 'AFTER_DEATH, baja confirmada.',
      guard: 'Aplicar la misma comprobación de autoría a la fuente mortal y consumir una sola vez la reacción de esa criatura.',
      action:
         'Contar también el impacto letal, reproducir un sonido audible en el servidor, soltar el objeto y retirar la entidad. La celebración de bruja es un ejemplo de sonido sustituible.',
      api: [
         events + 'AFTER_DEATH',
         'entity/LivingEntity#method_6025',
         'entity/Entity#method_5783',
         'sound/SoundEvents#field_19153',
         'entity/Entity#method_5706',
         'item/Items#field_8103',
         'entity/Entity#method_31472',
      ],
      resources: [
         ['sound_event', 'entity.witch.celebrate'],
         ['item', 'milk_bucket'],
      ],
      negative:
         'Si un tótem evita la muerte no hay risa, retirada ni botín. Repetir la notificación no duplica la cubeta.',
   },
];

/** Select the recipe package for the requested mapping release.
 * @param target Catalog identifier, required even when method IDs match.
 * @returns Crafting step with release-specific lookup keys.
 */
function crafting(target: FabricTarget): Step {
   const recipe = recipeBuilders[target];
   return {
      topic: 'progression',
      when: 'Cargar las recetas del mod.',
      guard: 'Decidir si se admite cualquier cubeta de leche. Para restringir el origen, usar un objeto distinto o un ingrediente que valide componentes.',
      action:
         'Generar una receta sin forma en data/<namespace>/recipe y desbloquearla al obtener leche. Una cubeta de leche produce el huevo generador de vaca de Minecraft. Comprobar el recipiente restante.',
      api: [
         recipe + 'method_10447',
         recipe + 'method_10454',
         'advancement/criterion/InventoryChangedCriterion$Conditions#method_8959',
         recipe + 'method_10442',
         recipe + 'method_17972',
         'item/Items#field_8433',
      ],
      resources: [
         ['recipe_serializer', 'crafting_shapeless'],
         ['item', 'milk_bucket'],
         ['item', 'cow_spawn_egg'],
      ],
      negative:
         'Una cubeta vacía no satisface la receta. El huevo de Minecraft genera una vaca normal.',
   };
}

/** Resolve a reusable server-side reaction chain against actual jar declarations and registry IDs.
 * @param catalog Exact release including Fabric extension points.
 * @returns Linked overloads, guards, actions and proposed tests, without certifying execution.
 */
export function composition(catalog: Catalog) {
   return {
      status: 'discovered',
      exportable: false,
      verifiedInGame: false,
      steps: [...commonSteps, crafting(catalog.target)].map(({ api, resources, ...step }) => ({
         ...step,
         symbols: api.map((key) => {
            const [owner, member] = key.split('#');
            const type = catalog.types.get(
               owner.startsWith('net/') ? owner : 'net/minecraft/' + owner
            );
            const matches = type?.members.filter(
               (m) =>
                  m.access & 5 &&
                  (m.intermediary === member ||
                     m.name === member ||
                     m.name + m.descriptor === member)
            );
            if (!type || matches?.length !== 1)
               throw new Error('Unresolved composition symbol ' + key);
            return symbol(type, matches[0]);
         }),
         resources: resources?.map(([registry, path]) => {
            const id = 'minecraft:' + path;
            if (!catalog.resources.some((row) => row.registry === registry && row.id === id))
               throw new Error('Missing resource ' + id);
            return { registry, id };
         }),
      })),
   };
}
