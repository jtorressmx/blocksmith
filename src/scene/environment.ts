import {
   Box3,
   Color,
   DoubleSide,
   Mesh,
   PlaneGeometry,
   Scene,
   ShaderMaterial,
   Vector3,
} from 'three';

const skyVertex = `
   varying vec3 direction;
   void main() {
      vec3 eye = vec3(position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0);
      direction = transpose(mat3(viewMatrix)) * eye;
      gl_Position = vec4(position.xy, 1.0, 1.0);
   }
`;
const skyFragment = `
   uniform vec3 zenith;
   uniform vec3 haze;
   uniform vec3 floorColor;
   varying vec3 direction;
   void main() {
      float altitude = normalize(direction).y;
      vec3 sky = mix(haze, zenith, smoothstep(0.0, 0.7, altitude));
      gl_FragColor = vec4(mix(sky, floorColor, smoothstep(0.0, 0.8, -altitude)), 1.0);
      #include <colorspace_fragment>
   }
`;
const gridVertex = `
   varying vec3 point;
   void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      point = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
   }
`;
const gridFragment = `
   uniform vec3 ink;
   uniform float radius;
   uniform vec3 origin;
   varying vec3 point;
   float grid(vec2 coord) {
      vec2 width = max(fwidth(coord), vec2(0.0001));
      vec2 line = abs(fract(coord - 0.5) - 0.5) / width;
      return (1.0 - min(min(line.x, line.y), 1.0)) * (1.0 - smoothstep(0.18, 0.5, max(width.x, width.y)));
   }
   void main() {
      float fade = 1.0 - smoothstep(0.35, 1.0, length(point.xz - origin.xz) / radius);
      float strength = grid(point.xz) * 0.18 + grid(point.xz / 8.0) * 0.12;
      gl_FragColor = vec4(ink, fade * strength);
      #include <colorspace_fragment>
   }
`;

/**
 * Add a view-relative sky and an antialiased, fading unit grid at the build base.
 * @param scene Main viewport scene.
 * @param bounds Project bounds used to center and scale the grid.
 * @returns Visibility and GPU cleanup controls.
 */
export function environment(scene: Scene, bounds: Box3) {
   const sky = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
         vertexShader: skyVertex,
         fragmentShader: skyFragment,
         uniforms: {
            zenith: { value: new Color(0x85bbdf) },
            haze: { value: new Color(0xe8f1f4) },
            floorColor: { value: new Color(0xc0d0d7) },
         },
         depthWrite: false,
         depthTest: false,
      })
   );
   sky.frustumCulled = false;
   sky.renderOrder = -2;
   const center = bounds.getCenter(new Vector3());
   const radius = Math.max(32, bounds.getSize(new Vector3()).length() * 2.5);
   const plane = new Mesh(
      new PlaneGeometry(radius * 2, radius * 2),
      new ShaderMaterial({
         vertexShader: gridVertex,
         fragmentShader: gridFragment,
         uniforms: {
            ink: { value: new Color(0x546b78) },
            radius: { value: radius },
            origin: { value: center },
         },
         side: DoubleSide,
         depthWrite: false,
         transparent: true,
         forceSinglePass: true,
      })
   );
   plane.rotation.x = -Math.PI / 2;
   plane.position.set(center.x, bounds.min.y - 0.01, center.z);
   scene.add(sky, plane);

   /**
    * Release static backdrop resources. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      sky.geometry.dispose();
      sky.material.dispose();
      plane.geometry.dispose();
      plane.material.dispose();
   }

   return { plane, dispose };
}
