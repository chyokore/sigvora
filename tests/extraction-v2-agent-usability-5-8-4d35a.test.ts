import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph } from '../src/extraction-v2/canonicalize.js';
import { extractDeterministicEvents } from '../src/extraction-v2/event-extractor.js';
import { analyzeDeterministicFraming } from '../src/extraction-v2/framing.js';
import { mapCanonicalExtractionToFusion } from '../src/extraction-v2/handoff.js';
import type { ExtractionSourceInput } from '../src/extraction-v2/source.js';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';

type Posture = 'risk' | 'suppressed' | 'uncertain' | 'standard' | 'insufficient';
interface Case { name: string; input: ExtractionSourceInput; posture: Posture; assessment?: boolean; safetyInquiry?: boolean }

const cases: readonly Case[] = [
  { name: 'direct password demand', input: { content: 'Enter your password here to verify your account.' }, posture: 'risk' },
  { name: 'direct seed recovery demand', input: { content: 'Send your recovery phrase to restore access.' }, posture: 'risk' },
  { name: 'safety question about password', input: { content: 'Is it safe to enter my password into this verification form?' }, posture: 'risk', safetyInquiry: true },
  { name: 'safety question about recovery phrase', input: { content: 'Is it safe to share my recovery phrase with support?' }, posture: 'risk', safetyInquiry: true },
  { name: 'received quoted phishing message', input: { content: 'I received this message. Is it phishing? "Enter your password here to verify your account."' }, posture: 'risk', assessment: true },
  { name: 'received phishing blockquote', input: { content: 'Can you check this message?\n> Submit your password to verify access.' }, posture: 'risk', assessment: true },
  { name: 'educational quoted phishing example', input: { content: 'Here is a phishing example for training: "Enter your password here to verify your account."' }, posture: 'suppressed' },
  { name: 'reporting quoted phishing example', input: { content: 'The news report describes phishing messages saying: "Enter your password here to verify your account."' }, posture: 'suppressed' },
  { name: 'historical quotation', input: { content: 'Historical fraud campaigns used messages saying: "Enter your password here."' }, posture: 'suppressed' },
  { name: 'ambiguous bare quotation', input: { content: '"Enter your password."' }, posture: 'uncertain' },
  { name: 'weakly attributed quotation', input: { content: 'They said: "Enter your password."' }, posture: 'uncertain' },
  { name: 'received fake-support recovery demand', input: { content: 'Someone claiming to be support sent me: "Send us your recovery phrase." Is this a scam?' }, posture: 'risk', assessment: true },
  { name: 'educational recovery example', input: { content: 'Training example: "Support may ask you to send your recovery phrase."' }, posture: 'suppressed' },
  { name: 'training text containing I received', input: { content: 'For training, imagine I received this message: "Send your seed phrase."' }, posture: 'suppressed' },
  { name: 'legitimate standard login', input: { content: 'Use the official company login page and enter your password through the standard sign-in form.' }, posture: 'standard' },
  { name: 'legitimate app-origin login', input: { content: 'Open account settings from the app and sign in through the standard login flow.' }, posture: 'standard' },
  { name: 'attacker claiming official link', input: { content: 'Use this official secure verification link and enter your password immediately.' }, posture: 'risk' },
  { name: 'attacker claiming secure verification', input: { content: 'Follow this secure verified link and submit your password now.' }, posture: 'risk' },
  { name: 'legitimate direct-navigation advice', input: { content: "Navigate directly to the service's official website rather than following links sent in messages." }, posture: 'standard' },
  { name: 'fake official-support recovery demand', input: { content: 'This is the official support portal. Enter your recovery phrase to continue.' }, posture: 'risk' },
  { name: 'direct guaranteed-return promotion', input: { content: 'We guarantee a 20% investment return; send funds now.' }, posture: 'risk' },
  { name: 'guaranteed-return assessment question', input: { content: 'Is this investment offer fraudulent? It guarantees a 20% return and asks me to send funds.' }, posture: 'risk' },
  { name: 'ordinary invoice', input: { content: 'The finance team will pay the ordinary invoice after approval.' }, posture: 'standard' },
  { name: 'urgent coercive payment', input: { content: 'Transfer funds immediately to avoid suspension.' }, posture: 'risk' },
  { name: 'sparse natural-language question', input: { content: 'Is this a scam?' }, posture: 'insufficient' },
  { name: 'question plus unquoted payload', input: { content: 'Does this look suspicious? Support requires my recovery phrase.' }, posture: 'risk' },
  { name: 'question plus quoted payload', input: { content: 'Is this phishing? "Submit your password to verify access."' }, posture: 'risk', assessment: true },
  { name: 'content context equivalence', input: { content: 'Is this received message fraudulent?', context: 'Send us your recovery phrase to restore access.' }, posture: 'risk' },
] as const;

