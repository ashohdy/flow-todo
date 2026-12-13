// Builds dist/Flow-Setup-<version>.exe. NSIS can't read files past Windows' 260-character path
// limit, so from a deep folder this maps a spare drive letter to the project for the build and
// removes it afterwards.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
let cwd = root, drive = '';
if (root.length > 90) {
  drive = 'RQPONMLKJIHGT'.split('').map(l => `${l}:`).find(d => !existsSync(`${d}\\`));
  if (!drive) throw new Error('No free drive letter to shorten the build path. Move the project to a shorter folder.');
  execFileSync('subst', [drive, root]);
  cwd = `${drive}\\`;
  console.log(`Building through ${drive} (the project path is long)`);
}
try {
  const r = spawnSync('npx', ['electron-builder', '--win', 'nsis', '--x64', '--publish', 'never'], { cwd, stdio: 'inherit', shell: true });
  process.exitCode = r.status ?? 1;
} finally {
  if (drive) execFileSync('subst', [drive, '/D']);
}
