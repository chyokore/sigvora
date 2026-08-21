import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FUSION_V2_REFREEZE_BASELINE_5_8_4D8 } from './policy/fusion-v2-refreeze-baseline-5-8-4d8.js';
import { PHASE_5_8_3_POLICY_CORPUS_V3 } from './policy/phase-5-8-3-policy-development-v3.js';
import { PHASE_5_8_4_CONSTRUCTIONS_V3 } from './policy/phase-5-8-4-constructions-v3.js';

const sha=(value:string|Uint8Array):string=>createHash('sha256').update(value).digest('hex');
const fileSha=(path:string):string=>sha(readFileSync(path));
const dataSha=(value:unknown):string=>sha(JSON.stringify(value));

describe('Phase 5.8.4D.8 immutable downstream Fusion V2 baseline',()=>{
  it('hash-freezes the baseline artifact itself',()=>expect(fileSha('tests/policy/fusion-v2-refreeze-baseline-5-8-4d8.ts')).toBe('7be5ccb651eece919bb3042fa45faa30b1ed3355190dde6a0e893c40c1a3a3e6'));

  it('pins the successful exactly-once D.7.3 artifact',()=>{
    const baseline=FUSION_V2_REFREEZE_BASELINE_5_8_4D8;
    expect(fileSha(baseline.durableArtifact.path)).toBe(baseline.durableArtifact.sha256);
    const artifact=JSON.parse(readFileSync(baseline.durableArtifact.path,'utf8')) as {metadata:{authorizationId:string;runId:string};integrity:{exactlyOnce:boolean;freezable:boolean};aggregates:{casesPassed:number;assertionsPassed:number;totalInvariantViolations:number;freezeReady:boolean}};
    expect(artifact.metadata).toMatchObject({authorizationId:baseline.authorizationId,runId:baseline.runId});
    expect(artifact.integrity).toMatchObject({exactlyOnce:true,freezable:true});
    expect(artifact.aggregates).toMatchObject({casesPassed:60,assertionsPassed:600,totalInvariantViolations:0,freezeReady:true});
  });

  it('pins v3 corpus and construction data without executing cases',()=>{
    expect(dataSha(PHASE_5_8_3_POLICY_CORPUS_V3)).toBe(FUSION_V2_REFREEZE_BASELINE_5_8_4D8.frozenInputs.v3CorpusSha256);
    expect(dataSha(PHASE_5_8_4_CONSTRUCTIONS_V3)).toBe(FUSION_V2_REFREEZE_BASELINE_5_8_4D8.frozenInputs.v3ConstructionSha256);
  });

  it('pins every D.5 specification artifact',()=>{
    const inputs=FUSION_V2_REFREEZE_BASELINE_5_8_4D8.frozenInputs;
    expect(fileSha('tests/policy/phase-5-8-4d5-expectation-manifest.ts')).toBe(inputs.d5ExpectationManifestSha256);
    expect(fileSha('tests/policy/phase-5-8-4d5-construction-manifest.ts')).toBe(inputs.d5ConstructionManifestSha256);
    expect(fileSha('tests/policy/phase-5-8-4d5-policy-specification.ts')).toBe(inputs.d5PolicySpecificationSha256);
    expect(fileSha('tests/policy/phase-5-8-4d5-cascade-map.ts')).toBe(inputs.d5CascadeMapSha256);
    expect(fileSha('tests/policy/phase-5-8-4d5-semantic-invariants.ts')).toBe(inputs.semanticInvariantSha256);
  });

  it('pins the complete current Fusion V2 source boundary',()=>{
    const baseline=FUSION_V2_REFREEZE_BASELINE_5_8_4D8.fusionSourceSha256;
    const actualFiles=readdirSync('src/fusion-v2').filter((name)=>name.endsWith('.ts')).sort().map((name)=>`src/fusion-v2/${name}`);
    expect(actualFiles).toEqual(Object.keys(baseline).sort());
    for(const [path,expected] of Object.entries(baseline))expect(fileSha(path),path).toBe(expected);
  });

  it('records a complete passing freeze and mandatory future change control',()=>{
    const baseline=FUSION_V2_REFREEZE_BASELINE_5_8_4D8;
    expect(baseline.status).toBe('DOWNSTREAM_FUSION_V2_REFROZEN');
    expect(baseline.validation).toMatchObject({exactlyOnce:true,casesPassed:60,casesTotal:60,assertionsPassed:600,assertionsTotal:600,mechanismAuditAgreed:16,mechanismAuditChecked:16,representationEquivalencePassed:5,representationEquivalenceTotal:5,freezeReady:true});
    expect(Object.values(baseline.validation.namedInvariantViolationCounts)).toHaveLength(18);
    expect(Object.values(baseline.validation.namedInvariantViolationCounts).every((count)=>count===0)).toBe(true);
    expect(baseline.changeControl).toHaveLength(7);
  });
});

