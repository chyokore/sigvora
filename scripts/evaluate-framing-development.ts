import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { analyzeDeterministicFraming } from '../src/extraction-v2/index.js';

interface FramingCase {
  id: string;
  text: string;
  markers?: number;
  polarity?: string;
  polarities?: string[];
  quotes?: number;
  quoteDepth?: number;
  speakers?: string[];
  warning?: boolean;
  educational?: boolean;
  fictional?: boolean;
  forwarded?: boolean;
  uncertain?: boolean;
}
interface Benchmark { version: string; cases: FramingCase[] }
const benchmark = JSON.parse(readFileSync('tests/framing/phase-5-0-framing-benchmark.json', 'utf8')) as Benchmark;

const outcomes = benchmark.cases.map((item) => {
  const result = analyzeDeterministicFraming({ content: item.text });
  const quotes = result.structuralSegments.filter((segment) => segment.kind === 'quoted_region' || segment.kind === 'markdown_blockquote');
  return { item, result, quotes };
});
const accuracy = (eligible: typeof outcomes, predicate: (outcome: typeof outcomes[number]) => boolean): number | null => eligible.length ? eligible.filter(predicate).length / eligible.length : null;
const selected = (key: keyof FramingCase) => outcomes.filter(({ item }) => item[key] !== undefined);

let markerTp = 0;
let markerFp = 0;
let markerFn = 0;
for (const { item, result } of selected('markers')) {
  const expected = item.markers ?? 0;
  const actual = result.negationMarkers.length;
  markerTp += Math.min(expected, actual);
  markerFp += Math.max(0, actual - expected);
  markerFn += Math.max(0, expected - actual);
}
const precision = markerTp + markerFp ? markerTp / (markerTp + markerFp) : 1;
const recall = markerTp + markerFn ? markerTp / (markerTp + markerFn) : 1;

const metrics = {
  negationMarkerPrecision: precision,
  negationMarkerRecall: recall,
  negationScopeAccuracy: accuracy(outcomes.filter(({ item }) => item.polarity !== undefined || item.polarities !== undefined), ({ item, result }) => item.polarities ? JSON.stringify(result.polarityFindings.map((finding) => finding.polarity)) === JSON.stringify(item.polarities) : result.polarityFindings[0]?.polarity === item.polarity),
  quotationBoundaryAccuracy: accuracy(selected('quotes'), ({ item, quotes }) => quotes.length === item.quotes && (item.quoteDepth === undefined || Math.max(0, ...quotes.map((quote) => quote.quotationDepth)) === item.quoteDepth)),
  speakerAttributionAccuracy: accuracy(selected('speakers'), ({ item, result }) => JSON.stringify(result.speakerFindings.map((finding) => finding.speaker)) === JSON.stringify(item.speakers)),
  warningFramingAccuracy: accuracy(selected('warning'), ({ item, result }) => (result.warningFindings.length > 0) === item.warning),
  educationalFramingAccuracy: accuracy(selected('educational'), ({ item, result }) => (result.educationalFindings.length > 0) === item.educational),
  fictionalFramingAccuracy: accuracy(selected('fictional'), ({ item, result }) => (result.fictionalFindings.length > 0) === item.fictional),
  forwardedMessageAccuracy: accuracy(selected('forwarded'), ({ item, result }) => (result.forwardedMessageFindings.length > 0) === item.forwarded),
  uncertaintyAccuracy: accuracy(selected('uncertain'), ({ item, result }) => (result.framingUncertainties.length > 0) === item.uncertain),
};

const failures = outcomes.flatMap((outcome) => {
  const checks: Array<[string, boolean]> = [];
  const { item, result, quotes } = outcome;
  if (item.markers !== undefined) checks.push(['negation_markers', result.negationMarkers.length === item.markers]);
  if (item.polarity !== undefined) checks.push(['polarity', result.polarityFindings[0]?.polarity === item.polarity]);
  if (item.polarities !== undefined) checks.push(['polarities', JSON.stringify(result.polarityFindings.map((finding) => finding.polarity)) === JSON.stringify(item.polarities)]);
  if (item.quotes !== undefined) checks.push(['quotation_boundaries', quotes.length === item.quotes]);
  if (item.quoteDepth !== undefined) checks.push(['quotation_depth', Math.max(0, ...quotes.map((quote) => quote.quotationDepth)) === item.quoteDepth]);
  if (item.speakers !== undefined) checks.push(['speakers', JSON.stringify(result.speakerFindings.map((finding) => finding.speaker)) === JSON.stringify(item.speakers)]);
  for (const [key, findings] of [['warning', result.warningFindings], ['educational', result.educationalFindings], ['fictional', result.fictionalFindings], ['forwarded', result.forwardedMessageFindings]] as const) if (item[key] !== undefined) checks.push([key, (findings.length > 0) === item[key]]);
  if (item.uncertain !== undefined) checks.push(['uncertainty', (result.framingUncertainties.length > 0) === item.uncertain]);
  return checks.filter(([, passed]) => !passed).map(([check]) => ({ id: item.id, check }));
});

const representative = { content: benchmark.cases.map((item) => item.text).join('\n\n') };
const latency: number[] = [];
for (let index = 0; index < 500; index += 1) {
  const start = performance.now();
  analyzeDeterministicFraming(representative);
  latency.push(performance.now() - start);
}
latency.sort((left, right) => left - right);
const percentile = (fraction: number): number => latency[Math.min(latency.length - 1, Math.floor(latency.length * fraction))] ?? 0;

console.log(JSON.stringify({ benchmarkVersion: benchmark.version, cases: benchmark.cases.length, metrics, failures, latency: { iterations: latency.length, inputCharacters: representative.content.length, medianMs: percentile(0.5), p95Ms: percentile(0.95) }, network: { openAICalls: 0, providerCalls: 0, externalRequests: 0, apiKeyRequired: false } }, null, 2));
