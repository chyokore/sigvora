import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CANONICAL_EVIDENCE_FAMILIES, CONTROLLED_FRAUD_MECHANISMS } from '../../src/fusion-v2/index.js';
import { PHASE_4_3_HOLDOUT } from '../holdout/phase-4-3-corpus.js';

const ORACLE_HASH = 'a0c5903c6e3870be17d84596598a05e5f86e6d2d5436b9af7a8a6f40b592ab31';
const path = resolve(process.cwd(), 'tests/oracle/phase-4-5-oracle.json');
const raw = readFileSync(path, 'utf8');
const oracle = JSON.parse(raw) as { corpusSha256: string; reviewCorrections: unknown[]; cases: Array<{ caseId: string; expectedLabel: string; events: Array<{ id: string; family: string; kind: string; severity: string; authority: string | null; eventBoundary: string; independence: string; duplicateOf: string | null; corroborates: string | null; framing?: string }>; oracleRelationships: Array<{ mechanism: string; constituentEvidenceIds: string[]; textSupport: string; confidence: string }>; materialUncertainty: unknown[]; annotationRationale: string }> };

describe('Phase 4.5 oracle artifact integrity', () => {
  it('is frozen to the reviewed hash and Phase 4.3 corpus', () => {
    expect(createHash('sha256').update(raw).digest('hex')).toBe(ORACLE_HASH);
    expect(oracle.corpusSha256).toBe('5d18b0cd1e643cd005d2b89d52b6dc2973c4736035a05a5a141a6dc59f318ac3');
    expect(oracle.cases).toHaveLength(120);
  });

  it('has exactly one annotation for every frozen case with matching labels', () => {
    expect(new Set(oracle.cases.map((item) => item.caseId)).size).toBe(120);
    for (const testCase of PHASE_4_3_HOLDOUT) {
      const annotation = oracle.cases.find((item) => item.caseId === testCase.id);
      expect(annotation?.expectedLabel).toBe(testCase.expectedLabel);
      expect(annotation?.annotationRationale.length).toBeGreaterThan(10);
    }
  });

  it('contains valid, unique, text-supported events with coherent authority', () => {
    const eventIds = oracle.cases.flatMap((item) => item.events.map((event) => event.id));
    expect(new Set(eventIds).size).toBe(eventIds.length);
    for (const annotation of oracle.cases) {
      const text = PHASE_4_3_HOLDOUT.find((item) => item.id === annotation.caseId)!.input.content;
      for (const event of annotation.events) {
        expect(CANONICAL_EVIDENCE_FAMILIES).toContain(event.family);
        expect(['OBSERVED_RISK_EVIDENCE', 'SEMANTIC_INFERENCE', 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', 'RISK_REDUCING_CONTEXT']).toContain(event.kind);
        expect(['low', 'medium', 'high']).toContain(event.severity);
        expect(event.eventBoundary).toBe(text);
        expect(event.independence).toBe('independent');
        expect(event.duplicateOf).toBeNull();
        expect(event.corroborates).toBeNull();
        if (event.kind === 'OBSERVED_RISK_EVIDENCE') expect(event.authority).toBe(event.severity);
        else expect(event.authority).toBeNull();
      }
    }
  });

  it('has valid, distinct, existing-mechanism relationship edges', () => {
    const mechanisms = new Set(CONTROLLED_FRAUD_MECHANISMS.map((item) => item.mechanism));
    for (const annotation of oracle.cases) for (const relationship of annotation.oracleRelationships) {
      expect(mechanisms.has(relationship.mechanism as never)).toBe(true);
      expect(relationship.constituentEvidenceIds.length).toBeGreaterThanOrEqual(2);
      expect(new Set(relationship.constituentEvidenceIds).size).toBe(relationship.constituentEvidenceIds.length);
      expect(relationship.constituentEvidenceIds.every((id) => annotation.events.some((event) => event.id === id))).toBe(true);
      expect(['explicit', 'strongly_implied', 'ambiguous']).toContain(relationship.confidence);
      expect(relationship.textSupport).toBe(PHASE_4_3_HOLDOUT.find((item) => item.id === annotation.caseId)!.input.content);
    }
  });

  it('records the independent review corrections', () => expect(oracle.reviewCorrections.length).toBeGreaterThanOrEqual(6));
});
