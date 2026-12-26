import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import test from 'node:test';

const MODULE = join(__dirname, '../src/utils/exitOnSignal.ts');

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  test(`${signal} ends the process with code 0`, { timeout: 30_000 }, async () => {
    const script = `require(${JSON.stringify(MODULE)}); setInterval(() => {}, 1000); console.log('ready');`;
    const child = spawn(process.execPath, ['--require', 'tsx/cjs', '-e', script], {
      env: { ...process.env, AUTHENTICATION_API_KEY: 'test-key' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exited = once(child, 'exit');
    const started = await Promise.race([once(child.stdout, 'data').then(() => true), exited.then(() => false)]);
    assert.ok(started, 'the child process ended before it was ready');

    child.kill(signal);
    const [code, killedBy] = await exited;

    assert.equal(killedBy, null);
    assert.equal(code, 0);
  });
}
