// Runs the unit tests. On Windows, Vitest fails to load every test file when
// the working directory is spelled with a lowercase drive letter (d:\ instead
// of D:\), which some terminals do. This starts Vitest from the same folder
// with the drive letter in upper case.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const upper = (p) => p.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const cwd = upper(process.cwd());
// The path of Vitest itself needs the same spelling, or its modules load twice.
const vitest = upper(path.join(path.dirname(require.resolve('vitest/package.json')), 'vitest.mjs'));
const result = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(result.status ?? 1);
