import {
   BufferAttribute,
   BufferGeometry,
   Color,
   DataTexture,
   DoubleSide,
   DynamicDrawUsage,
   Matrix4,
   Mesh,
   MeshBasicMaterial,
   NearestFilter,
   type OrthographicCamera,
   Vector3,
} from 'three';

import type { Structure } from '../../../shared/model-parts.ts';
import type { Point } from '../../../shared/types.ts';
import { type Mote, type VisualFrame, visualEngine } from '../../../shared/visual-engine.ts';
import type { Material, Sprite, Visuals } from '../../../shared/visual-schema.ts';
import type { voxelMeshes } from './voxelMesh.ts';

type Piece = ReturnType<typeof voxelMeshes>[number] & { transform?: Matrix4 };
const identity = new Matrix4();
const sides = ['-x', '+x', '-y', '+y', '-z', '+z'] as const;
const capacity = 4096;

/** Find the center of an exposed voxel face from opposite vertices.
 * @param piece Rest mesh.
 * @param i Face index.
 * @param out Reusable vector.
 * @returns The rest-space face center.
 */
function face(piece: Piece, i: number, out: Vector3) {
   const a = piece.positions,
      j = i * 12;
   return out.set((a[j] + a[j + 6]) / 2, (a[j + 1] + a[j + 7]) / 2, (a[j + 2] + a[j + 8]) / 2);
}

/** Resolve a union of intersecting masks once per geometry and material.
 * @param piece Rigid group.
 * @param material Palette, region and direction selectors.
 * @returns Indices of matching visible faces.
 */
function mask(piece: Piece, material: Material) {
   const point = new Vector3(),
      matches: number[] = [];
   for (let i = 0; i < piece.pigments.length; i++) {
      const value = piece.pigments[i],
         side = value % 6;
      face(piece, i, point);
      if (side % 2) point.setComponent(side >> 1, point.getComponent(side >> 1) - 0.5);
      point.floor();
      if (
         material.regions.some(
            (r) =>
               (!r.partId || r.partId === piece.id) &&
               (!r.faces || r.faces.includes(sides[side])) &&
               (!r.symbols || r.symbols.includes(String.fromCharCode(Math.floor(value / 6)))) &&
               (!r.at ||
                  r.at.every(
                     (x, k) =>
                        point.getComponent(k) >= x && point.getComponent(k) < x + (r.size?.[k] ?? 0)
                  ))
         )
      )
         matches.push(i);
   }
   return Uint32Array.from(matches);
}

/** Create a nearest-sampled atlas including soft localized halos and pixel stars.
 * @param library Family pixel art.
 * @param sprites Verified external images by local texture ID.
 * @returns Single RGBA atlas and UV rectangles.
 */
function atlasOf(library: Visuals, sprites: Map<string, Sprite>) {
   const side = 512,
      rgba = new Uint8Array(side * side * 4);
   const frames = new Map<string, number[]>();
   /** Pack one sprite in its own 64-pixel cell.
    * @param id Sprite ID.
    * @param width Pixel columns.
    * @param height Pixel rows.
    * @param sample Callback receiving column, row and linear RGBA byte offset in the source.
    * @returns Nothing.
    */
   function pack(
      id: string,
      width: number,
      height: number,
      sample: (x: number, y: number, i: number) => number[]
   ) {
      const slot = frames.size,
         x0 = (slot % 8) * 64,
         y0 = Math.floor(slot / 8) * 64;
      for (let y = 0; y < height; y++)
         for (let x = 0; x < width; x++)
            rgba.set(
               sample(x, y, 4 * (y * width + x)),
               4 * ((y0 + height - y - 1) * side + x0 + x)
            );
      frames.set(id, [
         (x0 + 0.001) / side,
         (y0 + 0.001) / side,
         (x0 + width - 0.001) / side,
         (y0 + height - 0.001) / side,
      ]);
   }
   pack('', 1, 1, () => [255, 255, 255, 255]);
   pack(':glow', 32, 32, (x, y) => [
      255,
      255,
      255,
      Math.round(165 * Math.max(0, 1 - Math.hypot(x - 15.5, y - 15.5) / 16) ** 2),
   ]);
   pack(':spark', 7, 7, (x, y) => [
      255,
      255,
      255,
      x === 3 || y === 3 || Math.abs(x - 3) + Math.abs(y - 3) < 3 ? 255 : 0,
   ]);
   for (const t of library.textures ?? []) {
      const sprite = sprites.get(t.id),
         rows = t.rows;
      if (sprite)
         pack(t.id, sprite.width, sprite.height, (_x, _y, i) =>
            Array.from(sprite.rgba.subarray(i, i + 4))
         );
      else if (rows)
         pack(t.id, rows[0].length, rows.length, (x, y) => {
            const c = t.palette?.[rows[y][x]];
            return c
               ? [
                    parseInt(c.slice(1, 3), 16),
                    parseInt(c.slice(3, 5), 16),
                    parseInt(c.slice(5), 16),
                    255,
                 ]
               : [0, 0, 0, 0];
         });
   }
   return { side, rgba, frames };
}

