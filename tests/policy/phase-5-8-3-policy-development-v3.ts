import { PHASE_5_8_3_POLICY_CORPUS_V2 } from './phase-5-8-3-policy-development-v2.js';
import { PHASE_5_8_4D5_EXPECTATION_CORRECTIONS } from './phase-5-8-4d5-expectation-manifest.js';

export const PHASE_5_8_3_POLICY_CORPUS_V3 = Object.freeze(PHASE_5_8_3_POLICY_CORPUS_V2.map((source) => {
  const expected = { ...source.expected };
  for (const correction of PHASE_5_8_4D5_EXPECTATION_CORRECTIONS.filter((item) => item.caseId === source.id)) {
    Object.assign(expected, { [correction.field]: correction.adjudicatedValue });
  }
  return Object.freeze({ id: source.id, name: source.name, expected: Object.freeze(expected) });
}));

