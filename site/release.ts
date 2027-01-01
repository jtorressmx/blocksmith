import { projectLinks } from '../shared/github.ts';

export const release = {
   version: '2.21.0',
   mcp: '7.0.0',
   storage: 6,
};

export const releaseNotes = projectLinks.repository + '/releases/tag/v' + release.version;
