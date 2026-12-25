import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { processMemoryMetrics } from '../src/utils/process-memory-metrics';

describe('processMemoryMetrics', () => {
  it('reports each figure under its own name', () => {
    const lines = processMemoryMetrics({ rss: 6, heapTotal: 5, heapUsed: 4, external: 3, arrayBuffers: 2 }, 7);

    assert.deepEqual(
      lines.filter((line) => !line.startsWith('#')),
      [
        'process_resident_memory_bytes 6',
        'nodejs_heap_size_total_bytes 5',
        'nodejs_heap_size_used_bytes 4',
        'nodejs_heap_size_limit_bytes 7',
        'nodejs_external_memory_bytes 3',
        'nodejs_array_buffers_bytes 2',
      ],
    );
  });

  it('reads the live process by default', () => {
    for (const line of processMemoryMetrics().filter((l) => !l.startsWith('#'))) {
      assert.match(line, /^[a-z_]+ \d+$/);
    }
  });
});
