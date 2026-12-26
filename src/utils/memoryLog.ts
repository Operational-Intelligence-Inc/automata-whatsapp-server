import { getHeapStatistics } from 'v8';

const MEMORY_LOG_INTERVAL_MS = 5 * 60 * 1000;

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))}MB`;

/**
 * One line with this process's memory. Heap and buffers are apart because a V8 heap limit only bounds the heap.
 * heapUsed includes garbage not yet collected; buffers are part of external.
 */
export function memoryLine(
  usage: NodeJS.MemoryUsage = process.memoryUsage(),
  heapLimitBytes: number = getHeapStatistics().heap_size_limit,
): string {
  return (
    `Memory: rss=${mb(usage.rss)} heapUsed=${mb(usage.heapUsed)} heapTotal=${mb(usage.heapTotal)} ` +
    `heapLimit=${mb(heapLimitBytes)} external=${mb(usage.external)} buffers=${mb(usage.arrayBuffers)}`
  );
}

/** Logs the process's memory now and every 5 minutes (see #161). Returns a function that stops it. */
export function startMemoryLog(
  logger: { info(value: string): void },
  intervalMs: number = MEMORY_LOG_INTERVAL_MS,
): () => void {
  logger.info(memoryLine());
  const timer = setInterval(() => logger.info(memoryLine()), intervalMs);
  // Never keeps the process alive on its own.
  timer.unref?.();

  return () => clearInterval(timer);
}
