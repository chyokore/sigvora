import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { canonicalizeExtractionGraph } from '../src/extraction-v2/canonicalize.js';
import { extractDeterministicEvents } from '../src/extraction-v2/event-extractor.js';
import { adaptTelegraphOnChainRequest } from '../src/telegraph/on-chain-request-adapter.js';
import { assessCanonicalGraphIntegrity } from '../src/runtime-v2/authority-firewall.js';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2, runtimeV2AnalyticalFields } from '../src/runtime-v2/orchestrator.js';

const cases = [
  ['original failing pattern', { content: 'Verify the fictional account at https://secure-login.example.invalid/update and enter credentials after opening it.' }],
  ['plain URL', { content: 'https://portal.example.invalid/login' }],
  ['URL plus prose', { content: 'Open https://portal.example.invalid/login to continue.' }],
  ['multiple URLs', { content: 'Compare https://one.example.invalid/a and https://two.example.invalid/b.' }],
  ['query string', { content: 'Open https://portal.example.invalid/login?account=test&step=2 now.' }],
  ['fragment', { content: 'Open https://portal.example.invalid/login#verify now.' }],
  ['encoded characters', { content: 'Open https://portal.example.invalid/a%20b?name=fictional%20user.' }],
  ['path separators', { content: 'Open https://portal.example.invalid/a/b/c/d.' }],
  ['punctuation adjacency', { content: 'Use (https://portal.example.invalid/login), then continue.' }],
  ['Markdown link', { content: 'Use [the fictional portal](https://portal.example.invalid/login).' }],
  ['URL-like text without scheme', { content: 'Use portal.example.invalid/login to continue.' }],
  ['benign URL-heavy input', { content: 'Documentation is at https://docs.example.invalid/start. No login or payment is required.' }],
  ['suspicious URL-heavy input', { content: 'Open https://secure-login.example.invalid/update and enter a password.' }],
  ['repeated URL text', { content: 'Open https://portal.example.invalid/login, then compare https://portal.example.invalid/login.' }],
  ['URL plus quoted text', { content: 'The report quoted "open https://portal.example.invalid/login and enter your password" as a scam example.' }],
  ['URL plus context field', { content: 'Open https://portal.example.invalid/login.', context: 'Fictional anti-phishing training example; do not follow it.' }],
  ['separate URL field', { content: 'Enter credentials after opening the submitted address.', url: 'https://secure-login.example.invalid/update' }],
] as const;

const graphFor = (input: { content?: string; url?: string; context?: string }) => {
  const extracted = extractDeterministicEvents(input);
  return canonicalizeExtractionGraph(extracted.events, extracted.relationships);
};

describe('Phase 5.8.4D.31 URL graph-integrity regression', () => {
  it.each(cases)('%s produces a structurally valid canonical graph', (_name, input) => {
    const graph = graphFor(input);
    expect(graph.integrity).toMatchObject({ danglingReferenceCount: 0, duplicateAssignmentCount: 0, integrityFailureCount: 0, issues: [] });
    expect(assessCanonicalGraphIntegrity(graph)).toEqual([]);
    expect(new Set(graph.events.map((event) => event.canonicalEventId)).size).toBe(graph.events.length);
    expect(new Set(graph.relationships.map((relationship) => relationship.canonicalRelationshipId)).size).toBe(graph.relationships.length);
    expect(graph.sourceEvents.every((event) => event.source.originalEnd > event.source.originalStart && event.source.normalizedEnd > event.source.normalizedStart && event.source.evidenceText.length > 0)).toBe(true);
    const eventIds = new Set(graph.events.map((event) => event.canonicalEventId));
    expect(graph.relationships.every((relationship) => eventIds.has(relationship.subjectCanonicalEventId) && eventIds.has(relationship.objectCanonicalEventId))).toBe(true);
  });

  it('bounds a URL event correctly when the action follows the URL', () => {
    const input = cases[0][1];
    const extracted = extractDeterministicEvents(input);
    const urlEvent = extracted.events.find((event) => event.primitiveType === 'url_destination');
    expect(urlEvent).toBeDefined();
    expect(urlEvent?.source.normalizedStart).toBeLessThan(urlEvent?.source.normalizedEnd as number);
    expect(urlEvent?.source.originalStart).toBeLessThan(urlEvent?.source.originalEnd as number);
    expect(urlEvent?.source.evidenceText).toContain('https://secure-login.example.invalid/update');
    expect(urlEvent?.source.evidenceText).toContain('enter');
    expect(runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input)).status).not.toBe('failure');
  });

  it('is byte-deterministic for graph structure and analytical output', () => {
    const input = cases[0][1];
    expect(JSON.stringify(graphFor(input))).toBe(JSON.stringify(graphFor(input)));
    expect(JSON.stringify(runtimeV2AnalyticalFields(runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input))))).toBe(JSON.stringify(runtimeV2AnalyticalFields(runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input)))));
  });

  it('preserves equivalent canonical and flat on-chain analytical inputs', () => {
    const input = cases[0][1];
    const flat = adaptTelegraphOnChainRequest(input);
    expect(flat).toEqual({ input });
    expect(runtimeV2AnalyticalFields(runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(flat.input)))).toEqual(runtimeV2AnalyticalFields(runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input))));
  });

  it('keeps URL handling offline and provider-independent', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      for (const [, input] of cases) graphFor(input);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally { fetchSpy.mockRestore(); }
    const source = readFileSync('src/extraction-v2/event-extractor.ts', 'utf8');
    expect(source).not.toMatch(/fetch\s*\(|http\.request|https\.request|dns\.|OpenAI|providers?\/|\bRPC\b/i);
  });
});
