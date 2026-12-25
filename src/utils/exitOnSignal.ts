import { Logger } from '@config/logger.config';

// Exit with code 0 when asked to stop. Without a handler, a stop signal ends Node with a failure code (143), or is
// ignored when Node is PID 1 in a container until the platform kills it (137). Railway reports both as a crash.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    new Logger('SERVER').info(`${signal} received, shutting down`);
    process.exit(0);
  });
}