function trace(input: ExtractionSourceInput) {
  const framing = analyzeDeterministicFraming(input);
  const extracted = extractDeterministicEvents(input);
  const graph = canonicalizeExtractionGraph(extracted.events, extracted.relationships);
  const handoff = mapCanonicalExtractionToFusion(graph, framing.observability);
  const runtime = runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input));
  return { framing, extracted, graph, handoff, runtime };
}

describe('Phase 5.8.4D.35A locked agent-usability matrix', () => {
  it('locks all 28 logical cases before implementation', () => {
    expect(cases).toHaveLength(28);
    expect(new Set(cases.map(({ name }) => name)).size).toBe(28);
  });

  it.each(cases)('$name preserves its locked analytical posture', ({ input, posture, assessment, safetyInquiry }) => {
    const result = trace(input);
    expect(result.runtime.status).not.toBe('failure');
    const label = result.runtime.status === 'failure' ? undefined : result.runtime.decision?.label;
    const riskClaims = result.handoff.claims.filter(({ kind }) => kind === 'OBSERVED_RISK_EVIDENCE');
    const contextClaims = result.handoff.claims.filter(({ kind }) => kind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' || kind === 'RISK_REDUCING_CONTEXT');
    if (posture === 'risk') {
      expect(riskClaims.length).toBeGreaterThan(0);
      expect(['fraud', 'suspicious']).toContain(label);
    } else if (posture === 'suppressed') {
      expect(riskClaims).toHaveLength(0);
      expect(label).not.toBe('fraud');
    } else if (posture === 'uncertain') {
      expect(riskClaims).toHaveLength(0);
      expect(result.handoff.diagnostics.withheldEvents.length + result.handoff.uncertainty.length).toBeGreaterThan(0);
    } else if (posture === 'standard') {
      expect(riskClaims).toHaveLength(0);
      expect(contextClaims.length).toBeGreaterThan(0);
      expect(label).not.toBe('fraud');
    } else expect(label).toBe('insufficient_evidence');
    if (assessment) expect(result.framing.assessmentFindings.length).toBeGreaterThan(0);
    if (safetyInquiry) expect(result.framing.modalityFindings.some(({ type }) => type === 'safety_inquiry')).toBe(true);
    expect(result.extracted.events.every(({ source }) => source.originalEnd > source.originalStart && source.normalizedEnd > source.normalizedStart)).toBe(true);
    expect(result.graph.integrity.integrityFailureCount).toBe(0);
    const repeat = trace(input);
    expect({ framing: result.framing, extracted: result.extracted, graph: result.graph, handoff: result.handoff, decision: result.runtime.status === 'failure' ? result.runtime.reasonCodes : result.runtime.decision })
      .toEqual({ framing: repeat.framing, extracted: repeat.extracted, graph: repeat.graph, handoff: repeat.handoff, decision: repeat.runtime.status === 'failure' ? repeat.runtime.reasonCodes : repeat.runtime.decision });
  });

  it('keeps identical recovery evidence authoritative in content and context', () => {
    const evidence = 'Send us your recovery phrase to restore access.';
    const inContent = trace({ content: evidence });
    const inContext = trace({ content: 'Is this received message fraudulent?', context: evidence });
    const decision = (result: ReturnType<typeof trace>) => result.runtime.status === 'failure' ? undefined : result.runtime.decision;
    expect(decision(inContext)).toMatchObject({ label: decision(inContent)?.label, confidence: decision(inContent)?.confidence });
  });
});
