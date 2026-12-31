import type { TerrainSupport } from './overworld.ts';
import type { ProjectSpace } from './spaces.ts';
import type { Installation, Project } from './types.ts';

export type McpStatus = 'connected' | 'planning' | 'drafting';
export type LibraryProject = Project & { mcpStatus?: McpStatus };

export const manualProjectCreation = {
   enabled: false,
   disabledMessage: 'La creación manual de proyectos está desactivada temporalmente.',
};

export const bedrockLinks = {
   license: 'https://www.minecraft.net/en-us/eula',
   privacy: 'https://go.microsoft.com/fwlink/?LinkId=521839',
};

export type Setup = {
   space: ProjectSpace | null;
   locale: string | null;
   versions: Installation[];
   languages: Record<string, { code: string; label: string }[]>;
   templates: Record<string, string[]>;
   bedrockServer: {
      version: string;
      installed: boolean;
      supported: boolean;
      managed: boolean;
      external: boolean;
   };
   terrain: Record<string, TerrainSupport | undefined>;
   path: string;
   desktop: boolean;
   release: string;
   mcpBuild: string;
};
