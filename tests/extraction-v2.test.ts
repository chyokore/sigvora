import { describe, expect, it } from 'vitest';
import {
  buildStructuralFramingGraph,
  createExtractionSources,
  createLossAwareSource,
  extractedEvidenceEventSchema,
  extractedRelationshipSchema,
  extractionObservabilitySchema,
  framingGraphSchema,
  normalizedSpanToOriginal,
  originalSpanToNormalized,
  originalTextForNormalizedSpan,
  segmentSource,
  segmentSources,
  structuralSegmentSchema,
} from '../src/extraction-v2/index.js';

const baseEvent = {
  extractionId: 'extract:test:0', family: 'other', proposedKind: 'SEMANTIC_INFERENCE',
  source: { field: 'content', segmentId: 'segment:content:sentence:0', originalStart: 0, originalEnd: 4, normalizedStart: 0, normalizedEnd: 4, evidenceText: 'test' },
  eventBoundary: { segmentIds: ['segment:content:sentence:0'], boundaryText: 'test', composite: false },
  observedSeverity: 'low', explicitness: 'inferred',
  extractor: { layer: 'semantic', extractorId: 'extractor:test', version: '1', extractionConfidence: 0.5 },
  framing: { polarity: 'undetermined', quoted: false, quotationDepth: 0, educational: false, fictional: false, warning: false, forwardedAsEvidence: false },
  relationshipCandidateIds: [],
};

describe('Extraction V2 strict contracts', () => {
  it('accepts a bounded event contract', () => expect(extractedEvidenceEventSchema.parse(baseEvent)).toMatchObject({ extractionId: 'extract:test:0' }));
  it('rejects unknown event properties including verdict', () => expect(() => extractedEvidenceEventSchema.parse({ ...baseEvent, verdict: 'fraud' })).toThrow());
  it('rejects fraud probability', () => expect(() => extractedEvidenceEventSchema.parse({ ...baseEvent, fraudProbability: 0.9 })).toThrow());
  it('keeps extraction confidence diagnostic and has no authority field', () => {
    const parsed = extractedEvidenceEventSchema.parse(baseEvent);
    expect(parsed.extractor.extractionConfidence).toBe(0.5);
    expect('authority' in parsed.extractor).toBe(false);
  });
  it('rejects confidence outside zero and one', () => expect(() => extractedEvidenceEventSchema.parse({ ...baseEvent, extractor: { ...baseEvent.extractor, extractionConfidence: 2 } })).toThrow());
  it('rejects reversed spans', () => expect(() => extractedEvidenceEventSchema.parse({ ...baseEvent, source: { ...baseEvent.source, originalStart: 5 } })).toThrow());
  it('validates controlled relationships with distinct endpoints', () => {
    const relationship = { relationshipId: 'relationship:0', type: 'PAYMENT_UNLOCKS_EMPLOYMENT', subjectEventId: 'event:1', objectEventId: 'event:2', evidenceSpanIds: ['span:1'], origin: 'deterministic_rule', explicitness: 'explicit' };
    expect(extractedRelationshipSchema.parse(relationship)).toMatchObject({ type: 'PAYMENT_UNLOCKS_EMPLOYMENT' });
    expect(() => extractedRelationshipSchema.parse({ ...relationship, objectEventId: 'event:1' })).toThrow();
  });
  it('validates observability coherence', () => {
    const value = { extractionCoverage: 'partial', parsingConfidence: 0.6, unresolvedSpanCount: 1, unresolvedSegmentIds: ['segment:content:sentence:0'], semanticExtractionAttempted: true, semanticExtractionOutcome: 'timeout', unsupportedPatternDetected: true, unsupportedPatternClasses: ['nested_mixed_content'], extractorUncertainty: [{ type: 'provider_failure', segmentIds: [], materiality: 'high', reasonCode: 'PROVIDER_TIMEOUT' }] };
    expect(extractionObservabilitySchema.parse(value)).toMatchObject({ semanticExtractionOutcome: 'timeout' });
    expect(() => extractionObservabilitySchema.parse({ ...value, unresolvedSpanCount: 2 })).toThrow();
  });
});

describe('Extraction V2 loss-aware normalization', () => {
  it.each([
    ['ordinary ASCII', 'Send money', 'send money'],
    ['repeated whitespace', 'Send\t   money', 'send money'],
    ['Unicode width', 'ＳＥＮＤ money', 'send money'],
    ['combining Unicode', 'Cafe\u0301', 'café'],
    ['zero-width characters', 'send\u200B money', 'send money'],
    ['Unicode punctuation', '“Send”—now', '"send"-now'],
    ['emoji', 'Pay 🚀 now', 'pay 🚀 now'],
    ['conservative leetspeak', 's33d phr@se', 'seed phrase'],
  ])('%s remains traceable', (_name, original, normalized) => {
    const source = createLossAwareSource('content', original);
    expect(source.normalized).toBe(normalized);
    expect(originalTextForNormalizedSpan(source, 0, source.normalized.length)).toBe(original);
  });

  it('maps normalized subspans back to exact source evidence', () => {
    const source = createLossAwareSource('content', 'prefix  ＳＥＮＤ\u200B   NOW suffix');
    const start = source.normalized.indexOf('send');
    const end = source.normalized.indexOf(' suffix');
    expect(originalTextForNormalizedSpan(source, start, end)).toBe('ＳＥＮＤ\u200B   NOW');
  });

  it('maps original spans to normalized spans where feasible', () => {
    const source = createLossAwareSource('content', 'A\t\tB');
    expect(originalSpanToNormalized(source, 0, 4)).toEqual({ start: 0, end: 3 });
    expect(normalizedSpanToOriginal(source, 1, 2)).toEqual({ start: 1, end: 3 });
  });

  it('keeps repeated occurrences positionally distinct', () => {
    const source = createLossAwareSource('content', 'send money ... send money');
    const first = source.normalized.indexOf('send money');
    const second = source.normalized.indexOf('send money', first + 1);
    expect(normalizedSpanToOriginal(source, first, first + 10)).toEqual({ start: 0, end: 10 });
    expect(normalizedSpanToOriginal(source, second, second + 10)).toEqual({ start: 15, end: 25 });
  });
});

