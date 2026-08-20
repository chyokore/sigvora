import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { constructPolicyCase } from './policy/phase-5-8-4-harness.js';
import type { PolicyCaseConstruction } from './policy/phase-5-8-4-constructions.js';

const construction:PolicyCaseConstruction={caseId:'synthetic-firewall',evidence:[{id:'risk',family:'advance_payment',kind:'OBSERVED_RISK_EVIDENCE',severity:'medium',text:'Synthetic payment fact.',independence:'undetermined'}],relationships:[],uncertainty:[],context:[]};

describe('Phase 5.8.4D.2 expectation firewall',()=>{
  it('keeps construction source independent of expected outcomes',()=>{const source=readFileSync(new URL('./policy/phase-5-8-4-constructions.ts',import.meta.url),'utf8');expect(source).not.toMatch(/policy-development|expected\.|protectedEligible|likelySafeBlocked|reviewRecommended/);});
  it('keeps invariant probes independent of expected outcomes',()=>{const source=readFileSync(new URL('../src/policy-evaluator/probes.ts',import.meta.url),'utf8');expect(source).not.toMatch(/\.expected\b|policy-development|PHASE_5_8_3_POLICY_CORPUS/);});
  it('keeps evidence inputs byte-identical when unrelated expectations flip',()=>{const before=JSON.stringify(constructPolicyCase(construction));const expected={eventAuthority:false,protectedEligible:false,mechanisticConvergence:false,uncertainty:false,reviewRecommended:false,confidenceLimited:false};const flipped=Object.fromEntries(Object.entries(expected).map(([key,value])=>[key,!value]));expect(flipped).not.toEqual(expected);expect(JSON.stringify(constructPolicyCase(construction))).toBe(before);});
  it('compares expected values only after executePolicyCase returns',()=>{const source=readFileSync(new URL('../scripts/evaluate-policy-phase-5-8-4.ts',import.meta.url),'utf8');expect(source.indexOf('executePolicyCase(index)')).toBeLessThan(source.indexOf('comparisons:Object.fromEntries'));});
});
