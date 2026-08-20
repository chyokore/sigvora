import type { ExtractionObservability } from './types.js';

export const emptyExtractionObservability = (): ExtractionObservability => ({
  extractionCoverage: 'unknown', parsingConfidence: 0, unresolvedSpanCount: 0, unresolvedSegmentIds: [],
  semanticExtractionAttempted: false, semanticExtractionOutcome: 'not_needed', unsupportedPatternDetected: false,
  unsupportedPatternClasses: [], extractorUncertainty: [],
});
