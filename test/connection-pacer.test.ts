import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { ConnectionPacer } from '../src/api/integrations/channel/whatsapp/connection-pacer';

const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');

describe('ConnectionPacer', () => {
  it('starts the first at once and the rest one per gap, in order', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const pacer = new ConnectionPacer(50);
    const started: number[] = [];

    for (let i = 0; i < 4; i++) pacer.schedule(() => started.push(i));

    assert.deepEqual(started, [0]);
    t.mock.timers.tick(49);
    assert.deepEqual(started, [0]);
    t.mock.timers.tick(1);
    assert.deepEqual(started, [0, 1]);
    t.mock.timers.tick(50);
    t.mock.timers.tick(50);
    assert.deepEqual(started, [0, 1, 2, 3]);
  });

  it('skips a cancelled start without leaving a gap for it', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const pacer = new ConnectionPacer(50);
    const started: string[] = [];

    pacer.schedule(() => started.push('a'));
    const cancel = pacer.schedule(() => started.push('b'));
    pacer.schedule(() => started.push('c'));
    cancel();
    t.mock.timers.tick(50);

    assert.deepEqual(started, ['a', 'c']);
  });

  it('starts at once again after a quiet period, and still spaces a start made from within a start', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const pacer = new ConnectionPacer(50);
    const started: string[] = [];

    pacer.schedule(() => started.push('a'));
    t.mock.timers.tick(50);
    pacer.schedule(() => {
      started.push('b');
      pacer.schedule(() => started.push('c'));
    });

    assert.deepEqual(started, ['a', 'b']);
    t.mock.timers.tick(50);
    assert.deepEqual(started, ['a', 'b', 'c']);
  });
});

describe('container command', () => {
  it('runs the same command as start:prod, which the container does not use', () => {
    const command = JSON.parse(read('package.json')).scripts['start:prod'];

    assert.match(command, /--network-family-autoselection-attempt-timeout=\d+/);
    assert.ok(read('Dockerfile').includes(`exec ${command}"`));
  });
});
