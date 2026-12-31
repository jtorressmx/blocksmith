import {
   Difficulty,
   type Dimension,
   type Entity,
   type EntityDamageSource,
   GameMode,
   ItemStack,
   type Player,
   system,
   type Vector3,
   world,
} from '@minecraft/server';

const species = 'copas:nimbo';
const timers = new Map<string, { wait: number; draw: number; pose: number }>();
const rest = new Map<string, number>();
const leaves = /^minecraft:(?:[a-z_]+_leaves|azalea_leaves_flowered)$/;

/** Test a clear line from the horns to a player's eyes.
 * @param dim Loaded dimension.
 * @param feet Perch location.
 * @param player Potential target.
 * @returns True if no solid block interrupts the shot.
 */
function visible(dim: Dimension, feet: Vector3, player: Player) {
   const from = { ...feet, y: feet.y + 1.25 },
      to = player.getHeadLocation();
   const x = to.x - from.x,
      y = to.y - from.y,
      z = to.z - from.z;
   const length = Math.hypot(x, y, z);
   return (
      length > 0 &&
      !dim.getBlockFromRay(
         from,
         { x: x / length, y: y / length, z: z / length },
         { maxDistance: length }
      )
   );
}

/** Play an original positional cue.
 * @param n Live Nimbo.
 * @param cue Sound key in the resource pack.
 * @returns Nothing.
 */
function sound(n: Entity, cue: string) {
   n.dimension.playSound('copas.' + cue, n.location, { volume: 1.65 });
}

/** Emit an authored particle burst at a height relative to the hooves.
 * @param n Live Nimbo.
 * @param sprite Effect key.
 * @param height Offset in blocks.
 * @returns Nothing.
 */
function burst(n: Entity, sprite: string, height: number) {
   const p = n.location;
   n.dimension.spawnParticle('copas:' + sprite, { ...p, y: p.y + height });
}

/** Select the closest vulnerable player visible from the current perch.
 * @param n Live Nimbo.
 * @param players Same-dimension players.
 * @returns The target within 22 blocks, if any.
 */
function target(n: Entity, players: Player[]) {
   const p = n.location;
   let best = 22,
      selected: Player | undefined;
   for (const player of players) {
      const q = player.location;
      const d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      if (
         d > best ||
         player.getGameMode() === GameMode.Creative ||
         player.getGameMode() === GameMode.Spectator ||
         (player.getComponent('minecraft:health')?.currentValue ?? 0) <= 0 ||
         !visible(n.dimension, p, player)
      )
         continue;
      selected = player;
      best = d;
   }
   return selected;
}

/** Probe only nearby loaded, naturally grown treetops. Never modify terrain.
 * @param player Active surface player.
 * @returns Nothing.
 */
function encounter(player: Player) {
   const dim = player.dimension,
      p = player.location;
   if (
      p.y < 55 ||
      player.getGameMode() === GameMode.Spectator ||
      (rest.get(player.id) ?? 0) > system.currentTick ||
      (player.getComponent('minecraft:health')?.currentValue ?? 0) <= 0 ||
      dim.getEntities({ type: species, location: p, maxDistance: 36 }).length
   )
      return;
   for (let i = 0; i < 48; i++) {
      const angle = Math.random() * 2 * Math.PI,
         r = 9 + Math.random() * 9;
      const x = Math.floor(p.x + Math.sin(angle) * r),
         z = Math.floor(p.z + Math.cos(angle) * r);
      if (!dim.isChunkLoaded({ x, y: 64, z })) continue;
      const b = dim.getBlockFromRay(
         { x: x + 0.5, y: 319.5, z: z + 0.5 },
         { x: 0, y: -1, z: 0 },
         { maxDistance: 268 }
      )?.block;
      if (!b || !leaves.test(b.typeId) || b.permutation.getState('persistent_bit') || b.y > 316)
         continue;
      const y = b.y + 1,
         feet = { x: x + 0.5, y, z: z + 0.5 };
      if (
         y - p.y < 2 ||
         y - p.y > 12 ||
         Math.hypot(feet.x - p.x, y - p.y, feet.z - p.z) > 20 ||
         !b.above()?.isAir ||
         !b.above(2)?.isAir ||
         !visible(dim, feet, player)
      )
         continue;
      const n = dim.spawnEntity(species, feet);
      n.addTag('copas:wild');
      sound(n, 'mugido');
      return;
   }
}

/** Fire an owned arrow using the engine's projectile component and a gravity correction.
 * @param n Archer.
 * @param player Visible player.
 * @returns Nothing.
 */
function fire(n: Entity, player: Player) {
   const p = n.location,
      q = player.location;
   const from = { ...p, y: p.y + 1.25 };
   const x = q.x - p.x,
      z = q.z - p.z;
   const t = Math.max(1, Math.hypot(x, q.y + 0.95 - from.y, z) / 1.65);
   const arrow = n.dimension.spawnEntity('minecraft:arrow', from);
   const projectile = arrow.getComponent('minecraft:projectile');
   if (!projectile) {
      arrow.remove();
      return;
   }
   projectile.owner = n;
   projectile.shoot({ x: x / t, y: (q.y + 0.95 - from.y) / t + 0.025 * (t - 1), z: z / t });
   sound(n, 'disparo');
}

/** Continue an interrupted victory after unload and award one custom bucket.
 * @param n Victorious archer.
 * @param ticks Remaining duration in game ticks.
 * @returns Nothing.
 */
