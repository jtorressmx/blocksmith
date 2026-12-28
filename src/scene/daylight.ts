import {
   Box3,
   DirectionalLight,
   HemisphereLight,
   Mesh,
   PlaneGeometry,
   Scene,
   ShadowMaterial,
   Vector3,
} from 'three';

/**
 * Provide daylight and a softly shaded ground contact without a visible backdrop.
 * @param scene Scene receiving the lights.
 * @param bounds Occupied voxel bounds.
 * @param preview Whether to tune the shadow pass for a small gallery card.
 * @returns The cached sunlight shadow and resource cleanup.
 */
export function daylight(scene: Scene, bounds: Box3, preview: boolean) {
   const center = bounds.getCenter(new Vector3());
   const radius = bounds.getSize(new Vector3()).length() * 0.56 + 1;
   const sky = new HemisphereLight(0xf1f7ff, 0xffefda, 1.95);
   const sun = new DirectionalLight(0xfff2d8, 2.45);
   sun.target.position.copy(center);
   sun.position
      .set(-0.52, 1, 0.72)
      .normalize()
      .multiplyScalar(radius * 2)
      .add(center);
   sun.castShadow = true;
   const shadow = sun.shadow;
   shadow.autoUpdate = false;
   shadow.needsUpdate = true;
   shadow.camera.left = shadow.camera.bottom = -radius;
   shadow.camera.right = shadow.camera.top = radius;
   shadow.camera.far = radius * 5;
   shadow.camera.updateProjectionMatrix();
   shadow.mapSize.setScalar(preview ? 1024 : 2048);
   shadow.radius = preview ? 4 : 3;
   shadow.normalBias = Math.min(0.06, radius * 0.001);
   shadow.bias = -0.00015;

   const floor = new Mesh(
      new PlaneGeometry(radius * 5, radius * 5),
      new ShadowMaterial({ color: 0x1c2731, opacity: preview ? 0.24 : 0.17, depthWrite: false })
   );
   floor.rotation.x = -Math.PI / 2;
   floor.position.set(center.x, bounds.min.y - 0.015, center.z);
   floor.receiveShadow = true;
   floor.renderOrder = -1;
   scene.add(sky, sun.target, sun, floor);

   /**
    * Detach the lights and release the shadow target and floor. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      scene.remove(sky, sun.target, sun, floor);
      shadow.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
   }

   return { shadow, dispose };
}
