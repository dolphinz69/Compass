import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

test('compiled Vercel functions and their dependencies load under native Node ESM', () => {
  const build = mkdtempSync(resolve('node_modules/.compass-node-'));
  try {
    const functions = ['status', 'generate', 'evaluate'];
    execFileSync(process.execPath, [
      resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig',
      '--target', 'ES2022', '--module', 'NodeNext', '--strict', '--skipLibCheck',
      '--types', 'node', '--rootDir', '.', '--outDir', build,
      ...functions.map(name => 'api/assessments/' + name + '.ts'),
    ], { stdio: 'inherit' });

    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { pathToFileURL } from 'node:url';
      for (const file of process.argv.slice(1)) {
        const handler = (await import(pathToFileURL(file).href)).default;
        assert.equal(typeof handler, 'function');
      }
    `, ...functions.map(name => join(build, 'api', 'assessments', name + '.js'))], {
      env: { ...process.env, NODE_OPTIONS: '', VERCEL: '1', NODE_ENV: 'production' },
      stdio: 'inherit',
    });
  } finally {
    if (dirname(build) === resolve('node_modules')) rmSync(build, { recursive: true, force: true });
  }
});
