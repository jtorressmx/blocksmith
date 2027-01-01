import { motionTriggers } from '../../../shared/entity-motion.ts';
import type { Point } from '../../../shared/types.ts';
import type { GameMotion } from './entity-motion.ts';

/** Encode local joint samples as big-endian floats outside JVM constant pools.
 * @param motion Bounded programs for this model's selected appearance.
 * @returns Classpath payload consumed once by the generated renderer.
 */
export function motionBytes(motion: GameMotion) {
   const buffer = Buffer.alloc(
      motion.clips.reduce((n, clip) => n + clip.frames.length * motion.joints.length * 36, 0)
   );
   let offset = 0;
   for (const clip of motion.clips)
      for (const frame of clip.frames)
         for (const value of frame) offset = buffer.writeFloatBE(value, offset);
   return buffer;
}

/** Generate server event signals and independent client playback cursors for each creature.
 * @param motion Triggers ordered by gameplay priority.
 * @returns Members safe to load on a dedicated Fabric server.
 */
export function playback(motion: GameMotion): string {
   const indices = motionTriggers.map(
      (trigger) =>
         trigger.toUpperCase() + '=' + motion.clips.findIndex((c) => c.trigger === trigger)
   );
   return `
      static final int ${indices.join(', ')};
      static final int[] DURATION={${motion.clips.map((c) => c.duration).join(',')}};
      int active=-1, outgoing=-1, started, previousStart;
      private int lastHurt;
      private boolean fleeing;

      /** Change clip without sharing time between entities.
       * @param clip Target channel or -1 for the bind pose.
       */
      private void enter(int clip) {
         outgoing=active;
         previousStart=started;
         started=field_6012;
         active=clip;
      }

      /** Play a transient reaction on tracking clients.
       * @param clip Index of the event, or -1 for an unbound action.
       */
      private void signal(int clip) {
         if(clip>=0 && !method_37908().field_9236)
            method_37908().method_8421(this,(byte)(-100-clip));
      }

      /** Receive this species' status range and preserve vanilla effects.
       * @param status Server status byte.
       */
      @Override
      public void method_5711(byte status) {
         int clip=-100-status;
         if(status==-90 || status==-91) fleeing=status==-90;
         else if(clip>=0 && clip<DURATION.length) {
            if(method_5805() && (active<0 || clip<=active || (field_6012-started)*50>=DURATION[active])) enter(clip);
         } else super.method_5711(status);
      }

      /** Synchronize escape goal edges and advance the local animation state. No inputs or return value. */
      @Override
      public void method_5773() {
         super.method_5773();
         if(!method_37908().field_9236) {
            if(PANIC>=0 && fleeing!=method_52546()){
               fleeing=!fleeing;
               method_37908().method_8421(this,(byte)(fleeing?-90:-91));
            }
            return;
         }
         if(!method_5805()) {
            if(DEATH>=0 && active!=DEATH) enter(DEATH);
            return;
         }
         if(HURT>=0 && field_6235>lastHurt) enter(HURT);
         lastHurt=field_6235;
         if(active>=0 && (active==HURT || active==EAT || active==MILK || active==LAY)
            && (field_6012-started)*50<DURATION[active]) return;
         int state=PANIC>=0 && fleeing ? PANIC :
            SWIM>=0 && method_5799() ? SWIM :
            WALK>=0 && field_42108.method_48566()>0.035f ? WALK : IDLE;
         if(state!=active) enter(state);
      }`;
}

/** Emit a hierarchical renderer using interpolated local channels and fixed UV coordinates.
 * @param motion Sampled joints and clip timings.
 * @param size Original model pixel dimensions.
 * @param common Common initializer holding the creature class.
 * @param namespace Validated Minecraft namespace of the embedded data.
 * @returns Static mesh traversal metadata and render helpers.
 */
