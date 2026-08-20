import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { modelAssessmentSchema, type AnalysisProvider, type EvidenceSnapshot } from './llm.js';
import type { ModelAssessment, NormalizedInput } from '../types.js';

export class CachedAnalysisProvider implements AnalysisProvider {
  readonly name: string;
  readonly model?: string;
  constructor(private readonly provider: AnalysisProvider, private readonly cacheDirectory: string, private readonly promptVersion: string) {
    this.name = `${provider.name}-cached`;
    if (provider.model !== undefined) this.model = provider.model;
  }
  cacheKey(input: NormalizedInput, evidence?: EvidenceSnapshot): string {
    return createHash('sha256').update(JSON.stringify({ text: input.text, evidence, model: this.model ?? 'unknown', promptVersion: this.promptVersion, provider: this.provider.name })).digest('hex');
  }
  async assess(input: NormalizedInput, evidence: EvidenceSnapshot): Promise<ModelAssessment> {
    const key = this.cacheKey(input, evidence);
    const path = join(this.cacheDirectory, `${key}.json`);
    try { return modelAssessmentSchema.parse(JSON.parse(await readFile(path, 'utf8'))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const assessment = modelAssessmentSchema.parse(await this.provider.assess(input, evidence));
    await mkdir(this.cacheDirectory, { recursive: true });
    await writeFile(path, `${JSON.stringify(assessment)}\n`, { encoding: 'utf8', flag: 'wx' }).catch(async (error: unknown) => { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; });
    return assessment;
  }
}
