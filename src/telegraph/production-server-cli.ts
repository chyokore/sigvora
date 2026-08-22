import { pathToFileURL } from 'node:url';
import { TelegraphProductionConfigError } from './production-config.js';
import { loadTelegraphProductionRuntimeConfig } from './production-runtime-config.js';
import { createTelegraphProductionWorkerPool } from './production-worker-pool.js';
import { startTelegraphProductionServer, TELEGRAPH_PRODUCTION_STARTUP_ERROR } from './production-server.js';

export async function runTelegraphProductionServerCli(): Promise<void> {
  try {
    const config = loadTelegraphProductionRuntimeConfig(process.env);
    const execution = createTelegraphProductionWorkerPool(config.execution);
    await execution.whenReady().catch(async (error: unknown) => { await execution.close(); throw error; });
    const server = await startTelegraphProductionServer(config.transport, {
      execute: execution.execute,
      isReady: execution.isReady,
      closeExecution: execution.close,
    });
    process.stdout.write(`SIGVORA_TELEGRAPH_PRODUCTION_READY host=${server.host} port=${server.port}\n`);
    let closing = false;
    const shutdown = async (): Promise<void> => {
      if (closing) return;
      closing = true;
      await server.close().catch(() => undefined);
      process.stdout.write('SIGVORA_TELEGRAPH_PRODUCTION_STOPPED\n');
    };
    process.once('SIGTERM', () => { void shutdown(); });
    process.once('SIGINT', () => { void shutdown(); });
  } catch (error: unknown) {
    const code = error instanceof TelegraphProductionConfigError ? error.code : TELEGRAPH_PRODUCTION_STARTUP_ERROR;
    process.stderr.write(`${code}\n`);
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) void runTelegraphProductionServerCli();
