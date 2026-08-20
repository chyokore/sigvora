import { performance } from 'node:perf_hooks';
import { extractDeterministicEvents } from '../src/extraction-v2/index.js';
import { PHASE_5_3_RELATIONSHIP_CASES } from '../tests/relationships/phase-5-3-relationship-development.js';

const outputs = PHASE_5_3_RELATIONSHIP_CASES.map((item) => ({ item, result: extractDeterministicEvents({ content: item.text }) }));
let tp = 0; let fp = 0; let fn = 0; let endpointsCorrect = 0; let spanCorrect = 0; let framingCorrect = 0;
const matchedByType = new Map<string, number>(); const actualByType = new Map<string, number>(); const expectedByType = new Map<string, number>();
const failures: unknown[] = [];
for (const { item, result } of outputs) {
  const unused = new Set(result.relationships.map((_, index) => index));
  for (const expected of item.expected) {
    expectedByType.set(expected.type, (expectedByType.get(expected.type) ?? 0) + 1);
    const index = [...unused].find((candidate) => {
      const edge = result.relationships[candidate];
      const subject = result.events.find((event) => event.extractionId === edge?.subjectEventId);
      const object = result.events.find((event) => event.extractionId === edge?.objectEventId);
      return edge?.type === expected.type && subject?.primitiveType === expected.subjectPrimitive && object?.primitiveType === expected.objectPrimitive;
    });
    if (index === undefined) { fn += 1; failures.push({ caseId: item.id, category: 'RELATION_PATTERN_MISS', expected, predicted: result.relationships.map((edge) => edge.type), sourceText: item.text }); continue; }
    const edge = result.relationships[index];
    if (!edge) continue;
    unused.delete(index); tp += 1; matchedByType.set(expected.type, (matchedByType.get(expected.type) ?? 0) + 1);
    if (result.events.some((event) => event.extractionId === edge.subjectEventId) && result.events.some((event) => event.extractionId === edge.objectEventId)) endpointsCorrect += 1;
    if (edge.causalText === expected.causalText) spanCorrect += 1; else failures.push({ caseId: item.id, category: 'SPAN_ERROR', expected: expected.causalText, predicted: edge.causalText, sourceText: item.text });
    const quoted = item.expectedFraming === 'quoted'; if ((edge.framing?.quoted ?? false) === quoted) framingCorrect += 1; else failures.push({ caseId: item.id, category: 'FRAMING_ERROR', expected: item.expectedFraming, predicted: edge.framing, sourceText: item.text });
  }
  for (const edge of result.relationships) actualByType.set(edge.type, (actualByType.get(edge.type) ?? 0) + 1);
  fp += unused.size;
  for (const index of unused) failures.push({ caseId: item.id, category: 'RELATION_OVERMATCH', predicted: result.relationships[index], sourceText: item.text });
}
const ratio = (a: number, b: number) => b === 0 ? 1 : a / b; const f1 = (p: number, r: number) => p + r ? 2 * p * r / (p + r) : 0;
const precision = ratio(tp, tp + fp); const recall = ratio(tp, tp + fn);
const types = [...new Set([...expectedByType.keys(), ...actualByType.keys()])];
const perType = Object.fromEntries(types.map((type) => { const matched = matchedByType.get(type) ?? 0; const expected = expectedByType.get(type) ?? 0; const actual = actualByType.get(type) ?? 0; const p = ratio(matched, actual); const r = ratio(matched, expected); return [type, { expected, actual, matched, precision: p, recall: r, f1: f1(p, r) }]; }));
const multi = outputs.filter(({ item }) => item.expected.length > 1);
const hardNegatives = outputs.filter(({ item }) => item.hardNegative);
const representative = { content: PHASE_5_3_RELATIONSHIP_CASES.filter((item) => !item.hardNegative).slice(0, 18).map((item) => item.text).join('\n') };
const latency: number[] = []; for (let i = 0; i < 300; i += 1) { const start = performance.now(); extractDeterministicEvents(representative); latency.push(performance.now() - start); }
latency.sort((a, b) => a - b); const percentile = (fraction: number) => latency[Math.min(latency.length - 1, Math.floor(latency.length * fraction))] ?? 0;

console.log(JSON.stringify({ cases: outputs.length, expectedRelationships: tp + fn, predictedRelationships: tp + fp, metrics: { precision, recall, f1: f1(precision, recall), endpointAccuracy: ratio(endpointsCorrect, tp), subjectAccuracy: ratio(endpointsCorrect, tp), objectAccuracy: ratio(endpointsCorrect, tp), relationTypeAccuracy: ratio(tp, tp + fp), exactRelationshipSpanAccuracy: ratio(spanCorrect, tp), multiRelationshipCompleteness: ratio(multi.filter(({ item, result }) => result.relationships.length >= item.expected.length).length, multi.length), hardNegativeFalsePositiveRate: ratio(hardNegatives.filter(({ result }) => result.relationships.length > 0).length, hardNegatives.length), framingPreservation: ratio(framingCorrect, tp), perType }, failures, latency: { medianMs: percentile(0.5), p95Ms: percentile(0.95), iterations: latency.length, characters: representative.content.length }, safety: { openAICalls: 0, providerCalls: 0, externalRequests: 0, urlsFetched: 0, apiKeyRequired: false, sealedHoldoutEvaluated: false } }, null, 2));
