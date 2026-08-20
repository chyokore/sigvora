import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type OpenAI from 'openai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeInput } from '../src/normalization.js';
import { SEMANTIC_PROMPT_VERSION } from '../src/config.js';
import { CachedAnalysisProvider } from '../src/providers/cache.js';
import { OpenAIAnalysisProvider } from '../src/providers/openai.js';
import type { AnalysisProvider } from '../src/providers/llm.js';

const assessment = { suggested_label: 'suspicious', confidence: 0.72, concise_reason: 'Context warrants review.', additional_signals: [], counter_signals: [], uncertainty: ['Sender identity is unknown.'] } as const;
const directories: string[] = [];
afterEach(async () => { for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true }); });

describe('OpenAI structured provider and local cache', () => {
  it('validates parsed Responses API output and records token usage', async () => {
    const parse = vi.fn().mockResolvedValue({ output_parsed: assessment, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } });
    const fake = { responses: { parse } } as unknown as OpenAI;
    const provider = new OpenAIAnalysisProvider({ apiKey: 'test-only', model: 'configured-model', timeoutMs: 50, maxRetries: 0 }, fake);
    await expect(provider.assess(normalizeInput({ content: 'hello' }), { signals: [], counterSignals: [], riskScore: 0 })).resolves.toMatchObject(assessment);
    expect(provider.getUsage()).toMatchObject({ requests: 1, successes: 1, failures: 0, totalTokens: 15 });
    expect(parse).toHaveBeenCalledOnce();
  });
  it('rejects malformed parsed provider output', async () => {
    const fake = { responses: { parse: vi.fn().mockResolvedValue({ output_parsed: { suggested_label: 'safe' } }) } } as unknown as OpenAI;
    const provider = new OpenAIAnalysisProvider({ apiKey: 'test-only', model: 'configured-model', timeoutMs: 50, maxRetries: 0 }, fake);
    await expect(provider.assess(normalizeInput({ content: 'hello' }), { signals: [], counterSignals: [], riskScore: 0 })).rejects.toMatchObject({ diagnostic: { phase: 'zod_validation', retryable: false } });
  });
  it('caches by input, evidence, model, and prompt version', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sigvora-cache-test-')); directories.push(directory);
    const assess = vi.fn().mockResolvedValue(assessment);
    const inner: AnalysisProvider = { name: 'test', model: 'model-a', assess };
    const cached = new CachedAnalysisProvider(inner, directory, SEMANTIC_PROMPT_VERSION);
    const input = normalizeInput({ content: 'hello' }); const evidence = { signals: [], counterSignals: [], riskScore: 0 };
    await cached.assess(input, evidence); await cached.assess(input, evidence);
    expect(assess).toHaveBeenCalledOnce();
    const changed = new CachedAnalysisProvider({ ...inner, model: 'model-b' }, directory, SEMANTIC_PROMPT_VERSION);
    await changed.assess(input, evidence);
    expect(assess).toHaveBeenCalledTimes(2);
    const files = await readFile(join(directory, `${cached.cacheKey(input, evidence)}.json`), 'utf8');
    expect(files).not.toContain('test-only');
  });
  it('never calls a real paid API in unit tests', () => expect(process.env.SIGVORA_RUN_PAID_EVAL).not.toBe('true'));
});
