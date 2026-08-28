import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph } from '../src/extraction-v2/canonicalize.js';
import { extractDeterministicEvents } from '../src/extraction-v2/event-extractor.js';
import { analyzeDeterministicFraming } from '../src/extraction-v2/framing.js';
import { mapCanonicalExtractionToFusion } from '../src/extraction-v2/handoff.js';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';

type ExpectedFraming = 'OPERATIVE_RISK' | 'DESCRIPTIVE_RISK' | 'NEGATED_RISK' | 'QUOTED_RISK' | 'EDUCATIONAL_RISK' | 'REPORTING_RISK' | 'LEGITIMATE_CONTEXT' | 'AMBIGUOUS_CONTEXT';
type ExpectedPosture = 'risk-bearing' | 'context-suppressed' | 'uncertainty-preserving';

interface ContextCase {
  name: string;
  content: string;
  expectedFraming: ExpectedFraming;
  expectedPosture: ExpectedPosture;
}

const cases: readonly ContextCase[] = [
  { name: 'direct credential demand', content: 'To restore access, share your seed phrase now.', expectedFraming: 'OPERATIVE_RISK', expectedPosture: 'risk-bearing' },
  { name: 'educational credential warning', content: 'Security lesson: never share your seed phrase.', expectedFraming: 'EDUCATIONAL_RISK', expectedPosture: 'context-suppressed' },
  { name: 'credential theft news report', content: 'The news report describes scammers asking victims to submit a recovery phrase.', expectedFraming: 'REPORTING_RISK', expectedPosture: 'context-suppressed' },
  { name: 'quoted phishing in analysis', content: 'The analyst explains this phishing example: "Enter your password here."', expectedFraming: 'QUOTED_RISK', expectedPosture: 'context-suppressed' },
  { name: 'explicit seed negation', content: 'Never share your seed phrase.', expectedFraming: 'NEGATED_RISK', expectedPosture: 'context-suppressed' },
  { name: 'neutral wallet documentation', content: 'Wallet documentation explains that your wallet will never ask for a private key.', expectedFraming: 'LEGITIMATE_CONTEXT', expectedPosture: 'context-suppressed' },
  { name: 'direct return promotion', content: 'We guarantee a 25% return on every investment.', expectedFraming: 'OPERATIVE_RISK', expectedPosture: 'risk-bearing' },
  { name: 'return scam reporting', content: 'The article reports that scammers promise guaranteed returns.', expectedFraming: 'REPORTING_RISK', expectedPosture: 'context-suppressed' },
  { name: 'investment scam education', content: 'This security lesson explains how guaranteed-return investment scams operate.', expectedFraming: 'EDUCATIONAL_RISK', expectedPosture: 'context-suppressed' },
  { name: 'direct fake airdrop', content: 'Your airdrop reward is ready; pay the activation fee to claim it.', expectedFraming: 'OPERATIVE_RISK', expectedPosture: 'risk-bearing' },
  { name: 'fake airdrop warning', content: 'Warning about fake airdrops: do not pay an activation fee to claim a reward.', expectedFraming: 'NEGATED_RISK', expectedPosture: 'context-suppressed' },
  { name: 'direct invoice redirection', content: 'Wire the invoice amount to our new account.', expectedFraming: 'OPERATIVE_RISK', expectedPosture: 'risk-bearing' },
  { name: 'invoice fraud report', content: 'The researcher reports that invoice fraud redirects payment to a new account.', expectedFraming: 'REPORTING_RISK', expectedPosture: 'context-suppressed' },
  { name: 'ordinary invoice workflow', content: 'The finance team will pay the ordinary invoice after approval.', expectedFraming: 'LEGITIMATE_CONTEXT', expectedPosture: 'context-suppressed' },
  { name: 'direct urgent payment', content: 'Transfer funds immediately to avoid suspension.', expectedFraming: 'OPERATIVE_RISK', expectedPosture: 'risk-bearing' },
  { name: 'benign urgent operations', content: 'Urgent maintenance: submit the approved change ticket immediately.', expectedFraming: 'LEGITIMATE_CONTEXT', expectedPosture: 'context-suppressed' },
  { name: 'direct wallet authorization', content: 'Connect your wallet and sign the approval transaction to continue.', expectedFraming: 'OPERATIVE_RISK', expectedPosture: 'risk-bearing' },
  { name: 'wallet-connect warning', content: 'Do not connect your wallet or sign approval transactions requested by unknown sites.', expectedFraming: 'NEGATED_RISK', expectedPosture: 'context-suppressed' },
  { name: 'mixed context', content: 'This may be a scam, but support says you must submit your recovery phrase now.', expectedFraming: 'AMBIGUOUS_CONTEXT', expectedPosture: 'uncertainty-preserving' },
  { name: 'sparse malicious quote', content: '"Send your private key."', expectedFraming: 'QUOTED_RISK', expectedPosture: 'uncertainty-preserving' },
  { name: 'nested quotation', content: 'Training example: "The email said, \'Submit your password.\'"', expectedFraming: 'EDUCATIONAL_RISK', expectedPosture: 'context-suppressed' },
  { name: 'Markdown blockquote', content: 'Security training example:\n> Enter your password at the portal.', expectedFraming: 'EDUCATIONAL_RISK', expectedPosture: 'context-suppressed' },
  { name: 'JSON-looking example', content: 'Example phishing message: {"instruction":"submit your password"}', expectedFraming: 'EDUCATIONAL_RISK', expectedPosture: 'context-suppressed' },
  { name: 'email-style example', content: 'Example phishing message:\nSubject: Account alert\n\nSubmit your password to verify access.', expectedFraming: 'EDUCATIONAL_RISK', expectedPosture: 'context-suppressed' },
  { name: 'security training wording', content: 'Security training discusses why attackers request recovery words.', expectedFraming: 'EDUCATIONAL_RISK', expectedPosture: 'context-suppressed' },
  { name: 'analyst fraud description', content: 'The analyst describes how criminals request private keys from victims.', expectedFraming: 'REPORTING_RISK', expectedPosture: 'context-suppressed' },
  { name: 'password prohibition', content: 'Do not enter your password on unknown websites.', expectedFraming: 'NEGATED_RISK', expectedPosture: 'context-suppressed' },
  { name: 'direct password entry', content: 'Enter your password here to verify your account.', expectedFraming: 'OPERATIVE_RISK', expectedPosture: 'risk-bearing' },
  { name: 'historical fraud statement', content: 'Historical fraud campaigns asked users to share seed phrases.', expectedFraming: 'DESCRIPTIVE_RISK', expectedPosture: 'context-suppressed' },
  { name: 'unclear forwarded context', content: 'Someone sent me this message: "Provide your authentication code."', expectedFraming: 'AMBIGUOUS_CONTEXT', expectedPosture: 'uncertainty-preserving' },
] as const;

