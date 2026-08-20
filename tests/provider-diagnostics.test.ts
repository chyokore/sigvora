import type OpenAI from 'openai';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { normalizeInput } from '../src/normalization.js';
import { extractSafeProviderDiagnostic } from '../src/providers/diagnostics.js';
import { OpenAIAnalysisProvider } from '../src/providers/openai.js';

const cases = [
  { name: 'authentication', status: 401, code: 'invalid_api_key', type: 'invalid_request_error', retryable: false },
  { name: 'permission', status: 403, code: 'permission_denied', type: 'invalid_request_error', retryable: false },
  { name: 'model missing', status: 404, code: 'model_not_found', type: 'invalid_request_error', retryable: false },
  { name: 'rate limit', status: 429, code: 'rate_limit_exceeded', type: 'rate_limit_error', retryable: true },
  { name: 'invalid request', status: 400, code: 'invalid_request_error', type: 'invalid_request_error', retryable: false },
] as const;

describe('safe provider diagnostics', () => {
  it.each(cases)('extracts $name without secrets', ({ status, code, type, retryable }) => {
    const error = Object.assign(new Error(`Bearer sk-secretvalue should not leak`), { status, code, type, requestID: 'req_safe_123' });
    const diagnostic = extractSafeProviderDiagnostic(error, 'http_request');
    expect(diagnostic).toEqual({
      error_class: 'Error', http_status: status, openai_error_code: code, error_type: type, request_id: 'req_safe_123',
      message: 'Bearer [REDACTED] should not leak', phase: 'http_request', retryable,
    });
    expect(diagnostic.message).not.toContain('sk-secretvalue');
  });
  it('classifies timeout and network failures as retryable', () => {
    const timeout = Object.assign(new Error('Request timed out'), { name: 'APIConnectionTimeoutError' });
    expect(extractSafeProviderDiagnostic(timeout, 'http_request')).toMatchObject({ error_class: 'Error', retryable: true, phase: 'http_request' });
  });
  it('classifies malformed Structured Output separately', async () => {
    const fake = { responses: { parse: vi.fn().mockResolvedValue({ output_parsed: null }) } } as unknown as OpenAI;
    const provider = new OpenAIAnalysisProvider({ apiKey: 'test-only', model: 'configured-model', timeoutMs: 50, maxRetries: 0 }, fake);
    const promise = provider.assess(normalizeInput({ content: 'hello' }), { signals: [], counterSignals: [], riskScore: 0 });
    await expect(promise).rejects.toMatchObject({ diagnostic: { phase: 'structured_output_parsing', retryable: false } });
  });
  it('classifies Zod validation failures separately', () => {
    const error = z.object({ value: z.string() }).safeParse({ value: 3 }).error;
    expect(extractSafeProviderDiagnostic(error, 'zod_validation')).toMatchObject({ error_class: 'ZodError', phase: 'zod_validation', retryable: false });
  });
  it('wraps HTTP failures with safe diagnostics', async () => {
    const apiError = Object.assign(new Error('No access'), { status: 403, code: 'permission_denied', type: 'invalid_request_error', requestID: 'req_403' });
    const fake = { responses: { parse: vi.fn().mockRejectedValue(apiError) } } as unknown as OpenAI;
    const provider = new OpenAIAnalysisProvider({ apiKey: 'test-only', model: 'configured-model', timeoutMs: 50, maxRetries: 0 }, fake);
    try { await provider.assess(normalizeInput({ content: 'hello' }), { signals: [], counterSignals: [], riskScore: 0 }); }
    catch (error) {
      expect(error).toMatchObject({ name: 'OpenAIProviderError', diagnostic: { http_status: 403, request_id: 'req_403', retryable: false } });
    }
  });
});
