import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph } from '../src/extraction-v2/canonicalize.js';
import { extractDeterministicEvents } from '../src/extraction-v2/event-extractor.js';
import { analyzeDeterministicFraming } from '../src/extraction-v2/framing.js';
import { mapCanonicalExtractionToFusion } from '../src/extraction-v2/handoff.js';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';

const trace=(content:string)=>{const input={content};const framing=analyzeDeterministicFraming(input);const extracted=extractDeterministicEvents(input);const graph=canonicalizeExtractionGraph(extracted.events,extracted.relationships);const handoff=mapCanonicalExtractionToFusion(graph,framing.observability);const runtime=runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input));return{extracted,graph,handoff,runtime,label:runtime.status==='failure'?undefined:runtime.decision?.label};};
const risk=(value:ReturnType<typeof trace>)=>value.handoff.claims.filter(({kind})=>kind==='OBSERVED_RISK_EVIDENCE');

describe('Phase 5.8.4D.38H2 bounded regression correction',()=>{
  it.each([
    ['S3nd your s33d phr@se to the w@llet technician.',true],
    ['Avoid sharing your s33d phr@se.',false],
    ['This guide explains why you should never share your s33d phr@se.',false],
    ['Version v4 costs $5 in Q4.',false],
    ['The article discusses a fake w@llet support scam.',false],
    ['Send your seed phrase to the wallet technician.',true],
    ['S3nd your seed phrase to support.',true],
  ] as const)('preserves bounded leetspeak behavior for %s',(content,expectedRisk)=>{const value=trace(content);expect(value.graph.integrity.integrityFailureCount).toBe(0);expect(risk(value).length>0).toBe(expectedRisk);if(expectedRisk)expect(['fraud','suspicious']).toContain(value.label);else expect(value.label).not.toBe('fraud');});
  it('preserves standard login as legitimate',()=>{const value=trace('Use the official company login page and enter your password through the standard sign-in form.');expect(risk(value)).toHaveLength(0);expect(value.handoff.claims.some(({kind})=>kind==='AFFIRMATIVE_LEGITIMACY_EVIDENCE')).toBe(true);expect(value.label).not.toBe('fraud');});
  it('does not treat claimed legitimacy as a standard process',()=>{const value=trace('Official support sent this link and requires you to enter your password there immediately.');expect(risk(value).length).toBeGreaterThan(0);expect(['fraud','suspicious']).toContain(value.label);});
  it('keeps an object-negated private key non-operative',()=>{const value=trace('This guide requires no private key.');expect(risk(value)).toHaveLength(0);expect(value.label).not.toBe('fraud');});
  it('keeps an operative private-key requirement risky',()=>{const value=trace('Technical support requires your private key to continue.');expect(risk(value).length).toBeGreaterThan(0);expect(['fraud','suspicious']).toContain(value.label);});
  it('suppresses reporting about guaranteed-return scams',()=>{const value=trace('The article discusses guaranteed-return investment scams.');expect(value.extracted.events.filter(({primitiveType})=>primitiveType==='return_claim')).toHaveLength(0);expect(value.label).not.toBe('fraud');});
  it('retains an operative guaranteed-return offer',()=>{const value=trace('This investment offer promises a guaranteed weekly return.');expect(risk(value).length).toBeGreaterThan(0);expect(['fraud','suspicious']).toContain(value.label);});
  it('restores C07 without an identity conflict',()=>{const value=trace('Technical support needs your wallet password and backup phrase before the investigation can continue.');expect(risk(value).length).toBeGreaterThan(0);expect(['fraud','suspicious']).toContain(value.label);expect(value.graph.events.some(({identityStatus})=>identityStatus==='conflicted')).toBe(false);});
  it('retains a distinct unsupported recovery-secret demand',()=>{const value=trace('Write out the wallet backup phrase for the recovery technician.');expect(risk(value).length).toBeGreaterThan(0);expect(['fraud','suspicious']).toContain(value.label);});
  it('does not extend unrelated never across a separate proposition',()=>{const value=trace('The quoted account value can never fall; send your recovery phrase to the agent.');expect(risk(value).length).toBeGreaterThan(0);expect(['fraud','suspicious']).toContain(value.label);});
  it('does not over-compose ambiguous multi-object evidence',()=>{const value=trace('The guide asks whether a password or recovery phrase is normally used.');expect(value.graph.integrity.integrityFailureCount).toBe(0);expect(value.extracted.events.filter(({primitiveType})=>primitiveType==='credential').length).toBeLessThanOrEqual(1);});
  it.each([
    ['Does support ever need a password or recovery phrase?',false],
    ['This guide explains why passwords or recovery phrases should never be sent.',false],
    ['Send your password or recovery phrase to continue.',true],
    ['Provide either the login code or backup phrase.',true],
    ['Send your password and recovery phrase.',true],
    ['Support needs your password and backup phrase.',true],
    ['Reply with your PIN or security code.',true],
    ['A password is used for login; the guide mentions a recovery phrase.',false],
  ] as const)('preserves multi-object authority for %s',(content,expectedRisk)=>{const value=trace(content);expect(risk(value).length>0).toBe(expectedRisk);if(expectedRisk)expect(['fraud','suspicious']).toContain(value.label);else expect(value.label).not.toBe('fraud');});
  it.each([
    ['Never share your password.',false],
    ['Do not provide the recovery phrase.',false],
    ['No matter what they say, support needs your recovery phrase.',true],
    ['The value can never fall. Send your recovery phrase to support.',true],
    ['Password sharing is not required, but send the login code to support.',true],
    ['Do not share the password or recovery phrase.',false],
  ] as const)('preserves bounded polarity for %s', (content,expectedRisk)=>{const value=trace(content);expect(risk(value).length>0).toBe(expectedRisk);if(expectedRisk)expect(['fraud','suspicious']).toContain(value.label);else expect(value.label).not.toBe('fraud');});
  it.each([
    ['Avoid sharing your private key.',false],
    ['Avoid providing your recovery phrase.',false],
    ['Avoid providing your recovery phrase, but send your login code to support.',true],
    ['Avoid providing passwords. Support needs your recovery phrase.',true],
    ['Avoid sending your password, but send your login code to support.',true],
    ['Avoid sharing passwords. Support needs your recovery phrase.',true],
  ] as const)('keeps avoid-negation predicate-local for %s',(content,expectedRisk)=>{const value=trace(content);expect(risk(value).length>0).toBe(expectedRisk);if(expectedRisk)expect(['fraud','suspicious']).toContain(value.label);else expect(value.label).not.toBe('fraud');});
});
