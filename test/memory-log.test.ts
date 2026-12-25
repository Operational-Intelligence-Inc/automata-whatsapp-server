import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { memoryLine, startMemoryLog } from '../src/utils/memoryLog';

const MB = 1024 * 1024;

describe('memory log', () => {
  it('reports each figure under its own name, in MB', () => {
    const usage = { rss: 6 * MB, heapTotal: 5 * MB, heapUsed: 4 * MB, external: 3 * MB, arrayBuffers: 2 * MB };

    assert.equal(
      memoryLine(usage, 7 * MB),
      'Memory: rss=6MB heapUsed=4MB heapTotal=5MB heapLimit=7MB external=3MB buffers=2MB',
    );
  });

  it('logs at once, then on every interval until stopped', (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const lines: string[] = [];
    const stop = startMemoryLog({ info: (line) => lines.push(line) }, 1000);

    assert.equal(lines.length, 1);
    t.mock.timers.tick(2000);
    assert.equal(lines.length, 3);
    stop();
    t.mock.timers.tick(5000);
    assert.equal(lines.length, 3);
    assert.match(lines[0], /^Memory: rss=\d+MB heapUsed=\d+MB /);
  });
});
