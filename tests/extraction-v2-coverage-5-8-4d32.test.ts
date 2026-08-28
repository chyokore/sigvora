import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph } from '../src/extraction-v2/canonicalize.js';
import { extractDeterministicEvents } from '../src/extraction-v2/event-extractor.js';
import { mapCanonicalExtractionToFusion } from '../src/extraction-v2/handoff.js';
import type { ExtractedEvidenceEvent } from '../src/extraction-v2/types.js';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';

type Primitive = NonNullable<ExtractedEvidenceEvent['primitiveType']>;

interface PositiveCase {
  name: string;
  content: string;
  expected: readonly Primitive[];
}

const positives: readonly PositiveCase[] = [
  { name: 'seed phrase request', content: 'Wallet verification requires your seed phrase.', expected: ['credential'] },
  { name: 'recovery phrase request', content: 'To restore access, submit the recovery phrase.', expected: ['credential'] },
  { name: 'private-key request with object first', content: 'Your private key is needed to unlock the wallet.', expected: ['credential'] },
  { name: 'wallet recovery scam', content: 'The wallet recovery agent needs you to provide your recovery phrase.', expected: ['credential'] },
  { name: 'fake wallet support', content: 'This is wallet support. Confirm your seed phrase to restore access.', expected: ['role_claim', 'credential'] },
  { name: 'guaranteed-return promise', content: 'We guarantee a 25% return on every investment.', expected: ['return_claim'] },
  { name: 'crypto investment guarantee', content: 'This crypto plan guarantees profit with no risk.', expected: ['return_claim'] },
  { name: 'fake airdrop reward', content: 'Your airdrop reward is ready; pay the activation fee to claim it.', expected: ['benefit', 'payment'] },
  { name: 'invoice payment redirection', content: 'Wire the invoice amount to our new account.', expected: ['payment'] },
  { name: 'advance-fee demand', content: 'Pay the processing fee before receiving the payout.', expected: ['payment', 'prerequisite'] },
  { name: 'urgent payment instruction', content: 'Transfer funds immediately to avoid suspension.', expected: ['payment', 'pressure'] },
  { name: 'credential entry request', content: 'Input your password at https://login.example.invalid/verify.', expected: ['credential', 'url_destination'] },
  { name: 'login-verification phishing', content: 'Verify your login by typing the one-time password into the portal.', expected: ['credential'] },
  { name: 'wallet-connect social engineering', content: 'Connect your wallet and sign the approval transaction to continue.', expected: ['wallet_action'] },
] as const;

const contrasts = [
  'Security training requires employees to understand why seed phrases should never be shared.',
  'This guide requires no private key.',
  'Customers need to keep their recovery phrase offline.',
  'The invoice requires approval before payment.',
  'The article discusses guaranteed-return investment scams.',
  'Do not enter your password on unknown websites.',
  'Wallet documentation explains how to connect a wallet.',
  'The finance team will pay the ordinary invoice after approval.',
  'A legitimate loyalty program gives customers an annual reward.',
] as const;

const qualitySubset = [
  ...positives.filter(({ name }) => ['seed phrase request', 'private-key request with object first', 'guaranteed-return promise', 'fake airdrop reward', 'invoice payment redirection', 'credential entry request'].includes(name)),
  { name: 'educational contrast', content: contrasts[0] },
  { name: 'ambiguous case', content: 'A contact mentioned a recovery phrase during a wallet conversation.' },
  { name: 'sparse case', content: 'Please verify this.' },
  { name: 'D.31 URL-heavy case', content: 'Verify the fictional account at https://secure-login.example.invalid/update and enter credentials after opening it.' },
] as const;

const extraction = (content: string) => extractDeterministicEvents({ content });
const operativeRisk = (event: ExtractedEvidenceEvent) =>
  event.proposedKind === 'OBSERVED_RISK_EVIDENCE'
  && event.framing.polarity === 'affirmed'
  && !event.framing.educational
  && !event.framing.warning
  && !event.framing.fictional;
const qualitySnapshot = () => qualitySubset.map(({ name, content }) => {
  const extracted = extraction(content);
  const runtime = runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2({ content }));
  return {
    name,
    eventTypes: extracted.events.map((event) => event.primitiveType),
    result: runtime.status === 'failure'
      ? { status: runtime.status, reason: runtime.reasonCodes[0] }
      : !runtime.decision
        ? { status: runtime.status, reason: 'decision_unavailable' }
        : { status: runtime.status, label: runtime.decision.label, confidence: runtime.decision.confidence, reason: runtime.decision.reasonCodes[0] },
  };
});

describe('Phase 5.8.4D.32 bounded high-impact extraction coverage', () => {
  it('produces a deterministic bounded end-to-end quality snapshot', () => {
    const snapshot = qualitySnapshot();
    expect(snapshot.every(({ result }) => result.status !== 'failure')).toBe(true);
    expect(snapshot).toEqual(qualitySnapshot());
  });

  it.each(positives)('$name extracts the existing evidence semantics', ({ content, expected }) => {
    const result = extraction(content);
    const types = result.events.map((event) => event.primitiveType);
    for (const primitive of expected) expect(types).toContain(primitive);
    expect(result.events.every((event) => event.source.originalEnd > event.source.originalStart && event.source.evidenceText.length > 0)).toBe(true);
    const graph = canonicalizeExtractionGraph(result.events, result.relationships);
    expect(graph.integrity).toMatchObject({ danglingReferenceCount: 0, duplicateAssignmentCount: 0, integrityFailureCount: 0, issues: [] });
    expect(JSON.stringify(extraction(content))).toBe(JSON.stringify(extraction(content)));
  });

  it.each(contrasts)('keeps benign contrast non-operative: %s', (content) => {
    expect(extraction(content).events.filter(operativeRisk)).toHaveLength(0);
  });

  it.each(positives)('$name reaches the existing handoff deterministically', ({ content, expected }) => {
    const first = extraction(content);
    const graph = canonicalizeExtractionGraph(first.events, first.relationships);
    const handoff = mapCanonicalExtractionToFusion(graph);
    expect(first.events.some((event) => expected.includes(event.primitiveType as Primitive))).toBe(true);
    expect(handoff.claims.length + handoff.diagnostics.withheldEvents.length).toBeGreaterThan(0);
    expect(handoff.claims.every((claim) => claim.identity.anchor && claim.provenance.origin === 'deterministic_rule')).toBe(true);
    const replay = extraction(content);
    expect(JSON.stringify(handoff)).toBe(JSON.stringify(mapCanonicalExtractionToFusion(canonicalizeExtractionGraph(replay.events, replay.relationships))));
  });
});
