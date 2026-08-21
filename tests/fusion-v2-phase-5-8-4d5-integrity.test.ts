import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHASE_5_8_3_POLICY_CORPUS } from './policy/phase-5-8-3-policy-development.js';
import { PHASE_5_8_3_POLICY_CORPUS_V2 } from './policy/phase-5-8-3-policy-development-v2.js';
import { PHASE_5_8_3_V2_CORRECTION_MANIFEST } from './policy/phase-5-8-3-v2-correction-manifest.js';
import { PHASE_5_8_4_CONSTRUCTIONS } from './policy/phase-5-8-4-constructions.js';
import { PHASE_5_8_4D5_EXPECTATION_CORRECTIONS } from './policy/phase-5-8-4d5-expectation-manifest.js';
import { PHASE_5_8_4D5_CONSTRUCTION_CORRECTIONS } from './policy/phase-5-8-4d5-construction-manifest.js';
import { PHASE_5_8_4D5_POLICY_BOUNDARIES } from './policy/phase-5-8-4d5-policy-specification.js';
import { PHASE_5_8_4D5_CASCADE_MAP } from './policy/phase-5-8-4d5-cascade-map.js';
import { PHASE_5_8_4D5_SEMANTIC_INVARIANTS } from './policy/phase-5-8-4d5-semantic-invariants.js';
import { PHASE_5_8_4D5_ARTIFACT_HASHES, PHASE_5_8_4D5_DERIVATION_PATHS } from './policy/phase-5-8-4d5-versioning-plan.js';

const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fileDigest = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');

describe('Phase 5.8.4D.5 specification freeze (no policy execution)', () => {
  it('preserves all authoritative historical inputs and the completed D.3 artifact', () => {
    expect(digest(PHASE_5_8_3_POLICY_CORPUS)).toBe('6ab48821ada5dfe8a2b8631c16a94aae46d238ade77bf3a4f6ff931ac023a328');
    expect(digest(PHASE_5_8_3_POLICY_CORPUS_V2)).toBe('9ac79de87b8439f603a072015cdb15a6070e0aec3e9de0378652b89698d80559');
    expect(digest(PHASE_5_8_3_V2_CORRECTION_MANIFEST)).toBe('2b4ec46393f103797c820840b83d062d05b7c27faa6e3dc40169d621380666c3');
    expect(digest(PHASE_5_8_4_CONSTRUCTIONS)).toBe('af5dfe1163e8c72601941bfb69d5c8446335909c358f21124554f54b9bcd255e');
    expect(fileDigest('tests/diagnostics/phase-5-8-4d-v2-phase-5-8-4d3-forensic-001-result.json')).toBe('11b9aa898838315c3ae8e250413a80a4a419410f590f5e21bc76ff98fbf58ba3');
    const completion = JSON.parse(readFileSync('tests/diagnostics/phase-5-8-4d-v2-phase-5-8-4d3-forensic-001.complete.json','utf8')) as {authorizationId:string;runId:string;sha256:string};
    expect(completion).toMatchObject({authorizationId:'phase-5-8-4d3-forensic-001',runId:'2572d5a0-08c5-45f6-a785-aff0abbf5fb1',sha256:'11b9aa898838315c3ae8e250413a80a4a419410f590f5e21bc76ff98fbf58ba3'});
  });

  it('freezes exactly 50 unique expectation corrections whose old values match v2', () => {
    expect(PHASE_5_8_4D5_EXPECTATION_CORRECTIONS).toHaveLength(50);
    expect(new Set(PHASE_5_8_4D5_EXPECTATION_CORRECTIONS.map((entry)=>`${entry.caseId}:${entry.field}`)).size).toBe(50);
    for (const correction of PHASE_5_8_4D5_EXPECTATION_CORRECTIONS) {
      const source = PHASE_5_8_3_POLICY_CORPUS_V2.find((entry)=>entry.id===correction.caseId);
      expect(source).toBeDefined();
      expect(source?.expected[correction.field]).toBe(correction.oldValue);
      expect(typeof correction.adjudicatedValue).toBe('boolean');
      expect(correction.correctionClass).toBe('EXPECTATION_SPEC_DEFECT');
    }
  });

  it('freezes bounded construction, policy, cascade, and semantic specifications', () => {
    expect(PHASE_5_8_4D5_CONSTRUCTION_CORRECTIONS.map((entry)=>entry.caseId)).toEqual(['phase-5-8-3-09','phase-5-8-3-20','phase-5-8-3-21','phase-5-8-3-32']);
    expect(PHASE_5_8_4D5_POLICY_BOUNDARIES).toHaveLength(3);
    expect(PHASE_5_8_4D5_CASCADE_MAP).toHaveLength(7);
    expect(PHASE_5_8_4D5_SEMANTIC_INVARIANTS).toHaveLength(20);
  });

  it('hash-freezes every D.5 artifact', () => {
    expect(fileDigest('tests/policy/phase-5-8-4d5-expectation-manifest.ts')).toBe(PHASE_5_8_4D5_ARTIFACT_HASHES.expectationManifestSha256);
    expect(fileDigest('tests/policy/phase-5-8-4d5-construction-manifest.ts')).toBe(PHASE_5_8_4D5_ARTIFACT_HASHES.constructionManifestSha256);
    expect(fileDigest('tests/policy/phase-5-8-4d5-policy-specification.ts')).toBe(PHASE_5_8_4D5_ARTIFACT_HASHES.policySpecificationSha256);
    expect(fileDigest('tests/policy/phase-5-8-4d5-cascade-map.ts')).toBe(PHASE_5_8_4D5_ARTIFACT_HASHES.cascadeMapSha256);
    expect(fileDigest('tests/policy/phase-5-8-4d5-semantic-invariants.ts')).toBe(PHASE_5_8_4D5_ARTIFACT_HASHES.semanticInvariantSha256);
  });

  it('enforces separate expectation and construction derivation paths', () => {
    expect(PHASE_5_8_4D5_DERIVATION_PATHS.v3PolicyCorpus.inputs).not.toContain('phase-5-8-4d5-construction-manifest.ts');
    expect(PHASE_5_8_4D5_DERIVATION_PATHS.v3ConstructionFixture.inputs).not.toContain('phase-5-8-4d5-expectation-manifest.ts');
    const constructionSource=readFileSync('tests/policy/phase-5-8-4d5-construction-manifest.ts','utf8');
    const expectationSource=readFileSync('tests/policy/phase-5-8-4d5-expectation-manifest.ts','utf8');
    expect(constructionSource).not.toContain('PHASE_5_8_4D5_EXPECTATION_CORRECTIONS');
    expect(expectationSource).not.toContain('PHASE_5_8_4D5_CONSTRUCTION_CORRECTIONS');
  });
});

