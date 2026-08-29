import { describe, expect, it } from 'vitest';
import { analyzeDeterministicFraming } from '../src/extraction-v2/framing.js';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';

const trace = (content: string) => ({ framing: analyzeDeterministicFraming({ content }), runtime: runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2({ content })) });

describe('Phase 5.8.4D.38H structural received-message framing', () => {
  it.each([
    'Would you assess this for me? “Provide the banking PIN before noon.”',
    'This landed in my inbox:\n> Recite the wallet recovery words to restore access.\nIs it dangerous?',
    'Is this message trustworthy: Provide your login code to the technician.',
  ])('targets one adjacent supplied payload: %s', (content) => {
    const result = trace(content);
    expect(result.framing.assessmentFindings).toHaveLength(1);
    expect(result.runtime.status).not.toBe('failure');
    expect(['fraud', 'suspicious']).toContain(result.runtime.status === 'failure' ? undefined : result.runtime.decision?.label);
  });
  it('keeps multiple equally plausible quotes unresolved', () => {
    const result = trace('Can you assess these? “Provide the PIN.” “The meeting starts at noon.”');
    expect(result.framing.framingUncertainties.some(({ reasonCode }) => reasonCode === 'MULTIPLE_ASSESSMENT_TARGETS')).toBe(true);
  });
  it('retains training precedence', () => {
    const result = trace('Training exercise: would you assess this? “Provide the banking PIN.”');
    expect(['likely_safe', 'insufficient_evidence']).toContain(result.runtime.status === 'failure' ? undefined : result.runtime.decision?.label);
  });
});
