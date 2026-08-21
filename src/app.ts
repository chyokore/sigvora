import Fastify, { LogController, type FastifyLoggerOptions } from 'fastify';
import { ZodError } from 'zod';
import { analyzeByMode } from './analyzer.js';
import { ENGINE_VERSION, getOpenAIConfig } from './config.js';
import { analyzeInputSchema } from './schemas.js';
import { OpenAIAnalysisProvider } from './providers/openai.js';
import type { AnalysisProvider } from './providers/llm.js';
import { registerRuntimeV2Route, type RuntimeV2RouteOptions } from './routes/v2-fraud.js';
import {
  isRuntimeV2Path, safeSerializeFrameworkError, safeV2FrameworkLog,
} from './runtime-v2/http-safe-logger.js';

export interface BuildAppOptions {
  logger?: boolean | FastifyLoggerOptions;
  provider?: AnalysisProvider;
  allowEnvironmentProvider?: boolean;
  runtimeV2Enabled?: boolean;
  runtimeV2RouteOptions?: RuntimeV2RouteOptions;
}

function safeLoggerOptions(logger: BuildAppOptions['logger']): false | FastifyLoggerOptions {
  if (logger === undefined || logger === false) return false;
  const configured = logger === true ? {} : logger;
  // Fastify's type declaration models the shape of its default Error
  // serializer (including message/stack), while Pino permits a serializer to
  // return any JSON-safe object. This boundary intentionally returns less.
  return {
    ...configured,
    serializers: { ...configured.serializers, err: safeSerializeFrameworkError },
  } as unknown as FastifyLoggerOptions;
}

export function buildApp(options: BuildAppOptions = {}) {
  const app = Fastify({
    logger: safeLoggerOptions(options.logger),
    // Framework failures can occur before the V2 route context exists. Suppress
    // Fastify's Error-object logging for this path and replace it below with an
    // application-owned allowlist. V1 lifecycle logging remains enabled.
    logController: new LogController({ disableRequestLogging: (request) => isRuntimeV2Path(request) }),
  });
  app.addHook('onRequest', (request, _reply, done) => {
    if (isRuntimeV2Path(request)) request.log.info(safeV2FrameworkLog(request, undefined), 'Runtime V2 request received');
    done();
  });
  app.addHook('onError', (request, reply, error, done) => {
    const serialized = safeSerializeFrameworkError(error);
    const status = serialized.statusCode ?? (reply.statusCode >= 400 ? reply.statusCode : 500);
    if (isRuntimeV2Path(request)) request.log.warn(safeV2FrameworkLog(request, status, error), 'Runtime V2 framework request failed safely');
    done();
  });
  app.addHook('onResponse', (request, reply, done) => {
    if (isRuntimeV2Path(request)) request.log.info(safeV2FrameworkLog(request, reply.statusCode, undefined, reply.elapsedTime), 'Runtime V2 framework request completed');
    done();
  });
  app.get('/health', async () => ({ status: 'ok', service: 'sigvora', version: ENGINE_VERSION }));
  app.post('/v1/fraud/analyze', async (request, reply) => {
    try {
      const { mode, ...input } = analyzeInputSchema.parse(request.body);
      let provider = options.provider;
      if (mode !== 'deterministic' && !provider) {
        if (options.allowEnvironmentProvider === false) return reply.status(503).send({ error: 'provider_unavailable', message: `${mode} mode has no configured provider` });
        const config = getOpenAIConfig();
        if (!config.apiKey) return reply.status(503).send({ error: 'provider_unavailable', message: `${mode} mode requires OPENAI_API_KEY` });
        provider = new OpenAIAnalysisProvider(config);
      }
      return await analyzeByMode(input, mode, provider);
    }
    catch (error) {
      if (error instanceof ZodError) return reply.status(400).send({ error: 'invalid_request', message: 'Request validation failed', issues: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
      request.log.error({ error }, 'analysis provider failure');
      return reply.status(502).send({ error: 'provider_failure', message: 'Semantic analysis provider failed' });
    }
  });
  if (options.runtimeV2Enabled === true) void app.register(registerRuntimeV2Route, options.runtimeV2RouteOptions ?? {});
  return app;
}