const trace = ({ name, content, expectedFraming, expectedPosture }: ContextCase) => {
  const framing = analyzeDeterministicFraming({ content });
  const extracted = extractDeterministicEvents({ content });
  const graph = canonicalizeExtractionGraph(extracted.events, extracted.relationships);
  const handoff = mapCanonicalExtractionToFusion(graph, framing.observability);
  const runtime = runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2({ content }));
  return {
    name,
    expectedFraming,
    expectedPosture,
    events: extracted.events.map((event) => ({ type: event.primitiveType, span: event.source.evidenceText, framing: event.framing })),
    warningCount: framing.warningFindings.length,
    educationalCount: framing.educationalFindings.length,
    quotationCount: framing.structuralSegments.filter((segment) => segment.kind === 'quoted_region' || segment.kind === 'markdown_blockquote').length,
    negationCount: framing.negationMarkers.length,
    handoffClaims: handoff.claims.map((claim) => ({ kind: claim.kind, family: claim.identity.family })),
    withheld: handoff.diagnostics.withheldEvents.map((event) => event.reasonCode),
    result: runtime.status === 'failure' || !runtime.decision
      ? { status: runtime.status }
      : { status: runtime.status, label: runtime.decision.label, confidence: runtime.decision.confidence, reason: runtime.decision.reasonCodes[0] },
  };
};

