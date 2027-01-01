import { z } from 'zod';

export const topics = {
   platform: {
      title: 'Plataformas y compatibilidad',
      classes: /fabricmc\/(api\/|loader\/api\/)|GameVersion|FeatureFlag|ResourcePackCompatibility/,
      registries: /^dimension_type$/,
      tools: ['list_mod_targets', 'get_mod_rules'],
   },
   registries: {
      title: 'Registros y etiquetas',
      classes: /\/(registry|registries|tag|convention)\/|Registries|Registry|Tags$/,
      registries: /./,
   },
   blocks: {
      title: 'Bloques y fluidos',
      classes: /\/(block|fluid|state|redstone|blockview)\/|BlockView|ScheduledTick|VoxelShape/,
      registries: /^(tags\/)?(block|fluid|worldgen\/block)/,
      tools: ['search_blocks'],
   },
   items: {
      title: 'Objetos y equipo',
      classes: /\/(item|component|inventory|enchantment|itemgroup)\/|Equipment|Armor|Food/,
      registries:
         /^(tags\/)?(item|data_component_type|armor_material|equipment|enchantment|instrument)/,
   },
   entities: {
      title: 'Entidades y ciclo de vida',
      classes: /\/(entity|entityevent)\/|EntityType|EntityEvents|SpawnGroup/,
      registries: /^(tags\/)?(entity_type|attribute|.*_variant|mob_effect)/,
      tools: ['configure_entity'],
   },
   ai: {
      title: 'IA, sentidos y memoria',
      classes: /\/(ai|brain|mob)\/|TargetPredicate|GoalSelector|VisibilityCache/,
      registries:
         /^(activity|memory_module_type|sensor_type|point_of_interest_type|villager_profession)$/,
   },
   movement: {
      title: 'Movimiento y navegación',
      classes:
         /pathing|navigation|MoveControl|JumpControl|Flight|Velocity|Vehicle|Riding|\/ai\/(control|goal)\/|\/(Living)?Entity$/i,
      registries: /^(attribute|fluid|tags\/fluid)$/,
   },
   combat: {
      title: 'Combate, proyectiles y daño',
      classes:
         /\/(damage|projectile|effect|attribute)\/|Attack|Target|Combat|LivingEntity|PlayerEntity|BowItem|ShieldItem|Weapon/,
      registries: /^(tags\/)?(damage_type|mob_effect|attribute|enchantment|potion|entity_type)/,
   },
   interactions: {
      title: 'Interacciones y grupos',
      classes:
         /\/(passive|player|village|trade|interaction|inventory)\/|Interact|Merchant|Team|Tameable|MateGoal/,
      registries: /^(villager_|point_of_interest|cat_variant|wolf_variant|tags\/item)/,
   },
   events: {
      title: 'Eventos y callbacks',
      classes: /Events?|Callback|Listener|\/event\//,
      registries: /^(tags\/)?(game_event|trigger_type)/,
   },
   world: {
      title: 'Condiciones, consultas y acciones',
      classes: /World|Predicate|BlockView|EntityView|Raycast|HitResult|ServerTick|BlockState/,
      registries: /^(dimension_type|block_predicate_type|loot_condition_type|worldgen\/biome)$/,
   },
   state: {
      title: 'Composición, temporizadores y estado',
      classes:
         /\/(attachment|data|nbt|brain|timer|tick|random)\/|PersistentState|Cooldown|TickEvents|GoalSelector/,
      registries: /^(activity|memory_module_type|number_format_type|schedule|int_provider_type)$/,
   },
   spawning: {
      title: 'Aparición natural',
      classes:
         /Spawn|BiomeModifications|BiomeSelectors|Heightmap|CollisionView|EntityType|BlockTags|BiomeModificationContext/,
      registries: /^(tags\/block|worldgen\/biome|tags\/worldgen\/biome|entity_type)$/,
   },
   worldgen: {
      title: 'Generación del mundo',
      classes:
         /\/world\/(gen|biome|dimension|chunk)|\/(biome|structure|dimension)\/|ChunkGenerator/,
      registries: /^(tags\/)?(worldgen\/|dimension_type|structure)/,
   },
   progression: {
      title: 'Recetas, botín y progresión',
      classes: /\/(recipe|loot|advancement|stat|trade|enchantment)\/|Recipe|Advancement|LootTable/,
      registries:
         /^(tags\/)?(recipe|loot_|advancement|enchantment|custom_stat|stat_type|trigger_type)/,
   },
   presentation: {
      title: 'Modelos, animación y presentación',
      classes:
         /\/(render|renderer|model|texture|sound|particle|animation|rendering|gl)\/|SoundEvent|EntityRenderer/,
      registries: /^(sound_event|particle_type|jukebox_song|painting_variant|trim_)/,
      tools: ['review_model', 'review_animation', 'review_sound', 'review_effect'],
   },
   interface: {
      title: 'Interfaz y controles',
      classes:
         /\/(gui|screen|screenhandler|keybinding|text|input|option)\/|KeyBinding|Hud|ClientPlayer|ScreenHandler/,
      registries: /^(menu|creative_mode_tab|chat_type)$/,
   },
   commands: {
      title: 'Comandos y automatización',
      classes: /\/(command|brigadier|scoreboard|function|argument)\/|CommandSource|CommandManager/,
      registries: /^(command|command_argument_type|number_format_type)$/,
   },
   networking: {
      title: 'Persistencia y multijugador',
      classes:
         /\/(nbt|network|networking|storage|attachment|datafixer|datafixers|serialization)\/|PersistentState|DataTracker/,
      registries: /^(packet\/|data_component_type|chunk_status)/,
   },
   packaging: {
      title: 'Integración y empaquetado',
      classes:
         /fabricmc\/(api\/|loader\/api\/)|\/(datagen|resource|pack|mixin|mixinextras|asm)\/|DataGenerator/,
      registries: /^(recipe_serializer|data_component_type)$/,
      tools: ['get_mod_rules', 'export_model_mod'],
   },
   project: {
      title: 'Contenido del proyecto',
      classes: /RegistryKey|Identifier|ResourceManager|ModContainer|ModMetadata/,
      registries: /^(item|entity_type|block|sound_event)$/,
      tools: ['list_models', 'inspect_model', 'list_sound_assets', 'list_effect_assets'],
   },
   validation: {
      title: 'Validación y escenarios de prueba',
      classes: /\/(test|gametest)\/|TestContext|GameTest|DataResult|Validation/,
      registries: /^(structure|command)$/,
      tools: ['review_model', 'export_model_mod'],
   },
};
export const topic = z.enum(
   Object.keys(topics).filter((key): key is keyof typeof topics => Object.hasOwn(topics, key))
);
