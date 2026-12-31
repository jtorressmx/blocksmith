import { type MotionTrigger, repeating } from '../../../shared/entity-motion.ts';
import type { Point } from '../../../shared/types.ts';
import type { GameClip, GameMotion } from './entity-motion.ts';
import { json } from './pack.ts';

/** Expose only the server events that a client-side query cannot observe directly.
 * @param namespace Validated species namespace.
 * @param motion Optional animated profile.
 * @returns Synchronized toggles and their event handlers for milk and eggs.
 */
export function bedrockSignals(namespace: string, motion?: GameMotion) {
   const properties: Record<string, object> = {};
   const events: Record<string, object> = {};
   for (const { trigger } of motion?.clips ?? []) {
      if (trigger !== 'lay' && trigger !== 'milk') continue;
      const key = namespace + ':' + trigger;
      properties[key] = { type: 'bool', default: false, client_sync: true };
      events[key] = { set_property: { [key]: "!query.property('" + key + "')" } };
   }
   return { properties: Object.keys(properties).length ? properties : undefined, events };
}

/** Compute the highest-priority bound action once per rendered frame.
 * @param namespace Stable namespace for synchronized event properties.
 * @param clips Programs ordered by gameplay priority.
 * @returns Initialization and Molang updates for a single client entity.
 */
function controllerInputs(namespace: string, clips: GameClip[]) {
   const initialize = ['v.bs_flee = 0;', 'v.bs_hurt = 0;', 'v.bs_love = 0;'];
   const pre = [
      'v.bs_hit = q.hurt_time > v.bs_hurt;',
      'v.bs_hurt = q.hurt_time;',
      'v.bs_flee = (v.bs_hit || q.is_on_fire) ? 4 : math.max(0, v.bs_flee - q.delta_time);',
   ];
   const conditions: Record<MotionTrigger, string> = {
      death: '!q.is_alive',
      hurt: 'v.bs_hit',
      eat: 'q.is_in_love && !v.bs_love',
      lay: '',
      milk: '',
      panic: 'v.bs_flee > 0 && q.is_moving',
      swim: 'q.is_in_water',
      walk: 'q.is_moving',
      idle: '1',
   };
   let choice = '0';
   for (let index = clips.length - 1; index >= 0; index--) {
      const { trigger, duration } = clips[index];
      let condition = conditions[trigger];
      if (trigger === 'milk' || trigger === 'lay') {
         const state = 'v.bs_last_' + trigger;
         const value = "q.property('" + namespace + ':' + trigger + "')";
         initialize.push(state + ' = -1;');
         condition = state + ' >= 0 && ' + value + ' != ' + state;
         pre.push('v.bs_changed_' + trigger + ' = ' + condition + ';', state + ' = ' + value + ';');
         condition = 'v.bs_changed_' + trigger;
      }
      if (trigger !== 'death' && !repeating(trigger)) {
         const timer = 'v.bs_time_' + trigger;
         initialize.push(timer + ' = 0;');
         pre.push(
            timer +
               ' = (' +
               condition +
               ') ? ' +
               duration / 1000 +
               ' : math.max(0, ' +
               timer +
               ' - q.delta_time);'
         );
         condition = timer + ' > 0';
      }
      choice = '(' + condition + ') ? ' + (index + 1) + ' : (' + choice + ')';
   }
   pre.push('v.bs_love = q.is_in_love;', 'v.bs_play = ' + choice + ';');
   return { initialize, pre_animation: pre };
}

/** Convert one sampled clip into Bedrock time keys, skipping unchanged channels.
 * @param clip Authored animation evaluated against the selected variant.
 * @param motion Hierarchy matching the geometry document.
 * @returns Resource-pack animation with local rigid transforms in pixels and degrees.
 */
export function bedrockAnimation(clip: GameClip, motion: GameMotion) {
   const bones: Record<string, object> = {};
   for (const [index, joint] of motion.joints.entries()) {
      if (!index) continue;
      const channels: Record<string, object> = {};
      for (const [offset, channel] of ['position', 'rotation'].entries()) {
         const start = index * 9 + offset * 3;
         const keys: Record<string, Point> = {};
         let active = false;
         for (const [i, frame] of clip.frames.entries()) {
            const x = frame[start],
               y = frame[start + 1],
               z = frame[start + 2];
            if (x || y || z) active = true;
            const time = Number(((clip.duration * i) / (clip.frames.length - 1) / 1000).toFixed(6));
            keys[Number.isInteger(time) ? time.toFixed(1) : time] =
               offset === 0 ? [x, y, -z] : [x, -y, -z];
         }
         if (active) channels[channel] = keys;
      }
      if (Object.keys(channels).length) bones['part_' + joint.id] = channels;
   }
   return {
      animation_length: clip.duration / 1000,
      loop: repeating(clip.trigger) ? true : 'hold_on_last_frame',
      bones,
   };
}

/** Register scoped clips, a state controller and its short names on the client entity.
 * @param key Dotted species identifier shared by the RP files.
 * @param namespace Registry namespace of the synchronized properties.
 * @param motion Validated joint hierarchy and ordered game actions.
 * @param assets Mutable resource pack receiving the animation and controller documents.
 * @returns Client binds and frame scripts to combine with the existing look behavior.
 */
export function bedrockMotion(
   key: string,
   namespace: string,
   motion: GameMotion,
   assets: Record<string, Uint8Array>
) {
   const controller = 'controller.animation.' + key;
   const animations: Record<string, object> = {};
   const aliases: Record<string, string> = { bs_motion: controller };
   const targets = ['default', ...motion.clips.map((c) => 'bs_' + c.trigger)];
   const states: Record<string, object> = {};
   for (const [index, name] of targets.entries()) {
      if (index) {
         const clip = motion.clips[index - 1];
         const id = 'animation.' + key + '.' + clip.trigger;
         aliases[name] = id;
         animations[id] = bedrockAnimation(clip, motion);
      }
      states[name] = {
         animations: index ? [name] : undefined,
         blend_transition: 0.1,
         transitions: targets.flatMap((target, i) =>
            i === index ? [] : [{ [target]: 'v.bs_play == ' + i }]
         ),
      };
   }
   assets['animations/' + key + '.motion.json'] = json({ format_version: '1.8.0', animations });
   assets['animation_controllers/' + key + '.controller.json'] = json({
      format_version: '1.10.0',
      animation_controllers: { [controller]: { initial_state: 'default', states } },
   });
   return { aliases, scripts: controllerInputs(namespace, motion.clips) };
}
