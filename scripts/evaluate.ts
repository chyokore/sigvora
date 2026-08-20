import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { analyzeFraud, analyzeFraudHybrid, analyzeFraudLlm } from '../src/analyzer.js';
import { MockAnalysisProvider } from '../src/providers/mock.js';
import type { AnalysisResponse, AnalyzeInput, FraudLabel } from '../src/types.js';

interface EvaluationCase { id: string; input: AnalyzeInput; expected: { label: FraudLabel; minRiskScore: number; maxRiskScore: number } }
interface Prediction { testCase: EvaluationCase; result: AnalysisResponse }
const labels: FraudLabel[] = ['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence'];
const load = (name: string): EvaluationCase[] => JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/${name}`), 'utf8')) as EvaluationCase[];
const standard = load('fraud-cases.json');
const adversarial = load('adversarial-cases.json');
const percent = (value: number) => `${(value * 100).toFixed(2)}%`;
const divide = (numerator: number, denominator: number) => denominator === 0 ? 0 : numerator / denominator;

function report(title: string, predictions: Prediction[], showFailures: boolean): void {
  const matrix = Object.fromEntries(labels.map((expected) => [expected, Object.fromEntries(labels.map((actual) => [actual, 0]))])) as Record<FraudLabel, Record<FraudLabel, number>>;
  for (const item of predictions) matrix[item.testCase.expected.label][item.result.label] += 1;
  const correct = predictions.filter((item) => item.testCase.expected.label === item.result.label).length;
  const positive = (label: FraudLabel) => label === 'fraud' || label === 'suspicious';
  const falsePositives = predictions.filter((item) => positive(item.result.label) && !positive(item.testCase.expected.label)).length;
  const falseNegatives = predictions.filter((item) => !positive(item.result.label) && positive(item.testCase.expected.label)).length;
  console.log(`\n${title}`);
  console.log(`Total cases: ${predictions.length} | Correct labels: ${correct} | Accuracy: ${percent(divide(correct, predictions.length))}`);
  let f1Total = 0;
  for (const label of labels) {
    const tp = matrix[label][label];
    const predicted = labels.reduce((sum, expected) => sum + matrix[expected][label], 0);
    const actual = labels.reduce((sum, predictedLabel) => sum + matrix[label][predictedLabel], 0);
    const precision = divide(tp, predicted);
    const recall = divide(tp, actual);
    const f1 = divide(2 * precision * recall, precision + recall);
    f1Total += f1;
    console.log(`${label}: precision=${percent(precision)} recall=${percent(recall)} F1=${percent(f1)}`);
  }
  console.log(`Macro F1: ${percent(f1Total / labels.length)} | False positives: ${falsePositives} | False negatives: ${falseNegatives}`);
  const ambiguous = predictions.filter((item) => item.testCase.expected.label === 'insufficient_evidence');
  console.log(`Ambiguous handling: ${ambiguous.filter((item) => item.result.label === 'insufficient_evidence').length}/${ambiguous.length} correct`);
  console.log(`Confusion matrix (columns: ${labels.join(', ')}):`);
  for (const expected of labels) console.log(`  ${expected}: ${labels.map((actualLabel) => matrix[expected][actualLabel]).join(', ')}`);
  if (showFailures) for (const item of predictions.filter((entry) => entry.testCase.expected.label !== entry.result.label)) {
    console.log(`FAIL ${item.testCase.id}: expected=${item.testCase.expected.label} predicted=${item.result.label} risk=${item.result.risk_score} confidence=${item.result.confidence} signals=[${item.result.signals.map((signal) => signal.code).join(',')}] counters=[${item.result.counter_signals.map((signal) => signal.code).join(',')}]`);
  }
}

function calibration(predictions: Prediction[]): void {
  const buckets = [{ min: 0, max: 0.49 }, { min: 0.5, max: 0.69 }, { min: 0.7, max: 0.84 }, { min: 0.85, max: 1 }];
  console.log('\nConfidence diagnostic (simple empirical buckets, not formal calibration)');
  for (const bucket of buckets) {
    const values = predictions.filter((item) => item.result.confidence >= bucket.min && item.result.confidence <= bucket.max);
    const accurate = values.filter((item) => item.result.label === item.testCase.expected.label).length;
    console.log(`${bucket.min.toFixed(2)}-${bucket.max.toFixed(2)}: count=${values.length} empirical_accuracy=${percent(divide(accurate, values.length))}`);
  }
}

function latency(cases: EvaluationCase[]): void {
  const samples = cases.map((testCase) => { const start = performance.now(); analyzeFraud(testCase.input); return performance.now() - start; }).sort((a, b) => a - b);
  const pick = (quantile: number) => samples[Math.min(samples.length - 1, Math.ceil(samples.length * quantile) - 1)] ?? 0;
  console.log(`\nDeterministic latency (${samples.length} local samples; environment-dependent): median=${pick(0.5).toFixed(3)}ms p95=${pick(0.95).toFixed(3)}ms max=${pick(1).toFixed(3)}ms`);
}

const args = new Set(process.argv.slice(2));
const showFailures = args.has('--failures');
console.log('Sigvora Local Evaluation — provisional internal benchmark; not a Telegraph score');
const standardPredictions = standard.map((testCase) => ({ testCase, result: analyzeFraud(testCase.input) }));
const adversarialPredictions = adversarial.map((testCase) => ({ testCase, result: analyzeFraud(testCase.input) }));
const combined = [...standardPredictions, ...adversarialPredictions];
report('Standard corpus — deterministic', standardPredictions, showFailures);
report('Adversarial corpus — deterministic', adversarialPredictions, showFailures);
report('Combined corpus — deterministic', combined, showFailures);
calibration(combined);
latency([...standard, ...adversarial]);

if (args.has('--compare')) {
  const provider = new MockAnalysisProvider();
  const llm: Prediction[] = [];
  const hybrid: Prediction[] = [];
  for (const testCase of [...standard, ...adversarial]) {
    llm.push({ testCase, result: await analyzeFraudLlm(testCase.input, provider) });
    hybrid.push({ testCase, result: await analyzeFraudHybrid(testCase.input, provider) });
  }
  console.log('\nThree-way mock comparison (same unchanged corpus)');
  report('Standard corpus — LLM-only mock', llm.slice(0, standard.length), showFailures);
  report('Adversarial corpus — LLM-only mock', llm.slice(standard.length), showFailures);
  report('Combined corpus — LLM-only mock', llm, showFailures);
  report('Standard corpus — Sigvora hybrid mock', hybrid.slice(0, standard.length), showFailures);
  report('Adversarial corpus — Sigvora hybrid mock', hybrid.slice(standard.length), showFailures);
  report('Combined corpus — Sigvora hybrid mock', hybrid, showFailures);
  console.log('\nFailure delta — deterministic to Sigvora hybrid mock');
  let fixed = 0; let introduced = 0; let unchanged = 0;
  for (let index = 0; index < combined.length; index += 1) {
    const deterministic = combined[index]; const semantic = hybrid[index];
    if (!deterministic || !semantic) continue;
    const deterministicCorrect = deterministic.result.label === deterministic.testCase.expected.label;
    const hybridCorrect = semantic.result.label === semantic.testCase.expected.label;
    const confidenceChanged = Math.abs(deterministic.result.confidence - semantic.result.confidence) >= 0.2;
    const category = !deterministicCorrect && hybridCorrect ? 'FIXED' : deterministicCorrect && !hybridCorrect ? 'INTRODUCED' : !deterministicCorrect && !hybridCorrect ? 'UNCHANGED_FAILURE' : confidenceChanged ? 'CONFIDENCE_CHANGE' : undefined;
    if (!category) continue;
    if (category === 'FIXED') fixed += 1; else if (category === 'INTRODUCED') introduced += 1; else if (category === 'UNCHANGED_FAILURE') unchanged += 1;
    console.log(`${category} ${deterministic.testCase.id}: expected=${deterministic.testCase.expected.label} deterministic=${deterministic.result.label}/${deterministic.result.risk_score}/${deterministic.result.confidence} hybrid=${semantic.result.label}/${semantic.result.risk_score}/${semantic.result.confidence}`);
  }
  console.log(`Delta summary: fixed=${fixed} introduced=${introduced} unchanged_failures=${unchanged}`);
}
