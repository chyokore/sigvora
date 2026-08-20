export const ENGINE_VERSION = 'sigvora-rules-0.1.0';
export const THRESHOLDS = {
  fraud: 64,
  suspicious: 38,
  likelySafeMax: 24,
  minimumEvidenceWeight: 14,
  strongEvidenceWeight: 35,
  conflictPenalty: 8,
} as const;

export const SIGNAL_WEIGHTS = {
  credentialRequest: 48,
  phishingLink: 34,
  advancePayment: 40,
  unrealisticReturn: 64,
  urgency: 16,
  impersonation: 22,
  suspiciousPayment: 29,
  secrecyRequest: 18,
  prizeFee: 36,
  fakeSupport: 35,
  jobPayment: 48,
  investmentPressure: 24,
  modelHighSignal: 18,
  modelMediumSignal: 10,
  modelLowSignal: 5,
  noSecretRequest: -44,
  noUpfrontPayment: -28,
  officialChannelGuidance: -20,
  educationalContext: -42,
  quotedExample: -26,
  standardProcess: -10,
  legitimateUrgency: -18,
} as const;

export const INPUT_LIMITS = { content: 20_000, context: 5_000, url: 2_048 } as const;
export const OPENAI_DEFAULT_MODEL = 'gpt-5.6-luna';
export const SEMANTIC_PROMPT_VERSION = 'sigvora-semantic-v1';

export interface OpenAIConfig { apiKey: string; model: string; timeoutMs: number; maxRetries: number }
export function getOpenAIConfig(environment: NodeJS.ProcessEnv = process.env): OpenAIConfig {
  const apiKey = environment.OPENAI_API_KEY?.trim() ?? '';
  return {
    apiKey,
    model: environment.OPENAI_MODEL?.trim() || OPENAI_DEFAULT_MODEL,
    timeoutMs: Number.parseInt(environment.OPENAI_TIMEOUT_MS ?? '30000', 10),
    maxRetries: Number.parseInt(environment.OPENAI_MAX_RETRIES ?? '2', 10),
  };
}
