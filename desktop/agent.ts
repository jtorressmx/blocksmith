import manifest from '../package.json' with { type: 'json' };

// Keep client registrations stable while each release loads its own server and design guide.
const entry = new URL('./' + manifest.version + '/mcp.mjs', import.meta.url);
await import(entry.href);
