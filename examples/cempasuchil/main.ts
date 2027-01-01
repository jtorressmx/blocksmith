import {
   GameMode,
   ItemLockMode,
   ItemStack,
   Player,
   system,
   type Vector3,
   world,
} from '@minecraft/server';

const butterfly = 'flor:monarca',
   orb = 'flor:polen',
   scepter = 'flor:lanzapolen';
const wings = new Map<string, { center: Vector3; phase: number }>();
const shots = new Map<string, number>();

/** Equip a visitor without replacing an occupied slot.
 * @param player Player joining or respawning.
 * @returns Nothing.
 */
function equip(player: Player) {
   const bag = player.getComponent('minecraft:inventory')?.container;
   if (!bag) return;
   for (let slot = 0; slot < bag.size; slot++) if (bag.getItem(slot)?.typeId === scepter) return;
   const wand = new ItemStack(scepter);
   wand.keepOnDeath = true;
   wand.lockMode = ItemLockMode.inventory;
   if (!bag.getItem(player.selectedSlotIndex)) bag.setItem(player.selectedSlotIndex, wand);
   else if (bag.addItem(wand)) player.dimension.spawnItem(wand, player.location);
}

/** Fire in the hand owner's view direction, respecting a shared cooldown for block and air interactions.
 * @param player Shooter.
 * @returns Nothing.
 */
function launch(player: Player) {
   if ((shots.get(player.id) ?? -1) > system.currentTick) return;
   shots.set(player.id, system.currentTick + 6);
   const head = player.getHeadLocation(),
      dir = player.getViewDirection();
   const pos = { x: head.x + dir.x * 0.38, y: head.y + dir.y * 0.38, z: head.z + dir.z * 0.38 };
   const dim = player.dimension;
   const ball = dim.spawnEntity(orb, pos);
   const projectile = ball.getComponent('minecraft:projectile');
   if (!projectile) {
      ball.remove();
      return;
   }
   projectile.owner = player;
   projectile.shoot({ x: dir.x * 1.15, y: dir.y * 1.15, z: dir.z * 1.15 });
   dim.playSound('random.bow', pos, { volume: 0.65, pitch: 1.65 });
   system.runTimeout(() => {
      if (ball.isValid) ball.remove();
   }, 40);
}

system.beforeEvents.startup.subscribe(({ itemComponentRegistry }) => {
   itemComponentRegistry.registerCustomComponent('flor:disparo', {
      onUse: ({ source }) => launch(source),
      onUseOn: ({ source }) => {
         if (source instanceof Player) launch(source);
      },
   });
});
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
   equip(player);
   if (initialSpawn) {
      player.onScreenDisplay.setTitle('§6Árbol del Sol', {
         subtitle: '§eUsa el lanzapolen  ·  Sube por la escalera de la derecha',
         fadeInDuration: 8,
         stayDuration: 75,
         fadeOutDuration: 24,
      });
   }
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => shots.delete(playerId));
world.afterEvents.projectileHitEntity.subscribe((event) => {
   if (event.projectile.typeId !== orb) return;
   const victim = event.getEntityHit().entity;
   if (victim?.isValid && victim.typeId === butterfly) {
      event.dimension.playSound('random.orb', event.location, { volume: 0.6, pitch: 1.45 });
   }
   event.dimension.spawnParticle('flor:destello', event.location);
   if (event.projectile.isValid) event.projectile.remove();
});
world.afterEvents.projectileHitBlock.subscribe((event) => {
   if (event.projectile.typeId !== orb) return;
   event.dimension.spawnParticle('flor:destello', event.location);
   if (event.projectile.isValid) event.projectile.remove();
});
world.afterEvents.entityRemove.subscribe(({ removedEntityId }) => wings.delete(removedEntityId));

/** Place a small swarm in the surrounding air column without spawning in solid material.
 * @param player Active overworld visitor.
 * @returns Nothing.
 */
