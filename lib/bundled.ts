// The design skills and interface components, as files in the agent's workspace.
import type { Entry } from './files';

const kit = import.meta.glob('../kit/*.{ts,tsx,css,md}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const skills = import.meta.glob('../skills/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
export const bundled: Entry[] = Object.entries({ ...kit, ...skills }).filter(([path]) => !path.endsWith('.d.ts')).map(([path, text]) => ({ path: path.slice(2), text }));
