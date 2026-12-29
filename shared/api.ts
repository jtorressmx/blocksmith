import type { Installation, Project } from './types.ts';

export type McpStatus = 'connected' | 'planning' | 'drafting';
export type LibraryProject = Project & { mcpStatus?: McpStatus };

export const manualProjectCreation = {
   enabled: false,
   disabledMessage: 'La creación manual de proyectos está desactivada temporalmente.',
};

export type Setup = {
   locale: string | null;
   versions: Installation[];
   languages: Record<string, { code: string; label: string }[]>;
   templates: Record<string, string[]>;
   path: string;
   desktop: boolean;
   release: string;
};
