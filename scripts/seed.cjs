const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const compile = spawnSync(
  process.execPath,
  [
    path.join(root, 'node_modules', 'typescript', 'lib', 'tsc.js'),
    '-p',
    path.join(root, 'tsconfig.json'),
    '--pretty',
    'false',
  ],
  { cwd: root, stdio: 'inherit' },
);
if (compile.status !== 0) {
  process.exit(compile.status === null ? 1 : compile.status);
}

const seeded = spawnSync(
  process.execPath,
  [path.join(root, 'dist', 'src', 'seed', 'main.js')],
  { cwd: root, stdio: 'inherit' },
);
process.exit(seeded.status === null ? 1 : seeded.status);
