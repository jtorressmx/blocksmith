import type { Layers } from './layers.ts';
import type { Overworld } from './overworld.ts';
import type { Edition } from './versions.ts';
import type { ModelReference, WorkshopPalette } from './workshop-placement.ts';

export type Point = [number, number, number];
export type Corners = { from: Point; to: Point };
type Place = { id: string; name: string; note?: string };
export type Zone = Place & Corners;
export type Waypoint = Place & { at: Point };
export type ProjectMap = {
   format: 'blocksmith.map';
   version: 1;
   minAppVersion?: string;
   zones: Zone[];
   points: Waypoint[];
};

export type SupportReview = {
   count: number;
   examples: { id: string; position: Point; issue: string }[];
};

export type Face = {
   vertices: Point[];
   uv: [number, number][];
   texture: string;
   cull?: Point;
   tint?: number;
   moving?: boolean;
   shade?: boolean;
   ambientOcclusion?: boolean;
   light?: number;
   fluid?: 'water' | 'lava' | 'waterlogged';
};

export type CollisionBox = [
   minX: number,
   minY: number,
   minZ: number,
   maxX: number,
   maxY: number,
   maxZ: number,
];

export type Model = {
   faces: Face[];
   opaque: boolean;
   collision: CollisionBox[];
   emission: number;
   filter: number;
   lightMask?: number;
};

export type Installation = { id: string; release: string; source: string; count: number } & (
   { edition: 'java'; dataVersion: number } | { edition: 'bedrock'; blockVersion: number }
);

export type BlockInfo = {
   id: string;
   name: string;
   properties: Record<string, string[]>;
   defaults: Record<string, string>;
   bedrock?: Pick<BlockInfo, 'id' | 'properties' | 'defaults'>;
};

export type Project = {
   world?: Overworld;
   id: string;
   name: string;
   version: string;
   edition: Edition;
   release: string;
   updated: number;
   created: number;
   count: number;
   size: Point;
   revision: number;
   snapshot: number;
   canUndo: boolean;
};

export const species = [
   'cow',
   'pig',
   'sheep',
   'chicken',
   'cat',
   'villager',
   'armor_stand',
   'minecart',
   'bee',
   'wolf',
   'iron_golem',
   'snow_golem',
   'horse',
   'goat',
   'rabbit',
   'fox',
] as const;
export type Mob = { id: (typeof species)[number]; position: Point; yaw: number };
export const frames = ['item_frame', 'glow_item_frame'] as const;
export const facings = ['down', 'up', 'north', 'south', 'west', 'east'] as const;
export type Frame = {
   id: (typeof frames)[number];
   position: Point;
   facing: (typeof facings)[number];
   item?: string;
   rotation?: number;
};
export type Entity = Mob | Frame;
export type Figure = Entity | { model: ModelReference; position: Point; yaw: number };

export type Build = Project & {
   excavated?: number[];
   builtWithMcp?: string;
   layers?: Layers;
   map?: ProjectMap;
   agentPlaces?: string[];
   entities?: Figure[];
   workshop?: WorkshopPalette;
   guideRevision?: number;
   support?: SupportReview;
   stackSizes?: Record<string, number>;
   palette: string[];
   blocks: [number, number, number, number][];
};
