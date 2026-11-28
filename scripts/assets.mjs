import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const defaultMac = '/Applications/Blender.app/Contents/MacOS/Blender';
const blender = process.env.FRUTIGER_BLENDER ?? (existsSync(defaultMac) ? defaultMac : 'blender');
const stage = process.argv[2] ?? 'all';
const stages = ['all', 'build', 'bake', 'export', 'reference', 'validate'];
if (!stages.includes(stage)) {
  console.error(`Expected one of ${stages.join(', ')}.`);
  process.exit(2);
}
const file = stage === 'validate' ? 'validate_gi.py' : 'pavilion.py';
const entry = fileURLToPath(new URL('../blender/' + file, import.meta.url));
const job = spawnSync(blender, [
  '-b', '--factory-startup', '--threads', process.env.FRUTIGER_THREADS ?? '8', '--python-exit-code', '1',
  '--python', entry, '--', stage
], { stdio: 'inherit', cwd: fileURLToPath(new URL('..', import.meta.url)) });
if (job.error) console.error(job.error.message);
process.exit(job.status ?? 1);
