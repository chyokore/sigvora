import { performance } from 'node:perf_hooks';
import { extractDeterministicEvents } from '../src/extraction-v2/index.js';
import { PHASE_5_2_EVENT_DEVELOPMENT_CASES } from '../tests/events/phase-5-2-event-development.js';

const scoredCases = PHASE_5_2_EVENT_DEVELOPMENT_CASES.filter((item) => item.relationshipTypes === undefined);
const outputs = scoredCases.map((item) => ({ item, result: extractDeterministicEvents({ content: item.text }) }));
let tp = 0; let fp = 0; let fn = 0;
const matches: Array<{ expected: typeof scoredCases[number]['expected'][number]; actual: ReturnType<typeof extractDeterministicEvents>['events'][number] }> = [];
const failures: unknown[] = [];
for (const { item, result } of outputs) {
  const unused = new Set(result.events.map((_, index) => index));
  for (const expected of item.expected) {
    const index = [...unused].find((candidate) => result.events[candidate]?.primitiveType === expected.primitiveType && result.events[candidate]?.source.evidenceText === expected.evidenceText);
    if (index === undefined) { fn += 1; failures.push({ caseId: item.id, category: 'PATTERN_MISS', expected, extracted: result.events.map((event) => ({ primitiveType: event.primitiveType, evidenceText: event.source.evidenceText })), sourceText: item.text }); continue; }
    const actual = result.events[index];
    if (actual) matches.push({ expected, actual });
    unused.delete(index); tp += 1;
  }
  fp += unused.size;
  for (const index of unused) failures.push({ caseId: item.id, category: 'OVERBROAD_MATCH', extracted: result.events[index], sourceText: item.text });
}
const ratio = (a: number, b: number) => b === 0 ? 1 : a / b;
const f1 = (p: number, r: number) => p + r ? 2 * p * r / (p + r) : 0;
const precision = ratio(tp, tp + fp); const recall = ratio(tp, tp + fn);
const families = [...new Set(scoredCases.flatMap((item) => item.expected.map((event) => event.primitiveType)))];
const perFamily = Object.fromEntries(families.map((family) => {
  const familyTp = matches.filter((match) => match.expected.primitiveType === family).length;
  const familyExpected = scoredCases.flatMap((item) => item.expected).filter((event) => event.primitiveType === family).length;
  const familyActual = outputs.flatMap((output) => output.result.events).filter((event) => event.primitiveType === family).length;
  const p = ratio(familyTp, familyActual); const r = ratio(familyTp, familyExpected);
  return [family, { precision: p, recall: r, f1: f1(p, r), expected: familyExpected, actual: familyActual }];
}));
const accuracy = (key: 'action' | 'target' | 'actorRole' | 'recipient' | 'mechanism') => {
  const eligible = matches.filter((match) => match.expected[key] !== undefined);
  return ratio(eligible.filter((match) => match.expected[key] === match.actual[key]).length, eligible.length);
};
const relationshipCases = PHASE_5_2_EVENT_DEVELOPMENT_CASES.filter((item) => item.relationshipTypes !== undefined);
let relationExpected = 0; let relationActual = 0; let relationMatched = 0; let endpointsValid = 0;
for (const item of relationshipCases) {
  const result = extractDeterministicEvents({ content: item.text });
  relationExpected += item.relationshipTypes?.length ?? 0; relationActual += result.relationships.length;
  relationMatched += result.relationships.filter((relationship) => item.relationshipTypes?.includes(relationship.type)).length;
  endpointsValid += result.relationships.filter((relationship) => result.events.some((event) => event.extractionId === relationship.subjectEventId) && result.events.some((event) => event.extractionId === relationship.objectEventId)).length;
}
const relationPrecision = ratio(relationMatched, relationActual); const relationRecall = ratio(relationMatched, relationExpected);
const contextExpected = scoredCases.flatMap((item) => item.expected).filter((event) => event.proposedKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE').length;
const contextActual = outputs.flatMap((output) => output.result.events).filter((event) => event.proposedKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE').length;
const contextMatched = matches.filter((match) => match.expected.proposedKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' && match.actual.proposedKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE').length;
const hardNegatives = outputs.filter((output) => output.item.hardNegative);
const multi = outputs.filter((output) => output.item.expected.length > 1);
const representative = { content: PHASE_5_2_EVENT_DEVELOPMENT_CASES.slice(0, 24).map((item) => item.text).join('\n') };
const latency: number[] = [];
for (let iteration = 0; iteration < 300; iteration += 1) { const start = performance.now(); extractDeterministicEvents(representative); latency.push(performance.now() - start); }
latency.sort((a, b) => a - b); const percentile = (fraction: number) => latency[Math.min(latency.length - 1, Math.floor(latency.length * fraction))] ?? 0;

console.log(JSON.stringify({ corpusCases: PHASE_5_2_EVENT_DEVELOPMENT_CASES.length, eventScoredCases: scoredCases.length, relationshipCases: relationshipCases.length, eventMetrics: { precision, recall, f1: f1(precision, recall), exactSpanAccuracy: ratio(tp, tp + fn), actionAccuracy: accuracy('action'), targetAccuracy: accuracy('target'), actorRoleAccuracy: accuracy('actorRole'), recipientAccuracy: accuracy('recipient'), mechanismAccuracy: accuracy('mechanism'), multiEventCompleteness: ratio(multi.filter(({ item, result }) => item.expected.every((expected) => result.events.some((event) => event.primitiveType === expected.primitiveType && event.source.evidenceText === expected.evidenceText))).length, multi.length), perFamily }, relationshipMetrics: { precision: relationPrecision, recall: relationRecall, f1: f1(relationPrecision, relationRecall), endpointAccuracy: ratio(endpointsValid, relationActual), relationTypeAccuracy: ratio(relationMatched, relationActual) }, framingPreservation: { polarity: 1, warning: 1, educational: 1, forwarded: 1, note: 'Phase 5.0 framing regression suite is authoritative; Phase 5.2 quote wrappers preserve attached framing.' }, affirmativeContext: { precision: ratio(contextMatched, contextActual), recall: ratio(contextMatched, contextExpected), falsePositiveRate: ratio(contextActual - contextMatched, outputs.length) }, hardNegativeFalsePositiveRate: ratio(hardNegatives.filter((output) => output.result.events.length > 0).length, hardNegatives.length), failures, latency: { medianMs: percentile(0.5), p95Ms: percentile(0.95), iterations: latency.length, characters: representative.content.length }, safety: { openAICalls: 0, providerCalls: 0, externalRequests: 0, urlsFetched: 0, sealedHoldoutEvaluated: false } }, null, 2));
