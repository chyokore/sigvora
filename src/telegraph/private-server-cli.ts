import { pathToFileURL } from 'node:url';
import {
  TELEGRAPH_PRIVATE_CONFIG_ERROR,
  TELEGRAPH_PRIVATE_STARTUP_ERROR,
  TelegraphPrivateServerError,
  loadTelegraphPrivateServerConfig,
  startTelegraphPrivateServer,
} from './private-server.js';

export async function runTelegraphPrivateServerCli(): Promise<void> {
  try {
    const config = loadTelegraphPrivateServerConfig(process.env);
    const server = await startTelegraphPrivateServer(config);
    process.stdout.write(`SIGVORA_TELEGRAPH_PRIVATE_READY host=${server.host} port=${server.port}\n`);
    let closing = false;
    const shutdown = async (): Promise<void> => {
      if (closing) return;
      closing = true;
      await server.close().catch(() => undefined);
      process.stdout.write('SIGVORA_TELEGRAPH_PRIVATE_STOPPED\n');
    };
    process.once('SIGTERM', () => { void shutdown(); });
    process.once('SIGINT', () => { void shutdown(); });
  } catch (error: unknown) {
    const code = error instanceof TelegraphPrivateServerError ? error.code : TELEGRAPH_PRIVATE_STARTUP_ERROR;
    process.stderr.write(`${code === TELEGRAPH_PRIVATE_CONFIG_ERROR ? TELEGRAPH_PRIVATE_CONFIG_ERROR : TELEGRAPH_PRIVATE_STARTUP_ERROR}\n`);
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) void runTelegraphPrivateServerCli();
