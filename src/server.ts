import 'dotenv/config';
import { buildApp } from './app.js';
import { assertRuntimeV2DevelopmentAccess, loadRuntimeV2HttpConfig } from './runtime-v2/http-config.js';

import { handleStartupFailure } from './startup.js';

export async function bootstrap(): Promise<void> {
  const port = Number.parseInt(process.env.PORT ?? '3000', 10);
  const host = process.env.HOST ?? '0.0.0.0';
  const runtimeV2 = loadRuntimeV2HttpConfig(process.env);
  assertRuntimeV2DevelopmentAccess(runtimeV2, process.env, host);
  const app = buildApp({
    logger: true,
    runtimeV2Enabled: runtimeV2.runtimeV2Enabled,
    runtimeV2RouteOptions: { maxConcurrency: runtimeV2.maxConcurrency, deadlineMs: runtimeV2.deadlineMs },
  });
  app.log.info({ runtimeV2Enabled: runtimeV2.runtimeV2Enabled }, 'Runtime V2 HTTP configuration loaded');
  await app.listen({ port, host });
}

void bootstrap().catch(handleStartupFailure);
