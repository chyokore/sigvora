import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { extractDeterministicEvents } from '../src/extraction-v2/index.js';
import type { ExtractedEvidenceEvent } from '../src/extraction-v2/index.js';

type Primitive = NonNullable<ExtractedEvidenceEvent['primitiveType']>;
interface ExpectedEvent { primitiveType: Primitive; action: string; target: string; evidenceText: string; recipient?: string; framing?: Partial<ExtractedEvidenceEvent['framing']> }
interface EventCase { id: string; text: string; expected: ExpectedEvent[]; relationships?: string[]; hardNegative?: boolean }
interface Corpus { version: string; cases: EventCase[] }
const corpus = JSON.parse(readFileSync('tests/events/phase-5-1-event-development.json', 'utf8')) as Corpus;

interface Match { expected: ExpectedEvent; actual: ExtractedEvidenceEvent }
const outputs = corpus.cases.map((item) => {
  const result = extractDeterministicEvents({ content: item.text });
  const unused = new Set(result.events.map((_, index) => index));
  const matches: Match[] = [];
  for (const expected of item.expected) {
    const index = [...unused].find((candidate) => {
      const actual = result.events[candidate];
      return actual?.primitiveType === expected.primitiveType && actual.source.evidenceText === expected.evidenceText;
    });
    if (index !== undefined) {
      const actual = result.events[index];
      if (actual) matches.push({ expected, actual });
      unused.delete(index);
    }
  }
  return { item, result, matches, unmatchedActual: [...unused].map((index) => result.events[index]).filter((event): event is ExtractedEvidenceEvent => event !== undefined) };
});

const expectedTotal = outputs.reduce((sum, output) => sum + output.item.expected.length, 0);
const actualTotal = outputs.reduce((sum, output) => sum + output.result.events.length, 0);
const matchedTotal = outputs.reduce((sum, output) => sum + output.matches.length, 0);
const ratio = (numerator: number, denominator: number): number => denominator === 0 ? 1 : numerator / denominator;
const f1 = (precision: number, recall: number): number => precision + recall === 0 ? 0 : 2 * precision * recall / (precision + recall);
const allMatches = outputs.flatMap((output) => output.matches);
const families = ['credential', 'payment', 'wallet_action', 'url_destination', 'prerequisite', 'return_claim', 'role_claim', 'remote_access'] as const;
const byFamily = Object.fromEntries(families.map((family) => {
  const expected = outputs.reduce((sum, output) => sum + output.item.expected.filter((event) => event.primitiveType === family).length, 0);
  const actual = outputs.reduce((sum, output) => sum + output.result.events.filter((event) => event.primitiveType === family).length, 0);
  const matched = allMatches.filter((match) => match.expected.primitiveType === family).length;
  const precision = ratio(matched, actual);
  const recall = ratio(matched, expected);
  return [family, { expected, actual, matched, precision, recall, f1: f1(precision, recall) }];
}));

const annotatedFraming = allMatches.filter((match) => match.expected.framing !== undefined);
const annotatedRecipients = allMatches.filter((match) => match.expected.recipient !== undefined);
const framingCorrect = annotatedFraming.filter(({ expected, actual }) => Object.entries(expected.framing ?? {}).every(([key, value]) => actual.framing[key as keyof typeof actual.framing] === value)).length;
const relationshipExpected = outputs.reduce((sum, output) => sum + (output.item.relationships?.length ?? 0), 0);
const relationshipActual = outputs.reduce((sum, output) => sum + output.result.relationships.length, 0);
const relationshipMatched = outputs.reduce((sum, output) => {
  const expected = [...(output.item.relationships ?? [])];
  return sum + output.result.relationships.filter((relationship) => {
    const index = expected.indexOf(relationship.type);
    if (index < 0) return false;
    expected.splice(index, 1);
    return true;
  }).length;
}, 0);
const multi = outputs.filter((output) => output.item.expected.length > 1);
const hardNegatives = outputs.filter((output) => output.item.hardNegative);
const failures = outputs.filter((output) => output.matches.length !== output.item.expected.length || output.unmatchedActual.length > 0).map((output) => ({ id: output.item.id, expected: output.item.expected.length, actual: output.result.events.map((event) => ({ primitiveType: event.primitiveType, action: event.action, target: event.target, evidenceText: event.source.evidenceText })) }));
const fieldMismatches = allMatches.filter(({ expected, actual }) => expected.action !== actual.action || expected.target !== actual.target || (expected.recipient !== undefined && expected.recipient !== actual.recipient)).map(({ expected, actual }) => ({ primitiveType: expected.primitiveType, evidenceText: expected.evidenceText, expected: { action: expected.action, target: expected.target, recipient: expected.recipient }, actual: { action: actual.action, target: actual.target, recipient: actual.recipient } }));

const latency: number[] = [];
const representative = { content: corpus.cases.map((item) => item.text).join('\n\n') };
for (let iteration = 0; iteration < 300; iteration += 1) {
  const started = performance.now();
  extractDeterministicEvents(representative);
  latency.push(performance.now() - started);
}
latency.sort((left, right) => left - right);
const percentile = (fraction: number): number => latency[Math.min(latency.length - 1, Math.floor(latency.length * fraction))] ?? 0;

console.log(JSON.stringify({
  corpusVersion: corpus.version,
  cases: corpus.cases.length,
  expectedEvents: expectedTotal,
  actualEvents: actualTotal,
  metrics: {
    eventDetection: { precision: ratio(matchedTotal, actualTotal), recall: ratio(matchedTotal, expectedTotal), f1: f1(ratio(matchedTotal, actualTotal), ratio(matchedTotal, expectedTotal)) },
    byFamily,
    actionAccuracy: ratio(allMatches.filter(({ expected, actual }) => expected.action === actual.action).length, allMatches.length),
    targetAccuracy: ratio(allMatches.filter(({ expected, actual }) => expected.target === actual.target).length, allMatches.length),
    recipientAccuracy: ratio(annotatedRecipients.filter(({ expected, actual }) => expected.recipient === actual.recipient).length, annotatedRecipients.length),
    spanExactMatch: ratio(matchedTotal, expectedTotal),
    prerequisiteRelationships: { precision: ratio(relationshipMatched, relationshipActual), recall: ratio(relationshipMatched, relationshipExpected) },
    multiEventCompleteness: ratio(multi.filter((output) => output.matches.length === output.item.expected.length).length, multi.length),
    hardNegativeFalsePositiveRate: ratio(hardNegatives.filter((output) => output.result.events.length > 0).length, hardNegatives.length),
    framingPreservation: ratio(framingCorrect, annotatedFraming.length),
  },
  failures,
  fieldMismatches,
  latency: { iterations: latency.length, inputCharacters: representative.content.length, medianMs: percentile(0.5), p95Ms: percentile(0.95) },
  safety: { openAICalls: 0, providerCalls: 0, externalNetworkCalls: 0, urlFetches: 0, apiKeyRequired: false, sealedHoldoutEvaluated: false },
}, null, 2));
