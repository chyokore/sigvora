import { performance } from 'node:perf_hooks';
import { createExtractionSources, segmentSources } from '../src/extraction-v2/index.js';

const block = '> Support quoted "an example"\n\n{"message":"sample"}\n<p>Structural HTML example</p> See https://example.test/path?q=1#part. ';
const input = {
  content: block.repeat(20),
  url: 'https://example.test/account/path?q=1',
  context: 'Documentation and context only.',
};
const samples: number[] = [];
for (let index = 0; index < 1_200; index += 1) {
  const started = performance.now();
  segmentSources(createExtractionSources(input));
  samples.push(performance.now() - started);
}
samples.sort((left, right) => left - right);
const percentile = (fraction: number): number => samples[Math.min(samples.length - 1, Math.floor(samples.length * fraction))] ?? 0;
console.log(JSON.stringify({
  iterations: samples.length,
  inputCharacters: input.content.length + input.url.length + input.context.length,
  medianMs: percentile(0.5),
  p95Ms: percentile(0.95),
}));
