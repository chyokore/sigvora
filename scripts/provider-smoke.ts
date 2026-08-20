import 'dotenv/config';
import { performance } from 'node:perf_hooks';
import { getOpenAIConfig } from '../src/config.js';
import { normalizeInput } from '../src/normalization.js';
import { OpenAIProviderError } from '../src/providers/diagnostics.js';
import { OpenAIAnalysisProvider } from '../src/providers/openai.js';

const config = getOpenAIConfig();
console.log(`OPENAI_API_KEY present: ${config.apiKey ? 'yes' : 'no'}`);
console.log(`Configured model: ${config.model}`);
console.log(`Timeout: ${config.timeoutMs}ms`);
console.log(`Retry limit: ${config.maxRetries}`);
if (!config.apiKey) {
  console.error('Provider smoke test failed: OPENAI_API_KEY is required.');
  process.exitCode = 1;
} else {
  const provider = new OpenAIAnalysisProvider(config);
  const input = normalizeInput({ content: 'Urgent: send your seed phrase to support so we can restore your fictional AcmeWallet account.' });
  const started = performance.now();
  try {
    const assessment = await provider.assess(input, { signals: [], counterSignals: [], riskScore: 0 });
    console.log('Provider smoke test: SUCCESS');
    console.log(`Validated assessment: ${JSON.stringify(assessment, null, 2)}`);
    console.log(`Usage: ${JSON.stringify(provider.getUsage())}`);
    console.log(`Latency: ${(performance.now() - started).toFixed(1)}ms`);
  } catch (error) {
    console.error('Provider smoke test: FAILED');
    if (error instanceof OpenAIProviderError) console.error(`Safe diagnostic: ${JSON.stringify(error.diagnostic, null, 2)}`);
    else console.error('Safe diagnostic: {"error_class":"Unknown","message":"Unclassified provider failure"}');
    console.error(`Usage: ${JSON.stringify(provider.getUsage())}`);
    console.error(`Latency: ${(performance.now() - started).toFixed(1)}ms`);
    process.exitCode = 1;
  }
}
