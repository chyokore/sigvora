import Fastify from 'fastify';
import { ZodError } from 'zod';
import { analyzeByMode } from './analyzer.js';
import { ENGINE_VERSION, getOpenAIConfig } from './config.js';
import { analyzeInputSchema } from './schemas.js';
import { OpenAIAnalysisProvider } from './providers/openai.js';
import type { AnalysisProvider } from './providers/llm.js';
import { registerRuntimeV2Route, type RuntimeV2RouteOptions } from './routes/v2-fraud.js';

export function buildApp(options: { logger?: boolean; provider?: AnalysisProvider; allowEnvironmentProvider?: boolean; runtimeV2Enabled?: boolean; runtimeV2RouteOptions?: RuntimeV2RouteOptions } = {}) {
  const app = Fastify({ logger: options.logger ?? false });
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
