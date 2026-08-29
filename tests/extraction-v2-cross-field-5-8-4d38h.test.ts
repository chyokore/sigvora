import { describe, expect, it } from 'vitest';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';
import { analyzeDeterministicFraming } from '../src/extraction-v2/framing.js';
import { extractDeterministicEvents } from '../src/extraction-v2/event-extractor.js';
import type { ExtractionSourceInput } from '../src/extraction-v2/source.js';

const label = (input: { content: string; context?: string; url?: string }) => {
  const result = runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input));
  expect(result.status).not.toBe('failure');
  return result.status === 'failure' ? undefined : result.decision?.label;
};
const assertProvenance=(input:ExtractionSourceInput)=>{const extracted=extractDeterministicEvents(input);for(const event of extracted.events){const value=input[event.source.field];expect(value).toBeDefined();expect(event.source.originalStart).toBeGreaterThanOrEqual(0);expect(event.source.originalEnd).toBeLessThanOrEqual(value?.length??0);expect(value?.slice(event.source.originalStart,event.source.originalEnd)).toBe(event.source.evidenceText);}for(const relationship of extracted.relationships){if(!relationship.source)continue;const value=input[relationship.source.field];expect(value).toBeDefined();expect(relationship.source.originalStart).toBeGreaterThanOrEqual(0);expect(relationship.source.originalEnd).toBeLessThanOrEqual(value?.length??0);}return extracted;};

describe('Phase 5.8.4D.38H whitelisted cross-field composition', () => {
  it('uses received provenance for one content payload', () => expect(['fraud','suspicious']).toContain(label({ content:'Recite the login code to the bank agent.', context:'The user received this unsolicited instruction by SMS.' })));
  it('combines a charge with an explicit release benefit', () => expect(['fraud','suspicious']).toContain(label({ content:'Cover the processing charge first.', context:'The sender says a cash award will be released after payment.' })));
  it('binds one submitted URL only to an explicit page direction', () => expect(['fraud','suspicious']).toContain(label({ content:'Use the page below and provide the payroll password.', url:'https://account-check.example.invalid/login', context:'Unexpected payroll notice.' })));
  it('forbids arbitrary mixing', () => expect(['likely_safe','insufficient_evidence']).toContain(label({ content:'The processing charge appears in the published tariff.', context:'A colleague discussed an unrelated award ceremony.' })));
  it('does not treat URL labels as educational prose', () => expect(analyzeDeterministicFraming({ url:'https://example.invalid/reference' }).educationalFindings).toHaveLength(0));
  it('keeps received context and content payload spans field-valid',()=>{const input={content:'Recite the login code to the bank agent.',context:'The user received this unsolicited instruction by SMS.'};expect(['fraud','suspicious']).toContain(label(input));assertProvenance(input);});
  it('omits a fabricated source from payment/context relations',()=>{const input={content:'Cover the processing charge first.',context:'The sender says a cash award will be released after payment.'};const result=assertProvenance(input);expect(result.relationships.find(({type})=>type==='PAYMENT_RELEASES_BENEFIT')?.source).toBeUndefined();});
  it('omits a fabricated source from content/URL relations',()=>{const input={content:'Use this link and provide the payroll password.',url:'https://account-check.example.invalid/login'};const result=assertProvenance(input);expect(result.relationships.find(({type})=>type==='DIRECTED_TO')?.source).toBeUndefined();});
  it('retains same-field relationship provenance',()=>{const input={content:'Cover the clearance charge before the refund is released.'};const result=assertProvenance(input);expect(result.relationships.find(({type})=>type==='PREREQUISITE_FOR')?.source?.field).toBe('content');});
  it('preserves ambiguity without invalid cross-field spans',()=>{const input={content:'Use this link and provide the password.',url:'https://one.example.invalid',context:'Two unrelated messages were received.'};assertProvenance(input);expect(analyzeDeterministicFraming(input).framingUncertainties.every(({segmentIds})=>new Set(segmentIds).size===segmentIds.length)).toBe(true);});
});
