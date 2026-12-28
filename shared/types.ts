export type Point = [number, number, number];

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

export type Installation = { id: string; dataVersion: number; source: string; count: number };

export type BlockInfo = {
   id: string;
   name: string;
   properties: Record<string, string[]>;
   defaults: Record<string, string>;
};

export type Project = {
   id: string;
   name: string;
   version: string;
   updated: number;
   created: number;
   count: number;
   size: Point;
   revision: number;
   snapshot: number;
   canUndo: boolean;
};

export type Build = Project & {
   support?: SupportReview;
   palette: string[];
   blocks: [number, number, number, number][];
};