function populate(player: Player) {
   const dim = player.dimension,
      p = player.location;
   if (player.getGameMode() === GameMode.Spectator) return;
   if (p.y < 54 || p.x < -250 || p.x >= 250 || p.z < -250 || p.z >= 250) {
      player.teleport({ x: 0.5, y: 65, z: -44.5 }, { rotation: { x: 0, y: 0 } });
      return;
   }
   player.getComponent('minecraft:player.hunger')?.resetToMaxValue();
   const nearby = dim.getEntities({ type: butterfly, location: p, maxDistance: 21 }).length;
   for (let trial = 0, added = 0; trial < 22 && added < Math.min(3, 10 - nearby); trial++) {
      const angle = 2 * Math.PI * Math.random(),
         distance = 4 + Math.random() * 10;
      const x = p.x + Math.cos(angle) * distance,
         z = p.z + Math.sin(angle) * distance;
      if (Math.abs(x) > 245 || Math.abs(z) > 245) continue;
      const start = { x, y: p.y + 4, z };
      if (!dim.isChunkLoaded(start)) continue;
      const ground = dim.getBlockFromRay(
         start,
         { x: 0, y: -1, z: 0 },
         { maxDistance: 11, includeLiquidBlocks: true }
      )?.block;
      const pos = {
         x,
         y: Math.max(p.y - 1, ground ? ground.y + 1 : p.y) + 1.25 + Math.random() * 1.8,
         z,
      };
      if (!dim.getBlock(pos)?.isAir || !dim.getBlock({ ...pos, y: pos.y + 1 })?.isAir) continue;
      const fly = dim.spawnEntity(butterfly, pos);
      wings.set(fly.id, { center: pos, phase: Math.random() * 6.28 });
      added++;
   }
}

/** Advance free flight along gently pitched loops, with collision checks and staggered turns. No inputs.
 * @returns Nothing.
 */
function glide() {
   const dim = world.getDimension('overworld');
   const players = dim.getPlayers();
   for (const fly of dim.getEntities({ type: butterfly })) {
      if (!fly.isValid || (fly.getComponent('minecraft:health')?.currentValue ?? 0) <= 0) continue;
      const p = fly.location;
      if (!players.some(({ location: q }) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < 38)) {
         fly.remove();
         continue;
      }
      const pose = wings.get(fly.id);
      if (!pose) {
         wings.set(fly.id, { center: p, phase: Math.random() * 6.28 });
         continue;
      }
      const { center: c, phase: a } = pose;
      const t = system.currentTick * (0.036 + 0.003 * a) + a;
      const next = {
         x: c.x + 2.2 * Math.cos(t),
         y: c.y + 0.53 * Math.sin(2.3 * t) + 0.15 * Math.cos(5 * t),
         z: c.z + 1.55 * Math.sin(t + a * 0.12),
      };
      if (!dim.isChunkLoaded(next)) continue;
      const dx = next.x - p.x,
         dy = next.y - p.y,
         dz = next.z - p.z;
      const step = Math.min(1, 0.26 / (Math.hypot(dx, dy, dz) || 1));
      const pos = { x: p.x + dx * step, y: p.y + dy * step, z: p.z + dz * step };
      if (
         !fly.tryTeleport(pos, {
            checkForBlocks: true,
            rotation: { x: 0, y: (Math.atan2(-dx, dz) * 180) / Math.PI },
         })
      ) {
         pose.center = p;
         pose.phase += 0.9;
         pose.phase %= 6.28;
      }
   }
   for (const ball of dim.getEntities({ type: orb }))
      if (ball.isValid) dim.spawnParticle('flor:cola', ball.location);
}
world.afterEvents.worldLoad.subscribe(() => {
   world.gameRules.doMobSpawning = false;
   world.gameRules.doFireTick = false;
   world.gameRules.doWeatherCycle = false;
   world.gameRules.doDayLightCycle = false;
   world.gameRules.keepInventory = true;
   world.gameRules.fallDamage = false;
   world.setTimeOfDay(3200);
});
system.runInterval(glide, 2);
system.runInterval(() => {
   for (const player of world.getDimension('overworld').getPlayers()) populate(player);
}, 40);
