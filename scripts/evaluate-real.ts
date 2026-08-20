import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { analyzeByMode } from '../src/analyzer.js';
import { getOpenAIConfig, SEMANTIC_PROMPT_VERSION } from '../src/config.js';
import { CachedAnalysisProvider } from '../src/providers/cache.js';
import { OpenAIAnalysisProvider } from '../src/providers/openai.js';
import type { AnalysisMode, AnalysisResponse, AnalyzeInput, FraudLabel } from '../src/types.js';

interface EvaluationCase { id: string; input: AnalyzeInput; expected: { label: FraudLabel } }
interface Prediction { testCase: EvaluationCase; result?: AnalysisResponse; latency: number; failed: boolean }
const load = (name: string): EvaluationCase[] => JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/${name}`), 'utf8')) as EvaluationCase[];
if (process.env.SIGVORA_RUN_PAID_EVAL !== 'true') throw new Error('Paid evaluation refused: set SIGVORA_RUN_PAID_EVAL=true explicitly');
const config = getOpenAIConfig();
if (!config.apiKey) throw new Error('Paid evaluation requires OPENAI_API_KEY');
const allCases = [...load('fraud-cases.json'), ...load('adversarial-cases.json')];
const requestedLimit = Number.parseInt(process.env.SIGVORA_EVAL_LIMIT ?? `${allCases.length}`, 10);
if (!Number.isFinite(requestedLimit) || requestedLimit < 1) throw new Error('SIGVORA_EVAL_LIMIT must be a positive integer');
const cases = allCases.slice(0, Math.min(requestedLimit, allCases.length));
console.log(`Sigvora Real Provider Evaluation — provisional, paid, not a Telegraph score`);
console.log(`About to evaluate ${cases.length} cases with configured model ${config.model}; up to ${cases.length * 2} semantic requests before cache hits.`);

const openai = new OpenAIAnalysisProvider(config);
const cached = new CachedAnalysisProvider(openai, resolve(process.cwd(), '.sigvora-cache'), SEMANTIC_PROMPT_VERSION);
async function run(mode: AnalysisMode): Promise<Prediction[]> {
  const output: Prediction[] = [];
  for (const testCase of cases) {
    const started = performance.now();
    try { output.push({ testCase, result: await analyzeByMode(testCase.input, mode, cached), latency: performance.now() - started, failed: false }); }
    catch { output.push({ testCase, latency: performance.now() - started, failed: true }); }
  }
  return output;
}
function report(mode: string, predictions: Prediction[]): void {
  const successful = predictions.filter((entry) => entry.result !== undefined);
  const correct = successful.filter((entry) => entry.result?.label === entry.testCase.expected.label).length;
  const adversarialStart = Math.max(0, 120 < cases.length ? 120 : cases.length);
  const adversarial = successful.filter((_, index) => index >= adversarialStart);
  const adversarialCorrect = adversarial.filter((entry) => entry.result?.label === entry.testCase.expected.label).length;
  const ambiguous = successful.filter((entry) => entry.testCase.expected.label === 'insufficient_evidence');
  const ambiguousCorrect = ambiguous.filter((entry) => entry.result?.label === 'insufficient_evidence').length;
  const latencies = predictions.map((entry) => entry.latency).sort((a, b) => a - b);
  const p95 = latencies[Math.max(0, Math.ceil(latencies.length * 0.95) - 1)] ?? 0;
  const positive = (label: FraudLabel) => label === 'fraud' || label === 'suspicious';
  const falsePositives = successful.filter((entry) => entry.result && positive(entry.result.label) && !positive(entry.testCase.expected.label)).length;
  const falseNegatives = successful.filter((entry) => entry.result && !positive(entry.result.label) && positive(entry.testCase.expected.label)).length;
  console.log(`${mode}: accuracy=${successful.length ? ((correct / successful.length) * 100).toFixed(2) : '0.00'}% successes=${successful.length} failures=${predictions.filter((entry) => entry.failed || entry.result?.metadata.fallback_used).length} false_positives=${falsePositives} false_negatives=${falseNegatives} adversarial_accuracy=${adversarial.length ? ((adversarialCorrect / adversarial.length) * 100).toFixed(2) : 'n/a'}% ambiguous=${ambiguousCorrect}/${ambiguous.length} p95=${p95.toFixed(1)}ms`);
  const labels: FraudLabel[] = ['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence'];
  let macroF1 = 0;
  for (const label of labels) {
    const tp = successful.filter((entry) => entry.testCase.expected.label === label && entry.result?.label === label).length;
    const predicted = successful.filter((entry) => entry.result?.label === label).length;
    const actual = successful.filter((entry) => entry.testCase.expected.label === label).length;
    const precision = predicted ? tp / predicted : 0; const recall = actual ? tp / actual : 0; const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
    macroF1 += f1;
    console.log(`  ${label}: precision=${(precision * 100).toFixed(2)}% recall=${(recall * 100).toFixed(2)}% F1=${(f1 * 100).toFixed(2)}%`);
  }
  console.log(`  macro_F1=${((macroF1 / labels.length) * 100).toFixed(2)}%`);
  console.log(`  confusion: ${labels.map((expected) => `${expected}=[${labels.map((actual) => successful.filter((entry) => entry.testCase.expected.label === expected && entry.result?.label === actual).length).join(',')}]`).join(' ')}`);
  for (const [minimum, maximum] of [[0, 0.49], [0.5, 0.69], [0.7, 0.84], [0.85, 1]] as const) {
    const bucket = successful.filter((entry) => entry.result && entry.result.confidence >= minimum && entry.result.confidence <= maximum);
    const bucketCorrect = bucket.filter((entry) => entry.result?.label === entry.testCase.expected.label).length;
    console.log(`  confidence_${minimum.toFixed(2)}-${maximum.toFixed(2)}: count=${bucket.length} accuracy=${bucket.length ? ((bucketCorrect / bucket.length) * 100).toFixed(2) : 'n/a'}%`);
  }
}
const deterministic = await run('deterministic');
const llm = await run('llm');
const hybrid = await run('hybrid');
report('Deterministic', deterministic);
report('LLM-only', llm);
report('Sigvora Hybrid', hybrid);
const usage = openai.getUsage();
console.log(`Provider usage: requests=${usage.requests} successful=${usage.successes} failed=${usage.failures} input_tokens=${usage.inputTokens} output_tokens=${usage.outputTokens} total_tokens=${usage.totalTokens}`);
console.log('Monetary cost is not calculated; pricing depends on the configured model and current account terms.');
