import type { modCatalogs } from './mod-releases.ts';
export type SpaceTarget = (typeof modCatalogs)[number]['id'];
export type ProjectSpace = { id: string; name: string; target: SpaceTarget; version: string };
export type SpaceDirectory = { spaces: ProjectSpace[]; assigned: string; targets: SpaceTarget[] };
