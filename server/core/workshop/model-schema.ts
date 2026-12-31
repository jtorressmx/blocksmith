import { z } from 'zod';

import { animations } from '../../../shared/animation-schema.ts';
import { surface } from '../../../shared/cuboids.ts';
import { sides } from '../../../shared/faces.ts';
import { modConfiguration } from '../../../shared/mod-rules.ts';
import {
   type Appearance,
   appearance,
   AppearanceError,
   categories,
   type ModelFamily,
} from '../../../shared/model-family.ts';
import { modelPlan } from '../../../shared/model-plan.ts';
import { soundLinks, sounds } from '../../../shared/sound-schema.ts';
import { visuals } from '../../../shared/visual-schema.ts';
import { type VoxelDesign, VoxelError, voxelFrame } from '../../../shared/voxels.ts';
import { UserError } from '../limits.ts';
import { name } from '../../mcp/protocol.ts';

const coordinate = z.int().min(0).max(127);
const length = z.int().min(1).max(128);
const at = z.tuple([coordinate, coordinate, coordinate]).describe('Minimum corner [x,y,z].');
export const modelSize = z.tuple([length, length, length]);
export const modelStyle = z
   .enum(['minecraft', 'free'])
   .describe(
      'Minecraft uses textured cuboids, 16 pixels per block and rigid motion. Use free for unconstrained voxel art. Omit to keep the previous style.'
   );
export const modelStage = z
   .enum(['sketch', 'final'])
   .describe('Use sketch for a work in progress or final for a completed gallery model.');
export const modelId = z
   .uuid()
   .describe('Family UUID from list_models or publish_model. The base model retains this UUID.');
export const modelRevision = z
   .int()
   .positive()
   .describe('Current model revision from inspect_model.');