export function motionRenderer(
   motion: GameMotion,
   size: Point,
   common: string,
   namespace: string
): string {
   const { joints, clips } = motion;
   const nodes = joints.map(({ pivot: [x, y, z] }) => [
      (x - size[0] / 2) / 16,
      y / 16,
      (z - size[2] / 2) / 16,
   ]);
   const children = joints.map((_, index) =>
      joints.flatMap((j, i) => (j.parent === index ? [i] : []))
   );
   /** Encode a trusted JVM integer array literal.
    * @param values Bounded joint indices or frame counts.
    * @returns Comma-separated initializer with braces.
    */
   const ints = (values: number[]) => '{' + values.join(',') + '}';
   return `
      private static final int STRIDE=${9 * joints.length};
      private static final int[][] BOXES={${joints.map((j) => ints(j.boxes)).join(',')}};
      private static final int[][] CHILDREN={${children.map(ints).join(',')}};
      private static final float[][] PIVOTS={${nodes.map((n) => '{' + n.join('f,') + 'f}').join(',')}};
      private static final float[][] SAMPLES=load();

      /** Read the immutable motion payload once per class loader. No inputs.
       * @return Interleaved local channels per clip.
       */
      private static float[][] load() {
         int[] frames=${ints(clips.map((c) => c.frames.length))};
         float[][] result=new float[frames.length][];
         try(var input=new java.io.DataInputStream(java.util.Objects.requireNonNull(
            Renderer.class.getResourceAsStream("/assets/${namespace}/motion.bin")))) {
            for(int c=0;c<frames.length;c++) {
               result[c]=new float[frames[c]*STRIDE];
               for(int i=0;i<result[c].length;i++) result[c][i]=input.readFloat();
            }
            return result;
         }catch(java.io.IOException error){throw new java.io.UncheckedIOException(error);}
      }

      /** Interpolate one local pose and blend it over a captured outgoing sample.
       * @param pose Destination local channels.
       * @param clip Bound animation or -1 for rest.
       * @param elapsed Milliseconds since the entry tick.
       * @param weight Contribution of this pose.
       */
      private static void sample(float[] pose,int clip,float elapsed,float weight) {
         float[] data=clip<0?null:SAMPLES[clip];
         float frame=0;
         if(data!=null) {
            float duration=${common}.Creature.DURATION[clip];
            boolean cycle=clip==${common}.Creature.IDLE || clip==${common}.Creature.WALK ||
               clip==${common}.Creature.PANIC || clip==${common}.Creature.SWIM;
            float time=cycle?elapsed%duration:Math.min(duration,elapsed);
            frame=time/duration*(data.length/STRIDE-1);
         }
         int low=(int)frame*STRIDE;
         int high=data==null?0:Math.min(low+STRIDE,data.length-STRIDE);
         float fraction=frame-(int)frame;
         for(int i=0;i<STRIDE;i++){
            float v=i%9>=6?1f:0f;
            if(data!=null) v=data[low+i]+(data[high+i]-data[low+i])*fraction;
            pose[i]+=(v-pose[i])*weight;
         }
      }

      /** Traverse and draw one rigid subtree in the current parent's coordinate system.
       * @param node Joint index, starting with the static root.
       * @param pose Interpolated local XYZ channels.
       * @param matrices Active model stack.
       * @param out Consumer for the model atlas.
       * @param light Packed world light at the entity.
       */
      private static void joint(int node,float[] pose,class_4587 matrices,class_4588 out,int light) {
         matrices.method_22903();
         try {
            int n=node*9;
            float[] p=PIVOTS[node];
            matrices.method_46416(p[0]+pose[n]/16,p[1]+pose[n+1]/16,p[2]+pose[n+2]/16);
            if(pose[n+3]!=0) matrices.method_22907(class_7833.field_40714.rotationDegrees(pose[n+3]));
            if(pose[n+4]!=0) matrices.method_22907(class_7833.field_40716.rotationDegrees(pose[n+4]));
            if(pose[n+5]!=0) matrices.method_22907(class_7833.field_40718.rotationDegrees(pose[n+5]));
            matrices.method_22905(pose[n+6],pose[n+7],pose[n+8]);
            matrices.method_46416(-p[0],-p[1],-p[2]);
            for(int box:BOXES[node]) {
               int first=box%16*192;
               draw(VERTICES[box/16],first,first+192,matrices,out,light);
            }
            for(int child:CHILDREN[node]) joint(child,pose,matrices,out,light);
         }finally{matrices.method_22909();}
      }

      /** Blend the outgoing pose into the active state over at most two ticks.
       * @param mob Instance owning the playback times.
       * @param delta Current tick fraction.
       * @param matrices Camera-relative stack.
       * @param out Texture vertex consumer.
       * @param light Packed world light.
       */
      private static void animate(${common}.Creature mob,float delta,class_4587 matrices,class_4588 out,int light) {
         float[] pose=new float[STRIDE];
         float elapsed=(mob.field_6012-mob.started+delta)*50f;
         float blend=mob.active<0?100f:Math.min(100f,${common}.Creature.DURATION[mob.active]*0.25f);
         if(elapsed<blend)sample(pose,mob.outgoing,(mob.started-mob.previousStart)*50f,1f);
         sample(pose,mob.active,elapsed,Math.min(1f,elapsed/blend));
         joint(0,pose,matrices,out,light);
      }`;
}
