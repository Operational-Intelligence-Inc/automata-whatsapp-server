import { getHeapStatistics } from 'v8';

/**
 * Prometheus lines for this process's memory (see #161). The names are the ones prom-client uses, so stock Node.js
 * dashboards read them. Heap and buffers are reported apart because a V8 heap limit only bounds the heap.
 */
export function processMemoryMetrics(
  usage: NodeJS.MemoryUsage = process.memoryUsage(),
  heapLimitBytes: number = getHeapStatistics().heap_size_limit,
): string[] {
  const gauges: [name: string, help: string, value: number][] = [
    ['process_resident_memory_bytes', 'Resident memory size in bytes.', usage.rss],
    ['nodejs_heap_size_total_bytes', 'V8 heap reserved, in bytes.', usage.heapTotal],
    ['nodejs_heap_size_used_bytes', 'V8 heap in use, in bytes, garbage not yet collected included.', usage.heapUsed],
    ['nodejs_heap_size_limit_bytes', 'V8 heap size limit in bytes.', heapLimitBytes],
    ['nodejs_external_memory_bytes', 'Memory outside the V8 heap held by JS objects, in bytes.', usage.external],
    ['nodejs_array_buffers_bytes', 'Buffers and ArrayBuffers in bytes, part of external memory.', usage.arrayBuffers],
  ];

  return gauges.flatMap(([name, help, value]) => [
    `# HELP ${name} ${help}`,
    `# TYPE ${name} gauge`,
    `${name} ${value}`,
  ]);
}