/** Bind a single sorted dynamic quad batch and reusable emission buffers to one appearance.
 * @param library Published or private definitions.
 * @param size Canvas dimensions in pixels.
 * @param structure Resolved hierarchy.
 * @param variantId Selected variant ID.
 * @param stateId Selected condition.
 * @param pieces Geometry owners with model-space matrices, optionally prefixed by a view fit.
 * @param sprites Decoded textures keyed by ID.
 * @returns Shared evaluator, rendering batch, software atlas, reset and disposal.
 */
export function visualScene(
   library: Visuals,
   size: Point,
   structure: Structure | undefined,
   variantId: string,
   stateId: string | undefined,
   pieces: Piece[],
   sprites: Map<string, Sprite>
) {
   const sample = visualEngine(library, size, structure, { variantId, stateId }, (id, u) => {
      const piece = pieces.find((p) => p.id === id);
      if (piece) return face(piece, Math.floor(u * piece.pigments.length), new Vector3());
   });
   const atlas = atlasOf(library, sprites);
   const texture = new DataTexture(atlas.rgba, atlas.side, atlas.side);
   texture.magFilter = texture.minFilter = NearestFilter;
   texture.needsUpdate = true;
   const material = new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      map: texture,
      depthWrite: false,
      side: DoubleSide,
   });
   material.forceSinglePass = true;
   const geometry = new BufferGeometry();
   const position = new BufferAttribute(new Float32Array(capacity * 12), 3).setUsage(
      DynamicDrawUsage
   );
   const color = new BufferAttribute(new Float32Array(capacity * 16), 4).setUsage(DynamicDrawUsage);
   const uv = new BufferAttribute(new Float32Array(capacity * 8), 2).setUsage(DynamicDrawUsage);
   geometry.setAttribute('position', position);
   geometry.setAttribute('color', color);
   geometry.setAttribute('uv', uv);
   const indices = new Uint16Array(capacity * 6);
   for (let i = 0; i < capacity; i++) {
      const k = 4 * i;
      indices.set([k, k + 1, k + 2, k, k + 2, k + 3], 6 * i);
   }
   geometry.setIndex(new BufferAttribute(indices, 1));
   const mesh = new Mesh(geometry, material);
   mesh.frustumCulled = false;
   mesh.visible = false;
   mesh.renderOrder = 5;
   const owners = new Uint16Array(capacity);
   const groups = pieces.map((piece) => ({
      piece,
      base: piece.geometry.getAttribute('color').array.slice(),
      masks: new Map<string, Uint32Array>(),
      dirty: false,
   }));
   /** Clear all transient contributions before changing appearance. No inputs.
    * @returns Nothing.
    */
   function reset() {
      mesh.visible = false;
      for (const g of groups)
         if (g.dirty) {
            const attr = g.piece.geometry.getAttribute('color');
            attr.array.set(g.base);
            attr.needsUpdate = true;
            g.dirty = false;
         }
   }
   /** Tint selected surfaces without changing the original model. Build a camera-sorted quad stream.
    * @param frame Direct time sample.
    * @param camera Current orthographic camera.
    * @param view Optional display fit applied once after model-space simulation.
    * @returns Active quad count for software drawing.
    */
   function draw(frame: VisualFrame, camera: OrthographicCamera, view = identity) {
      reset();
      const motes = frame.motes.slice(),
         lights = frame.lights.slice();
      const inverse = view.clone().invert(),
         point = new Vector3();
      const transform = new Map<Piece, Matrix4>();
      for (const { piece } of groups)
         transform.set(piece, inverse.clone().multiply(piece.transform ?? identity));
      /** Add one bounded RGB contribution to four shared face corners.
       * @param piece Target geometry.
       * @param i Face ordinal.
       * @param rgb Display-space color.
       * @param strength Combined intensity.
       * @returns Nothing.
       */
      function add(piece: Piece, i: number, rgb: Color, strength: number) {
         const attr = piece.geometry.getAttribute('color');
         const start = i * 4;
         const r = Math.min(1, attr.getX(start) + rgb.r * strength),
            g = Math.min(1, attr.getY(start) + rgb.g * strength),
            b = Math.min(1, attr.getZ(start) + rgb.b * strength);
         for (let j = start; j < start + 4; j++) attr.setXYZ(j, r, g, b);
      }
      for (const f of frame.fields) {
         const m = f.material;
         for (const group of groups) {
            const { piece, masks } = group;
            let faces = masks.get(m.id);
            if (!faces) {
               faces = mask(piece, m);
               masks.set(m.id, faces);
            }
            if (faces.length === 0) continue;
            const matrix = transform.get(piece) ?? identity;
            const center = new Vector3();
            let total = 0;
            for (const i of faces) {
               face(piece, i, point);
               const wave = m.waveMs
                  ? Math.min(1, Math.max(0, (f.age - (m.waveMs * point.y) / size[1]) / 100))
                  : 1;
               const strength = f.intensity * f.opacity * wave;
               add(piece, i, f.color, strength);
               center.addScaledVector(point, strength);
               total += strength;
            }
            group.dirty = true;
            if (!total) continue;
            center.multiplyScalar(1 / total).applyMatrix4(matrix);
            if (m.lightRadius && lights.length < 6)
               lights.push({ ...f, position: center, radius: m.lightRadius });
            if (m.glow) {
               const stride = Math.max(1, Math.ceil(faces.length / 8));
               for (let j = 0; j < faces.length && motes.length < 1152; j += stride) {
                  const i = faces[j],
                     side = piece.pigments[i] % 6;
                  face(piece, i, point);
                  const wave = m.waveMs
                     ? Math.min(1, Math.max(0, (f.age - (m.waveMs * point.y) / size[1]) / 100))
                     : 1;
                  if (!wave) continue;
                  point.setComponent(
                     side >> 1,
                     point.getComponent(side >> 1) + (side % 2 ? 0.04 : -0.04)
                  );
                  motes.push({
                     ...f,
                     position: point.clone().applyMatrix4(matrix),
                     rotation: 0,
                     shape: 'glow',
                     scale: new Vector3().setScalar(m.glow * 2),
                     opacity: f.opacity * 0.65 * wave,
                  });
               }
            }
         }
      }
      for (const g of groups) {
         if (lights.length) {
            const { piece } = g,
               mat = transform.get(piece) ?? identity;
            for (let i = 0; i < piece.pigments.length; i++) {
               face(piece, i, point).applyMatrix4(mat);
               for (const light of lights) {
                  const distance =
                     point.distanceToSquared(light.position) / (light.radius * light.radius);
                  if (distance < 1)
                     add(
                        piece,
                        i,
                        light.color,
                        0.65 * light.intensity * light.opacity * (1 - Math.sqrt(distance)) ** 2
                     );
               }
            }
            g.dirty = true;
         }
         if (g.dirty) g.piece.geometry.getAttribute('color').needsUpdate = true;
      }
      const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion),
         up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion),
         eye = new Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
      motes.sort((a, b) => a.position.dot(eye) - b.position.dot(eye));
      let count = 0,
         owner = 0,
         particle = 0;
      /** Append one parallelogram with consistent projected winding.
       * @param m Particle attributes.
       * @param center Center position.
       * @param a First full edge.
       * @param b Second full edge.
       * @param shade Directional tint for fragments.
       * @returns Nothing.
       */
      function quad(m: Mote, center: Vector3, a: Vector3, b: Vector3, shade = 1) {
         if (count >= capacity) return;
         const tex =
            m.texture ?? (m.shape === 'glow' ? ':glow' : m.shape === 'spark' ? ':spark' : '');
         const rect = atlas.frames.get(tex) ?? atlas.frames.get('');
         if (!rect) return;
         const [x, y, u, v] = rect;
         owners[count] = owner;
         const k = count * 4;
         const gain = shade * m.intensity;
         for (let j = 0; j < 4; j++) {
            const high = j >= 2,
               far = j === 1 || j === 2;
            point
               .copy(center)
               .addScaledVector(a, far ? 0.5 : -0.5)
               .addScaledVector(b, high ? 0.5 : -0.5)
               .applyMatrix4(view);
            position.setXYZ(k + j, point.x, point.y, point.z);
            uv.setXY(k + j, far ? u : x, high ? v : y);
            color.setXYZW(
               k + j,
               Math.min(1, m.color.r * gain),
               Math.min(1, m.color.g * gain),
               Math.min(1, m.color.b * gain),
               Math.min(1, m.opacity * (m.shape === 'glow' ? gain : 1))
            );
         }
         count++;
      }
      for (const m of motes) {
         if (!m.opacity || !m.intensity) continue;
         owner = m.shape === 'glow' || m.end ? 0 : ++particle;
         const pos = m.position;
         if (m.end) {
            const a = m.end.clone().sub(pos),
               b = eye.clone().cross(a).setLength(m.scale.y);
            quad(m, m.end.clone().lerp(pos, 0.5), a, b);
         } else if (m.shape === 'cube' || m.shape === 'shard') {
            const axes = [
               new Vector3(m.scale.x, 0, 0),
               new Vector3(0, m.scale.y, 0),
               new Vector3(0, 0, m.scale.z),
            ];
            for (const a of axes) a.applyAxisAngle(new Vector3(0, 0, 1), m.rotation);
            for (let i = 0; i < 3; i++) {
               const sign = axes[i].dot(eye) > 0 ? 1 : -1;
               quad(
                  m,
                  pos.clone().addScaledVector(axes[i], 0.5 * sign),
                  axes[(i + 1) % 3].clone().multiplyScalar(sign),
                  axes[(i + 2) % 3],
                  [0.76, 1, 0.9][i]
               );
            }
         } else {
            const a =
               m.orientation === 'yz'
                  ? new Vector3(0, 1, 0)
                  : m.orientation && m.orientation !== 'camera'
                    ? new Vector3(1, 0, 0)
                    : right.clone();
            const b =
               m.orientation === 'xy'
                  ? new Vector3(0, 1, 0)
                  : m.orientation && m.orientation !== 'camera'
                    ? new Vector3(0, 0, 1)
                    : up.clone();
            const normal = a.clone().cross(b);
            if (normal.dot(eye) < 0) a.negate();
            quad(
               m,
               pos,
               a.applyAxisAngle(normal, m.rotation).multiplyScalar(m.scale.x),
               b.applyAxisAngle(normal, m.rotation).multiplyScalar(m.scale.y)
            );
         }
      }
      geometry.setDrawRange(0, count * 6);
      mesh.visible = count > 0;
      for (const attr of [position, color, uv]) {
         attr.clearUpdateRanges();
         attr.addUpdateRange(0, count * 4 * attr.itemSize);
         attr.needsUpdate = true;
      }
      return count;
   }
   /** Release all CPU-visible overrides and GPU resources. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      reset();
      mesh.removeFromParent();
      texture.dispose();
      geometry.dispose();
      material.dispose();
   }
   return { sample, draw, mesh, atlas, dispose, reset, position, color, uv, owners };
}

/** Blend sorted transparent quads against the same opaque depth buffer used for voxels.
 * @param batch Prepared shared geometry and sprite atlas.
 * @param count Active quads.
 * @param camera Orthographic model camera.
 * @param target Output RGBA and depth buffers.
 * @param target.width Pixel width.
 * @param target.height Pixel height.
 * @param target.data Straight-alpha RGBA.
 * @param target.depth Model NDC depth.
 * @param budget Maximum fragment tests.
 * @returns Visible quad count and explicit degradation.
 */
