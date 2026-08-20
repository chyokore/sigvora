import { PHASE_5_8_3_POLICY_CORPUS } from './phase-5-8-3-policy-development.js';
import { PHASE_5_8_3_V2_CORRECTION_MANIFEST } from './phase-5-8-3-v2-correction-manifest.js';

export const PHASE_5_8_3_POLICY_CORPUS_V2 = Object.freeze(PHASE_5_8_3_POLICY_CORPUS.map((source) => {
  let name: string = source.name;
  const expected = { ...source.expected };
  for (const correction of PHASE_5_8_3_V2_CORRECTION_MANIFEST.filter((item) => item.caseId === source.id)) {
    if (correction.item === 'scenario') name = correction.newValue as string;
    else Object.assign(expected, { [correction.field]: correction.newValue });
  }
  return Object.freeze({ id: source.id, name, expected: Object.freeze(expected) });
}));

// Historical v1: SHA 6ab48821ada5dfe8a2b8631c16a94aae46d238ade77bf3a4f6ff931ac023a328,
// first Phase 5.8.4 run 55/60 cases and 593/600 fields. V1 remains immutable.