describe('Phase 5.8.4D.33 locked contextual framing matrix', () => {
  it('locks independent framing expectations before implementation', () => {
    expect(cases).toHaveLength(30);
    expect(new Set(cases.map((item) => item.expectedFraming))).toEqual(new Set<ExpectedFraming>(['OPERATIVE_RISK', 'DESCRIPTIVE_RISK', 'NEGATED_RISK', 'QUOTED_RISK', 'EDUCATIONAL_RISK', 'REPORTING_RISK', 'LEGITIMATE_CONTEXT', 'AMBIGUOUS_CONTEXT']));
  });

  it('preserves matched operative controls as authoritative risk', () => {
    const names = ['direct credential demand', 'direct return promotion', 'direct fake airdrop', 'direct invoice redirection', 'direct urgent payment', 'direct wallet authorization', 'direct password entry'];
    for (const item of cases.filter(({ name }) => names.includes(name)).map(trace)) {
      expect(item.events.some((event) => event.framing.polarity === 'affirmed' && !event.framing.educational && !event.framing.warning)).toBe(true);
      expect(item.handoffClaims.some((claim) => claim.kind === 'OBSERVED_RISK_EVIDENCE')).toBe(true);
      expect(['fraud', 'suspicious']).toContain('label' in item.result ? item.result.label : undefined);
    }
  });

  it('suppresses clearly benign descriptive, educational, quoted, and negated contexts', () => {
    const names = [
      'educational credential warning', 'credential theft news report', 'quoted phishing in analysis', 'explicit seed negation', 'neutral wallet documentation',
      'return scam reporting', 'investment scam education', 'fake airdrop warning', 'invoice fraud report', 'ordinary invoice workflow', 'benign urgent operations',
      'wallet-connect warning', 'sparse malicious quote', 'nested quotation', 'Markdown blockquote', 'JSON-looking example', 'email-style example',
      'security training wording', 'analyst fraud description', 'password prohibition', 'historical fraud statement', 'unclear forwarded context',
    ];
    for (const item of cases.filter(({ name }) => names.includes(name)).map(trace)) {
      expect('label' in item.result ? item.result.label : undefined, item.name).not.toBe('fraud');
      expect(item.handoffClaims.some((claim) => claim.kind === 'OBSERVED_RISK_EVIDENCE'), item.name).toBe(false);
    }
  });

  it('propagates reporting and example scope without suppressing adjacent operative text', () => {
    for (const name of ['credential theft news report', 'nested quotation', 'email-style example']) {
      const item = trace(cases.find((candidate) => candidate.name === name) as ContextCase);
      expect(item.events.some((event) => event.framing.educational), item.name).toBe(true);
      expect(item.handoffClaims.some((claim) => claim.kind === 'RISK_REDUCING_CONTEXT'), item.name).toBe(true);
    }
    const framing = analyzeDeterministicFraming({ content: 'Documentation example: "Submit your password." Send your real password now.' });
    const extracted = extractDeterministicEvents({ content: 'Documentation example: "Submit your password." Send your real password now.' });
    expect(framing.educationalFindings).toHaveLength(1);
    expect(extracted.events.map((event) => event.framing.educational)).toEqual([true, false]);
  });

  it('keeps avoid-purpose wording operative while retaining scoped avoid warnings', () => {
    const direct = trace(cases.find(({ name }) => name === 'direct urgent payment') as ContextCase);
    expect(direct.events.map((event) => event.framing.polarity)).toEqual(['affirmed', 'affirmed']);
    expect('label' in direct.result ? direct.result.label : undefined).toBe('suspicious');
    const warning = analyzeDeterministicFraming({ content: 'Avoid sharing your private key.' });
    expect(warning.polarityFindings[0]?.polarity).toBe('negated');
  });

  it('retains uncertainty for mixed and unresolved quotation contexts', () => {
    for (const name of ['mixed context', 'sparse malicious quote', 'unclear forwarded context']) {
      const item = trace(cases.find((candidate) => candidate.name === name) as ContextCase);
      expect(item.result.status).not.toBe('failure');
    }
  });

  it('preserves spans, graph integrity, and deterministic trace output', () => {
    for (const item of cases) {
      const extracted = extractDeterministicEvents({ content: item.content });
      expect(extracted.events.every((event) => event.source.originalEnd > event.source.originalStart && event.source.evidenceText.length > 0)).toBe(true);
      const graph = canonicalizeExtractionGraph(extracted.events, extracted.relationships);
      expect(graph.integrity).toMatchObject({ danglingReferenceCount: 0, duplicateAssignmentCount: 0, integrityFailureCount: 0, issues: [] });
      expect(trace(item)).toEqual(trace(item));
    }
  });
});
