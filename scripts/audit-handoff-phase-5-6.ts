import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canonicalizeExtractionGraph, extractDeterministicEvents, mapCanonicalExtractionToFusion } from '../src/extraction-v2/index.js';
import { PHASE_5_2_EVENT_DEVELOPMENT_CASES } from '../tests/events/phase-5-2-event-development.js';
import { PHASE_5_3_RELATIONSHIP_CASES } from '../tests/relationships/phase-5-3-relationship-development.js';
import { PHASE_5_4_CANONICALIZATION_CASES } from '../tests/canonicalization/phase-5-4-canonicalization-development.js';

interface TextCase { id: string; text: string }
interface AuditTotals {
  cases: number;
  canonicalEventsExamined: number;
  safelyMapped: number;
  withheld: number;
  contextMapped: number;
  relationshipsMapped: number;
  relationshipsDiagnosticOnly: number;
  taxonomyWarnings: number;
  authorityWarnings: number;
  uncertaintyMappings: number;
}

const empty = (): AuditTotals => ({ cases: 0, canonicalEventsExamined: 0, safelyMapped: 0, withheld: 0, contextMapped: 0, relationshipsMapped: 0, relationshipsDiagnosticOnly: 0, taxonomyWarnings: 0, authorityWarnings: 0, uncertaintyMappings: 0 });

function add(result: ReturnType<typeof mapCanonicalExtractionToFusion>, canonicalEvents: number, totals: AuditTotals): void {
  totals.cases += 1;
  totals.canonicalEventsExamined += canonicalEvents;
  totals.safelyMapped += result.claims.length;
  totals.withheld += result.diagnostics.withheldEvents.length;
  totals.contextMapped += result.claims.filter((claim) => claim.kind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' || claim.kind === 'RISK_REDUCING_CONTEXT').length;
  totals.relationshipsMapped += result.diagnostics.mappedRelationshipIds.length;
  totals.relationshipsDiagnosticOnly += result.diagnostics.unmappedRelationships.length;
  totals.taxonomyWarnings += result.diagnostics.taxonomyWarnings.length;
  totals.authorityWarnings += result.diagnostics.authorityWarnings.length;
  totals.uncertaintyMappings += result.uncertainty.length;
}

function auditTextCases(cases: readonly TextCase[]): AuditTotals {
  const totals = empty();
  for (const item of cases) {
    const extraction = extractDeterministicEvents({ content: item.text });
    const graph = canonicalizeExtractionGraph(extraction.events, extraction.relationships);
    add(mapCanonicalExtractionToFusion(graph, extraction.framing.observability), graph.canonicalEventCount, totals);
  }
  return totals;
}

const phase51Document = JSON.parse(readFileSync(resolve('tests/events/phase-5-1-event-development.json'), 'utf8')) as { cases: TextCase[] };
const phase54 = empty();
for (const item of PHASE_5_4_CANONICALIZATION_CASES) {
  const graph = canonicalizeExtractionGraph(item.rawEvents, item.rawRelationships);
  add(mapCanonicalExtractionToFusion(graph), graph.canonicalEventCount, phase54);
}

const report = {
  purpose: 'offline handoff representability only; no Fusion eligibility or decision execution',
  sealedHoldoutUsed: false,
  phases: {
    phase51: auditTextCases(phase51Document.cases),
    phase52: auditTextCases(PHASE_5_2_EVENT_DEVELOPMENT_CASES),
    phase53: auditTextCases(PHASE_5_3_RELATIONSHIP_CASES),
    phase54,
  },
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
