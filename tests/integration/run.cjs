// Launches a real VS Code extension host with the built extension and runs
// tests/integration/suite.cjs inside it.
//
//   node tests/integration/run.cjs            download a stable VS Code build and test against it
//   VSCODE_EXECUTABLE=<path> node ...         test against an editor that is already installed
//
// A throwaway profile is used either way, so your own editor settings,
// extensions and stored API keys are not touched.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { runTests } = require('@vscode/test-electron');

async function main() {
  const root = path.resolve(__dirname, '..', '..');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'promptpolish-test-'));
  // The suite writes its tally here. Without it, an editor that exits before
  // running anything (exit code 0) would look like a pass.
  const resultFile = path.join(profile, 'result.json');
  // A small project for the tests that look at files: two source files, in a Git repository when git is installed.
  const workspace = path.join(profile, 'project');
  fs.mkdirSync(path.join(workspace, 'src', 'components'), { recursive: true });
  fs.mkdirSync(path.join(workspace, 'utils'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'src', 'components', 'UserCard.tsx'), 'export const UserCard = () => null;\n');
  fs.writeFileSync(path.join(workspace, 'utils', 'formatter.ts'), 'export const format = (value: string) => value;\n');
  let hasGit = '0';
  try {
    require('node:child_process').execFileSync('git', ['init', '--initial-branch=pp-test-branch'], { cwd: workspace, stdio: 'ignore' });
    hasGit = '1';
  } catch {
    // No git on this machine: the Git test reports itself as skipped.
  }
  const options = {
    extensionDevelopmentPath: root,
    extensionTestsEnv: {
      PROMPTPOLISH_TEST_RESULT: resultFile,
      PROMPTPOLISH_TEST_PROGRESS: process.env.PROMPTPOLISH_TEST_PROGRESS || '',
      PROMPTPOLISH_TEST_GIT: hasGit,
    },
    extensionTestsPath: path.join(__dirname, 'suite.cjs'),
    launchArgs: [
      workspace,
      `--user-data-dir=${path.join(profile, 'user')}`,
      `--extensions-dir=${path.join(profile, 'extensions')}`,
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
    ],
  };
  if (process.env.VSCODE_EXECUTABLE) {
    options.vscodeExecutablePath = process.env.VSCODE_EXECUTABLE;
  }
  try {
    await runTests(options);
    if (!fs.existsSync(resultFile)) {
      throw new Error('The editor exited without running the tests. Close other test windows and run again.');
    }
    const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
    if (result.failed > 0 || result.passed === 0) {
      throw new Error(result.passed + ' passed, ' + result.failed + ' failed');
    }
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

main().catch((err) => {
  console.error('Integration tests failed:', err && err.message ? err.message : err);
  process.exit(1);
});
