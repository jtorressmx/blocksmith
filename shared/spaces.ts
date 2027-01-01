import type { Project } from './types.ts';
import type { ModelSummary } from './voxels.ts';
import type { modCatalogs } from './mod-releases.ts';
export type SpaceTarget = (typeof modCatalogs)[number]['id'];
export type ProjectSpace = { id: string; name: string; target: SpaceTarget; version: string };
export type SpaceRemoval = {
   token: string;
   builds: number;
   models: number;
   libraries: number;
   plans: number;
};
export type RemovalMode = 'keep' | 'delete';
export type SpaceDirectory = { spaces: ProjectSpace[]; targets: SpaceTarget[] };
export type LibraryContents = {
   space: ProjectSpace | null;
   builds: Project[];
   models: ModelSummary[];
};
export type LibraryIndex = SpaceDirectory & { contents: LibraryContents[] };
