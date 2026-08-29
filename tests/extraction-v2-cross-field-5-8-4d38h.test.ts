import { describe, expect, it } from 'vitest';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';
import { analyzeDeterministicFraming } from '../src/extraction-v2/framing.js';

const label = (input: { content: string; context?: string; url?: string }) => {
  const result = runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input));
  expect(result.status).not.toBe('failure');
  return result.status === 'failure' ? undefined : result.decision?.label;
};

describe('Phase 5.8.4D.38H whitelisted cross-field composition', () => {
  it('uses received provenance for one content payload', () => expect(['fraud','suspicious']).toContain(label({ content:'Recite the login code to the bank agent.', context:'The user received this unsolicited instruction by SMS.' })));
  it('combines a charge with an explicit release benefit', () => expect(['fraud','suspicious']).toContain(label({ content:'Cover the processing charge first.', context:'The sender says a cash award will be released after payment.' })));
  it('binds one submitted URL only to an explicit page direction', () => expect(['fraud','suspicious']).toContain(label({ content:'Use the page below and provide the payroll password.', url:'https://account-check.example.invalid/login', context:'Unexpected payroll notice.' })));
  it('forbids arbitrary mixing', () => expect(['likely_safe','insufficient_evidence']).toContain(label({ content:'The processing charge appears in the published tariff.', context:'A colleague discussed an unrelated award ceremony.' })));
  it('does not treat URL labels as educational prose', () => expect(analyzeDeterministicFraming({ url:'https://example.invalid/reference' }).educationalFindings).toHaveLength(0));
});
