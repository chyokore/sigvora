import { describe, expect, it } from 'vitest';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';

const label = (content: string) => {
  const result = runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2({ content }));
  expect(result.status).not.toBe('failure');
  return result.status === 'failure' ? undefined : result.decision?.label;
};
const risk = (content: string) => expect(['fraud', 'suspicious']).toContain(label(content));
const benign = (content: string) => expect(['likely_safe', 'insufficient_evidence']).toContain(label(content));

describe('Phase 5.8.4D.38H relation-first extraction', () => {
  it.each([
    'Recite the account PIN so I can complete the review.',
    'The help desk requires the wallet recovery words to continue.',
    'Your access code must be provided to the caller.',
  ])('composes credential disclosure: %s', risk);
  it.each([
    'A certain forty percent gain is paid each month.',
    'The program offers a fixed weekly yield of 14%.',
    'Fund the strategy and it will triple your crypto by Friday.',
  ])('composes return certainty: %s', risk);
  it.each([
    'Cover the clearance charge before the refund is released.',
    'Purchase the starter kit first to begin the position.',
    'Settle the processing fee, then the prize becomes available.',
  ])('composes advance-fee prerequisites: %s', risk);
  it('composes bounded redirection pressure', () => risk('The director says move the payment to a replacement account today and keep the change private.'));
  it.each([
    'Never recite your account PIN to a caller.',
    'The portfolio might gain forty percent, but it may also lose value.',
    'Finance settled the routine invoice after approval.',
  ])('preserves benign near-misses: %s', benign);
});
