import type { modCatalogs } from './mod-releases.ts';
export type SpaceTarget = (typeof modCatalogs)[number]['id'];
export type ProjectSpace = { id: string; name: string; target: SpaceTarget; version: string };
export type SpaceSource = { kind: 'build' | 'model'; id: string; revision: number };
export type SpaceChoice = SpaceSource & { name: string };
export type SpaceDirectory = { spaces: ProjectSpace[]; targets: SpaceTarget[] };
