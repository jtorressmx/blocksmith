import type { Installation } from './types.ts';

export type Setup = {
   locale: string | null;
   versions: Installation[];
   languages: Record<string, { code: string; label: string }[]>;
   templates: Record<string, string[]>;
   path: string;
   node: string;
   mcp: string;
   desktop: boolean;
   release: string;
};