export function rasterEffects(
   batch: ReturnType<typeof visualScene>,
   count: number,
   camera: OrthographicCamera,
   target: { width: number; height: number; data: Uint8ClampedArray; depth: Float32Array },
   budget = 4000000
) {
   const { width, height, data, depth } = target,
      { position, color, uv, atlas } = batch;
   let visible = 0;
   const particles = new Set<number>();
   const a = new Vector3(),
      u = new Vector3(),
      v = new Vector3();
   /** Project a batch vertex to raster coordinates.
    * @param p Scratch target.
    * @param i Vertex number.
    * @returns Projected target.
    */
   function project(p: Vector3, i: number) {
      p.fromBufferAttribute(position, i).project(camera);
      p.x = ((1 + p.x) * width) / 2;
      p.y = ((1 - p.y) * height) / 2;
      return p;
   }
   for (let k = 0; k < count; k++) {
      const i = k * 4;
      project(a, i);
      project(u, i + 1).sub(a);
      project(v, i + 3).sub(a);
      const area = u.x * v.y - u.y * v.x;
      if (Math.abs(area) < 1e-7) continue;
      const x0 = Math.max(0, Math.floor(a.x + Math.min(0, u.x) + Math.min(0, v.x))),
         x1 = Math.min(width, Math.ceil(a.x + Math.max(0, u.x) + Math.max(0, v.x)));
      const y0 = Math.max(0, Math.floor(a.y + Math.min(0, u.y) + Math.min(0, v.y))),
         y1 = Math.min(height, Math.ceil(a.y + Math.max(0, u.y) + Math.max(0, v.y)));
      if (x0 >= x1 || y0 >= y1) continue;
      budget -= (x1 - x0) * (y1 - y0);
      if (budget < 0) return { visible, visibleParticles: particles.size, truncated: true };
      let drawn = false;
      for (let y = y0; y < y1; y++)
         for (let x = x0; x < x1; x++) {
            const dx = x + 0.5 - a.x,
               dy = y + 0.5 - a.y;
            const s = (dx * v.y - dy * v.x) / area,
               t = (dy * u.x - dx * u.y) / area;
            const j = y * width + x;
            if (s < 0 || t < 0 || s >= 1 || t >= 1 || a.z + s * u.z + t * v.z >= depth[j]) continue;
            const tx = Math.floor((uv.getX(i) * (1 - s) + s * uv.getX(i + 2)) * atlas.side),
               ty = Math.floor((uv.getY(i) * (1 - t) + t * uv.getY(i + 2)) * atlas.side);
            const source = 4 * (ty * atlas.side + tx);
            const alpha = (color.getW(i) * atlas.rgba[source + 3]) / 255;
            if (!alpha) continue;
            const prior = (data[4 * j + 3] / 255) * (1 - alpha),
               out = alpha + prior;
            for (let l = 0; l < 3; l++)
               data[4 * j + l] =
                  (alpha * atlas.rgba[source + l] * color.getComponent(i, l) +
                     prior * data[4 * j + l]) /
                  out;
            data[4 * j + 3] = 255 * out;
            drawn = true;
         }
      if (drawn) {
         visible++;
         if (batch.owners[k]) particles.add(batch.owners[k]);
      }
   }
   return { visible, visibleParticles: particles.size, truncated: false };
}
