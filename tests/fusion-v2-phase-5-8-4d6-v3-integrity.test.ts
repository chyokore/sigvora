import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deduplicateEvidence } from '../src/fusion-v2/index.js';
import { PHASE_5_8_3_POLICY_CORPUS_V2 } from './policy/phase-5-8-3-policy-development-v2.js';
import { PHASE_5_8_3_POLICY_CORPUS_V3 } from './policy/phase-5-8-3-policy-development-v3.js';
import { PHASE_5_8_4_CONSTRUCTIONS } from './policy/phase-5-8-4-constructions.js';
import { PHASE_5_8_4_CONSTRUCTIONS_V3, constructPolicyCaseV3, constructionV3ForCaseId } from './policy/phase-5-8-4-constructions-v3.js';
import { PHASE_5_8_4D5_EXPECTATION_CORRECTIONS } from './policy/phase-5-8-4d5-expectation-manifest.js';

const digest=(value:unknown):string=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

describe('Phase 5.8.4D.6 v3 derivation integrity without corpus execution',()=>{
  it('derives an exact 60-case v3 expectation corpus with stable identity and hash',()=>{
    expect(PHASE_5_8_3_POLICY_CORPUS_V3).toHaveLength(60);
    expect(PHASE_5_8_3_POLICY_CORPUS_V3.map((entry)=>entry.id)).toEqual(PHASE_5_8_3_POLICY_CORPUS_V2.map((entry)=>entry.id));
    expect(PHASE_5_8_3_POLICY_CORPUS_V3.map((entry)=>entry.name)).toEqual(PHASE_5_8_3_POLICY_CORPUS_V2.map((entry)=>entry.name));
    expect(digest(PHASE_5_8_3_POLICY_CORPUS_V3)).toBe('140dcfd0d9da8a99c5219124ce1385199b293977650b2901b66ac4a63f1cf60d');
  });

  it('makes exactly the 50 manifest-declared v2-to-v3 field changes',()=>{
    const delta:string[]=[];
    PHASE_5_8_3_POLICY_CORPUS_V2.forEach((before,index)=>{
      const after=PHASE_5_8_3_POLICY_CORPUS_V3[index]!;
      for(const field of Object.keys(before.expected) as Array<keyof typeof before.expected>){
        if(before.expected[field]!==after.expected[field])delta.push(`${before.id}:${field}:${String(before.expected[field])}:${String(after.expected[field])}`);
      }
    });
    const authorized=PHASE_5_8_4D5_EXPECTATION_CORRECTIONS.map((entry)=>`${entry.caseId}:${entry.field}:${String(entry.oldValue)}:${String(entry.adjudicatedValue)}`);
    expect(delta).toHaveLength(50); expect(delta.sort()).toEqual(authorized.sort());
  });

  it('derives only the four authorized construction deltas and freezes the hash',()=>{
    expect(PHASE_5_8_4_CONSTRUCTIONS_V3).toHaveLength(60);
    expect(PHASE_5_8_4_CONSTRUCTIONS_V3.map((entry)=>entry.caseId)).toEqual(PHASE_5_8_4_CONSTRUCTIONS.map((entry)=>entry.caseId));
    const changed=PHASE_5_8_4_CONSTRUCTIONS.filter((entry,index)=>JSON.stringify(entry)!==JSON.stringify(PHASE_5_8_4_CONSTRUCTIONS_V3[index])).map((entry)=>entry.caseId);
    expect(changed).toEqual(['phase-5-8-3-09','phase-5-8-3-20','phase-5-8-3-21','phase-5-8-3-32']);
    expect(digest(PHASE_5_8_4_CONSTRUCTIONS_V3)).toBe('e0a9e4a7bba67227f2d5c325b565325e51b8501ef9bfe516e7cb5ae235d93493');
  });

  it('applies the exact four construction semantics',()=>{
    const c09=constructPolicyCaseV3(constructionV3ForCaseId('phase-5-8-3-09')); const set09=deduplicateEvidence(c09.claims);
    expect(set09.events).toHaveLength(1); expect(set09.events[0]?.claims).toHaveLength(2); expect(set09.events[0]?.independentAuthoritySeverity).toBe('high'); expect(set09.events[0]?.provenances[1]?.independence).toBe('duplicates_existing');
    const c20=constructPolicyCaseV3(constructionV3ForCaseId('phase-5-8-3-20')); expect(c20.uncertainty).toContainEqual(expect.objectContaining({type:'claim_verifiability',materiality:'high',reasonCode:'CAUSAL_SUPPORT_MISSING'})); expect(c20.mechanismSupport).toHaveLength(0);
    const c21=constructPolicyCaseV3(constructionV3ForCaseId('phase-5-8-3-21')); expect(c21.uncertainty).toContainEqual(expect.objectContaining({type:'claim_verifiability',materiality:'high',reasonCode:'CAUSAL_SUPPORT_CONFLICTED'})); expect(c21.mechanismSupport[0]?.conflictState).toBe('conflicted');
    const c32=constructionV3ForCaseId('phase-5-8-3-32'); expect(c32.evidence).toHaveLength(1); expect(c32.evidence[0]).toMatchObject({family:'job_payment',severity:'high',independence:'independent'}); expect(c32.evidence[0]?.text).toMatch(/employment onboarding/);
  });

  it('enforces the expectation/construction import firewall',()=>{
    const expectationSource=readFileSync(new URL('./policy/phase-5-8-3-policy-development-v3.ts',import.meta.url),'utf8');
    const constructionSource=readFileSync(new URL('./policy/phase-5-8-4-constructions-v3.ts',import.meta.url),'utf8');
    expect(expectationSource).not.toMatch(/construction/i); expect(constructionSource).not.toMatch(/policy-development-v3|expectation-manifest|EXPECTATION_CORRECTIONS/);
  });
});