export const modelTarget = z.strictObject({ id: modelId, revision: modelRevision });
export const palette = z.record(
   z.string().regex(/^[a-zA-Z0-9]$/),
   z.string().regex(/^#[0-9a-fA-F]{6}$/)
);
const box = z.strictObject({
   at,
   color: z
      .string()
      .regex(/^[a-zA-Z0-9-]$/)
      .describe('Palette key, or - to erase.'),
   size: modelSize.optional().describe('Filled XYZ dimensions. Omit for a single voxel.'),
});
const stamp = z.strictObject({
   at,
   rows: z
      .array(z.string().regex(/^[a-zA-Z0-9.-]{1,128}$/))
      .min(1)
      .max(128)
      .describe('Equal-width rows. Use palette keys, . to skip, - to erase.'),
   plane: z
      .enum(['xy', 'xz', 'zy'])
      .optional()
      .describe(
         'Columns go right along X or Z. Rows run top to bottom (-Y) or back to front (+Z) for xz. Default xy.'
      ),
   depth: length.optional().describe('Extrude along the remaining positive axis. Default 1.'),
});
export const faceRows = z
   .array(z.string().regex(/^[a-zA-Z0-9]{1,128}$/))
   .min(1)
   .max(128);
const cuboid = z.strictObject({
   at,
   size: modelSize,
   color: z
      .string()
      .regex(/^[a-zA-Z0-9]$/)
      .describe('Solid fill and region key. Face pixels do not change ownership.'),
   faces: z
      .partialRecord(z.enum([...sides, 'sides']), faceRows)
      .optional()
      .describe(
         'Rows seen from outside. South is front. Up starts at north. Use sides for the four vertical faces of a square footprint. Each named face overrides its default. Exactly one palette key per pixel.'
      ),
});
const canvas = {
   size: modelSize.describe('Canvas [width,height,depth], at most 262144 cells. +Y up, +Z front.'),
   palette: palette.describe('One letter or digit per opaque sRGB color, e.g. {"A":"#FFAA32"}.'),
};
export const modelDesign = z.union([
   z.strictObject({
      ...canvas,
      cuboids: z
         .array(cuboid)
         .min(1)
         .max(128)
         .describe(
            'Non-overlapping cuboids at 16 px per block. Choose the canvas from the intended dimensions. Check the selected export profile separately.'
         ),
   }),
   z.strictObject({
      ...canvas,
      steps: z
         .array(
            z.strictObject({
               label: name.describe('Internal geometry group name.'),
               paint: z
                  .array(z.union([box, stamp]))
                  .min(1)
                  .max(2048),
            })
         )
         .min(1)
         .max(128)
         .describe(
            'Ordered editing operations. Each group must leave geometry. Only the final shape is displayed.'
         ),
   }),
]);

const detail = z.string().trim().min(1).max(500);
const notes = z.array(detail).min(1).max(24);
export const purpose = z.strictObject({
   represents: detail.optional().describe('What this element represents.'),
   use: detail.optional().describe('Intended use, not an executable behavior.'),
   category: z
      .union([z.enum(categories), z.strictObject({ other: name, reason: detail })])
      .optional(),
   interactions: notes.optional().describe('Intended interactions in the player’s language.'),
   target: z
      .strictObject({
         edition: z.enum(['java', 'bedrock']).optional(),
         version: z
            .string()
            .trim()
            .regex(/^[a-zA-Z0-9][a-zA-Z0-9._+ -]{0,79}$/)
            .optional()
            .describe('Requested release without an edition prefix. No installation required.'),
      })
      .optional()
      .describe('Record the requested edition, release or both. Omit an undecided target.'),
   pending: notes.optional().describe('Decisions still open. Leave unknown fields unset.'),
});
const memberId = z
   .string()
   .regex(/^[a-z][a-z0-9_-]{0,47}$/)
   .describe('Stable family-local key. Keep on rename. The key base is reserved.');
const member = { id: memberId, name, description: detail.optional() };
const colors = palette.describe('Override existing color keys without repeating geometry.');

const coordinate3 = z.number().min(-4096).max(4096);
const position = z.tuple([coordinate3, coordinate3, coordinate3]);
const factor = z.number().min(0.01).max(100);
const channel = {
   kind: z.enum(['rotation', 'translation', 'scale']),
   axis: z.enum(['x', 'y', 'z']),
};
const part = z.strictObject({
   ...member,
   role: detail.optional(),
   parentId: memberId.optional(),
   regions: z
      .array(
         z.strictObject({
            at,
            size: modelSize,
            keys: z
               .string()
               .regex(/^[A-Za-z0-9]{1,62}$/)
               .optional(),
         })
      )
      .min(1)
      .max(128)
      .optional()
      .describe(
         'Union of rest-grid boxes [at,at+size), optionally filtered by palette symbols. Occupied cells can have one owner. Omit for a transform node.'
      ),
   rest: z
      .strictObject({
         position: position.optional(),
         rotation: position.optional(),
         scale: z.tuple([factor, factor, factor]).optional(),
      })
      .optional()
      .describe(
         'Local frame relative to parent: translation in pixels, intrinsic XYZ degrees, positive scale. Does not displace the original rest voxels.'
      ),
   pivot: position
      .optional()
      .describe(
         'Pivot in absolute rest model pixels. Defaults to the global origin of the rest frame.'
      ),
   motion: z
      .array(z.strictObject({ ...channel, min: coordinate3, max: coordinate3 }))
      .min(1)
      .max(9)
      .optional()
      .describe(
         'Allowed local offsets. Include zero for degrees or pixels, one for scale factors (0.01 to 100).'
      ),
   anchors: z
      .array(z.strictObject({ id: memberId, name, position }))
      .min(1)
      .max(32)
      .optional()
      .describe('Unique attachment points in absolute rest model pixels. They follow their part.'),
});
const parts = z.array(part).min(1).max(128);
export const structure = z
   .strictObject({ parts })
   .describe(
      'Optional hierarchy of rigid parts. Unclaimed voxels stay fixed. Coordinates use +X right, +Y up, +Z front.'
   );
export const editParts = parts.describe(
   'Upsert complete base part definitions by ID, preserving all other parts and the base geometry.'
);
export const pixelsPerBlock = z
   .number()
   .min(0.01)
   .max(4096)
   .describe(
      'Intended physical pixels per Minecraft block. Independent of framing and static export conventions.'
   );
export const pose = z
   .array(z.strictObject({ ...channel, partId: memberId, value: coordinate3 }))
   .max(1152)
   .describe(
      'Temporary local joint offsets. Omit for rest. Rotations are XYZ degrees around the part pivot.'
   );
export const partId = memberId.describe(
   'Part to isolate in the PNG. Other parts still contribute inherited transforms.'
);
const rig = {
   structure: structure
      .nullable()
      .optional()
      .describe('Omit to inherit base, null for fixed geometry, or define a complete hierarchy.'),
   partOverrides: parts
      .optional()
      .describe('Replace specific inherited parts by ID instead of supplying a whole structure.'),
};
export const variants = z
   .array(
      z.union([
         z.strictObject({ ...member, ...rig, design: modelDesign }),
         z.strictObject({ ...member, ...rig, colors }),
         z.strictObject({
            ...member,
            ...rig,
            patch: z
               .array(z.union([box, stamp]))
               .min(1)
               .max(2048)
               .describe(
                  'Paint or erase only changed cells over the base using its palette and canvas.'
               ),
         }),
      ])
   )
   .max(16)
   .describe('Alternative geometry, small geometry patches or recolorings of the base.');
const references = z.array(memberId).min(1).max(128);
const applicability = z
   .array(memberId)
   .min(1)
   .max(17)
   .describe('Allowed variant IDs including base. Omit for all.');
const modelIdRef = memberId.describe(
   'Render this local variant or base instead of the selected geometry.'
);
const condition = z.strictObject({
   ...member,
   variantId: memberId
      .optional()
      .describe('Legacy fixed variant. Prefer variantIds for reusable conditions.'),
   variantIds: applicability.optional(),
   modelId: modelIdRef.optional(),
   colors: colors.optional(),
   overrides: z
      .array(
         z.strictObject({
            variantId: memberId,
            modelId: modelIdRef.optional(),
            colors: colors.optional(),
         })
      )
      .min(1)
      .max(17)
      .optional()
      .describe(
         'Per-variant exceptions. Each supplied field replaces the corresponding shared field.'
      ),
});
export const states = z
   .array(condition)
   .max(32)
   .describe(
      'Static conditions shared across compatible variants. Reference a different form with modelId if needed.'
   );
export const events = z
   .array(
      z.strictObject({
         ...member,
         conditions: notes.optional(),
         variantIds: applicability.optional(),
         stateIds: references.optional(),
         partIds: references.optional(),
         anchorIds: references.optional(),
      })
   )
   .max(64)
   .describe(
      'Declarative events justified by purpose. Reference parts and anchors present in every applicable appearance. No executable code.'
   );
export const selection = z
   .union([
      z.strictObject({ variantId: memberId, stateId: memberId.optional() }),
      z.strictObject({ stateId: memberId }),
   ])
   .describe(
      'Select a variant, a state or both. State alone uses its first allowed variant or base.'
   );
export const storedFamily = z.strictObject({
   format: z.union([
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
      z.literal(6),
      z.literal(7),
      z.literal(8),
   ]),
   style: modelStyle.optional(),
   visuals: visuals.optional(),
   sounds: sounds.optional(),
   soundLinks: soundLinks.optional(),
   animations: animations.optional(),
   design: modelDesign,
   purpose: purpose.optional(),
   plan: modelPlan.optional(),
   mod: modConfiguration.optional(),
   variants,
   states,
   structure: structure.optional(),
   events: events.optional(),
   pixelsPerBlock: pixelsPerBlock.optional(),
});

/** Resolve the exact geometry and colors for a review, publication check or export.
 * @param family Parsed editable family, published or private.
 * @param selection Variant or condition within that family, omitted for the base.
 * @returns Resolved design and references, or a public validation failure.
 */
export function selectModel(family: ModelFamily, selection?: Appearance) {
   try {
      return appearance(family, selection);
   } catch (error) {
      if (error instanceof AppearanceError) throw new UserError(error.message);
      throw error;
   }
}

/** Check face dimensions, palette references and editing limits before rendering or persistence.
 * @param design Parsed voxel design with bounded integers and palette symbols.
 * @returns The final frame or a public model validation error.
 */
export function checkDesign(design: VoxelDesign) {
   if (Buffer.byteLength(JSON.stringify(design)) > 512 * 1024)
      throw new UserError('La definición del modelo supera los 512 KiB.');
   if ('cuboids' in design) {
      for (const [index, box] of design.cuboids.entries()) {
         if (box.faces?.sides && box.size[0] !== box.size[2])
            throw new UserError('Usa caras individuales si el ancho y el fondo son distintos.');
         for (const side of sides) {
            const { rows, width, height } = surface(box, side);
            if (!rows) continue;
            if (rows.length !== height || rows.some((row) => row.length !== width))
               throw new UserError(
                  'El prisma ' +
                     (index + 1) +
                     ' requiere ' +
                     width +
                     ' × ' +
                     height +
                     ' píxeles en ' +
                     side +
                     '.'
               );
            for (const row of rows)
               for (const key of row)
                  if (!Object.hasOwn(design.palette, key))
                     throw new UserError('Falta el color «' + key + '» en la cara ' + side + '.');
         }
      }
   }
   try {
      return voxelFrame(design);
   } catch (error) {
      if (error instanceof VoxelError) throw new UserError(error.message);
      throw error;
   }
}