function celebrate(n: Entity, ticks: number) {
   if (ticks > 10 && ticks % 7 === 0) burst(n, 'brillo', 1.55);
   if (ticks === 10) {
      n.setProperty('copas:pose', 4);
      sound(n, 'vapor');
      burst(n, 'leche', 0.7);
   }
   if (ticks > 1) {
      n.setDynamicProperty('copas:final', ticks - 1);
      return;
   }
   const p = n.location;
   const toward = n.getDynamicProperty('copas:award');
   burst(n, 'leche', 0.7);
   const bucket = n.dimension.spawnItem(new ItemStack('copas:leche_de_nimbo', 1), {
      ...p,
      y: p.y + 0.8,
   });
   n.remove();
   if (typeof toward === 'object') bucket.applyImpulse(toward);
}

/** Advance one archer without creating a global tick handler per entity.
 * @param n Live Nimbo.
 * @param players Same-dimension players.
 * @param peaceful Whether hostiles are disabled.
 * @returns Nothing.
 */
function tick(n: Entity, players: Player[], peaceful: boolean) {
   const remaining = n.getDynamicProperty('copas:final');
   if (typeof remaining === 'number') {
      celebrate(n, remaining);
      return;
   }
   if (
      n.hasTag('copas:wild') &&
      (peaceful ||
         !players.some((player) => {
            const q = player.location,
               p = n.location;
            return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) <= 64;
         }))
   ) {
      n.remove();
      return;
   }
   let state = timers.get(n.id);
   if (!state) {
      state = { wait: 100, draw: 0, pose: 0 };
      timers.set(n.id, state);
      if (n.getProperty('copas:pose') !== 0) n.setProperty('copas:pose', 0);
   }
   if (state.pose > 0 && --state.pose === 0) n.setProperty('copas:pose', 0);
   const victim = peaceful ? undefined : target(n, players);
   if (!victim) {
      state.draw = 0;
      state.wait = Math.max(30, state.wait - 1);
      if (!state.pose && system.currentTick % 300 === 0) sound(n, 'mugido');
      return;
   }
   const p = n.location,
      q = victim.location;
   n.setRotation({ x: 0, y: (Math.atan2(p.x - q.x, q.z - p.z) * 180) / Math.PI });
   if (state.wait > 0) {
      state.wait--;
      return;
   }
   if (!state.draw) {
      state.draw = 15;
      state.pose = 22;
      n.setProperty('copas:pose', 1);
      sound(n, 'tension');
   } else {
      if (state.draw % 4 === 0) burst(n, 'chispa', 1.5);
      if (!--state.draw) {
         fire(n, victim);
         state.wait = 58;
      }
   }
}

/** Attribute actual arrow damage to a live archer, including the fatal hit exactly once.
 * @param victim Damaged player.
 * @param source Damage event provenance.
 * @param lethal True only for a confirmed death.
 * @returns Nothing.
 */
function credit(victim: Entity, source: EntityDamageSource, lethal: boolean) {
   const n = source.damagingEntity;
   if (
      victim.typeId !== 'minecraft:player' ||
      !n?.isValid ||
      n.typeId !== species ||
      source.damagingProjectile?.typeId !== 'minecraft:arrow' ||
      n.getDynamicProperty('copas:final')
   )
      return;
   const hp = n.getComponent('minecraft:health');
   if (!hp || hp.currentValue <= 0) return;
   hp.setCurrentValue(Math.min(hp.effectiveMax, hp.currentValue + 4));
   burst(n, 'corazon', 1.25);
   if (!lethal) {
      const state = timers.get(n.id);
      if (state) {
         state.pose = 13;
         n.setProperty('copas:pose', 2);
      }
      sound(n, 'latido');
      return;
   }
   const p = n.location,
      q = victim.location;
   rest.set(victim.id, system.currentTick + 1800);
   n.setDynamicProperty('copas:award', { x: (q.x - p.x) / 24, y: 0.36, z: (q.z - p.z) / 24 });
   n.setDynamicProperty('copas:final', 45);
   n.triggerEvent('copas:victoria');
   n.setProperty('copas:pose', 3);
   sound(n, 'risas');
   burst(n, 'brillo', 1.55);
}

world.afterEvents.entityHurt.subscribe(({ hurtEntity, damage, damageSource }) => {
   if (damage <= 0 || !hurtEntity.isValid) return;
   if (hurtEntity.typeId === species) sound(hurtEntity, 'mugido');
   if (
      hurtEntity.typeId === 'minecraft:player' &&
      (hurtEntity.getComponent('minecraft:health')?.currentValue ?? 0) > 0
   )
      credit(hurtEntity, damageSource, false);
});
world.afterEvents.entityDie.subscribe(({ deadEntity, damageSource }) => {
   if (deadEntity.typeId === species) sound(deadEntity, 'vapor');
   if (deadEntity.typeId === 'minecraft:player') credit(deadEntity, damageSource, true);
});
world.afterEvents.entityRemove.subscribe(({ removedEntityId }) => timers.delete(removedEntityId));
world.afterEvents.itemCompleteUse.subscribe(({ itemStack, source }) => {
   if (itemStack.typeId === 'copas:leche_de_nimbo')
      for (const effect of source.getEffects()) source.removeEffect(effect.typeId);
});

system.runInterval(() => {
   const dim = world.getDimension('overworld');
   const peaceful = world.getDifficulty() === Difficulty.Peaceful;
   const players = dim.getPlayers();
   if (!peaceful && world.gameRules.doMobSpawning && system.currentTick % 40 === 0) {
      for (const [key, end] of rest) if (end <= system.currentTick) rest.delete(key);
      for (const p of players) encounter(p);
   }
   for (const n of dim.getEntities({ type: species })) if (n.isValid) tick(n, players, peaceful);
}, 1);