describe('Extraction V2 structural segmentation', () => {
  const kinds = (text: string) => segmentSource(createLossAwareSource('content', text)).map((segment) => segment.kind);

  it('keeps plain text, sentences, and safe clauses', () => expect(kinds('First clause, second clause. Next sentence.')).toEqual(expect.arrayContaining(['field', 'paragraph', 'sentence', 'clause'])));
  it('distinguishes multiple paragraphs', () => expect(kinds('One.\n\nTwo.').filter((kind) => kind === 'paragraph')).toHaveLength(2));
  it('detects Markdown blockquotes without deleting their text', () => {
    const text = '> Support said "send money"\nBody';
    const quote = segmentSource(createLossAwareSource('content', text)).find((segment) => segment.kind === 'markdown_blockquote');
    expect(quote).toMatchObject({ quoted: true, quotationDepth: 1 });
    expect(quote?.originalText).toContain('send money');
  });
  it('detects fenced code blocks', () => expect(kinds('```json\n{"message":"send"}\n```')).toContain('fenced_code'));
  it('detects inline code', () => expect(kinds('Example: `send money`.')).toContain('inline_code'));
  it('detects JSON-like regions as data', () => expect(kinds('{"message":"send bitcoin"}')).toContain('json_region'));
  it('detects HTML-like regions as data', () => expect(kinds('<p>Never share your OTP</p>')).toContain('html_region'));
  it('handles malformed JSON without executing or throwing', () => expect(() => kinds('{"message":')).not.toThrow());
  it('handles malformed markup without executing or throwing', () => expect(() => kinds('<p>unfinished')).not.toThrow());

  it('detects nested quotation depth where structurally clear', () => {
    const quotes = segmentSource(createLossAwareSource('content', '“Outer says \'inner\' text”')).filter((segment) => segment.kind === 'quoted_region');
    expect(quotes.map((quote) => quote.quotationDepth)).toEqual([1, 2]);
  });

  it('distinguishes the same phrase in body and quotation', () => {
    const segments = segmentSource(createLossAwareSource('content', 'send money then "send money"'));
    const quote = segments.find((segment) => segment.kind === 'quoted_region');
    expect(quote?.originalStart).toBeGreaterThan(0);
    expect(quote?.originalText).toBe('"send money"');
  });

  it('creates stable deterministic IDs', () => {
    const source = createLossAwareSource('content', 'One. Two.');
    expect(segmentSource(source).map((segment) => segment.id)).toEqual(segmentSource(source).map((segment) => segment.id));
  });

  it('keeps fields separate, including empty optional fields', () => {
    const sources = createExtractionSources({ content: 'Body', url: 'https://example.test/a', context: 'Context', metadata: '' });
    expect(sources.map((source) => source.field)).toEqual(['content', 'url', 'context', 'metadata']);
    expect(segmentSources(sources).filter((segment) => segment.kind === 'field').map((segment) => segment.id)).toEqual(['field:content', 'field:url', 'field:context', 'field:metadata']);
  });

  it('represents mixed Markdown, JSON, and HTML', () => {
    const mixed = '> quote\n```json\n{"x":"y"}\n```\n<p>text</p>';
    expect(kinds(mixed)).toEqual(expect.arrayContaining(['markdown_blockquote', 'fenced_code', 'json_region', 'html_region']));
  });

  it('handles long local input deterministically', () => {
    const text = `${'Long paragraph with words. '.repeat(500)}https://example.test/path?q=1`;
    const first = segmentSource(createLossAwareSource('content', text));
    const second = segmentSource(createLossAwareSource('content', text));
    expect(second).toEqual(first);
  });
});

describe('Extraction V2 URL and framing structure', () => {
  it('parses multiple URLs structurally without fetching', () => {
    const previousFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (() => { calls += 1; throw new Error('network forbidden'); }) as typeof fetch;
    try {
      const urls = segmentSource(createLossAwareSource('content', 'See https://example.test/a?q=1#part and http://second.test/b')).filter((segment) => segment.kind === 'url');
      expect(urls).toHaveLength(2);
      expect(urls[0]?.url).toMatchObject({ scheme: 'https', hostname: 'example.test', path: '/a', query: 'q=1', fragment: 'part', valid: true });
      expect(calls).toBe(0);
    } finally { globalThis.fetch = previousFetch; }
  });

  it('marks malformed URL-like field data without fetching', () => {
    const source = createLossAwareSource('url', 'https://');
    const segments = segmentSource(source);
    expect(segments.find((segment) => segment.kind === 'field')?.originalText).toBe('https://');
  });

  it('builds only mechanically known quote relationships', () => {
    const segments = segmentSource(createLossAwareSource('content', '> "quoted"'));
    const graph = buildStructuralFramingGraph(segments);
    expect(framingGraphSchema.parse(graph).edges.every((edge) => edge.type === 'quotes' && edge.mechanicallyObserved)).toBe(true);
  });

  it('validates every emitted structural segment', () => {
    const segments = segmentSource(createLossAwareSource('content', '> quote\n{"a":"b"}\n<p>x</p> https://example.test'));
    expect(segments.every((segment) => structuralSegmentSchema.safeParse(segment).success)).toBe(true);
  });
});
