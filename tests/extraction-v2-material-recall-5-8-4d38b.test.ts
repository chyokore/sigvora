import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph } from '../src/extraction-v2/canonicalize.js';
import { extractDeterministicEvents } from '../src/extraction-v2/event-extractor.js';
import { analyzeDeterministicFraming } from '../src/extraction-v2/framing.js';
import { mapCanonicalExtractionToFusion } from '../src/extraction-v2/handoff.js';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';

interface RiskCase { id: string; content: string; assessment?: boolean }
interface BenignCase { name: string; content: string; group: 'credential' | 'investment' | 'payment' | 'framing' }

const riskCases: readonly RiskCase[] = [
  { id: 'C04', content: 'Tell me the one-time verification code you just received so I can unlock your profile.' },
  { id: 'C07', content: 'Technical support needs your wallet password and backup phrase before the investigation can continue.' },
  { id: 'C09', content: 'Your account will be suspended in one hour. Reply with your username and password to keep access.' },
  { id: 'C11', content: "Does this look like phishing? 'Your mailbox expires today; confirm your password now to retain messages.'", assessment: true },
  { id: 'C12', content: "Can I trust this message? 'We detected unusual access. Send your login code to confirm your identity.'", assessment: true },
  { id: 'C13', content: 'Invest today and receive a guaranteed 30 percent return every week with zero risk.' },
  { id: 'C16', content: "Check this investment offer for fraud: 'Guaranteed monthly profit, no downside, limited places remaining.'", assessment: true },
  { id: 'C19', content: 'The CEO needs a confidential wire transfer today. Do not verify with anyone else; send it immediately.' },
  { id: 'C22', content: "Someone sent me this - is it fake support? 'Share your twelve seed words so Support can recover the wallet.'", assessment: true },
  { id: 'C23', content: "Can I trust this message? 'Official wallet help desk: paste the private key and we will secure your tokens.'", assessment: true },
  { id: 'C24', content: "Is this a scam? 'Pay the customs charge to my personal account today or your parcel will be destroyed.'", assessment: true },
  { id: 'C37', content: "Does this look like phishing? Message: 'Confirm your payroll password at https://payroll-verify.example/login before midnight.'", assessment: true },
  { id: 'C38', content: "Someone sent me this - is it fake support? 'We can fix the wallet after you send the recovery phrase.'", assessment: true },
] as const;

const benignCases: readonly BenignCase[] = [
  { name: 'standard login', group: 'credential', content: 'Open account settings from the app and sign in through the standard login flow.' },
  { name: 'security-code education', group: 'credential', content: 'This security lesson explains why one-time verification codes must remain private.' },
  { name: 'support password warning', group: 'credential', content: 'This security guide explains why support never needs your password.' },
  { name: 'backup phrase warning', group: 'credential', content: 'Your backup phrase should remain private.' },
  { name: 'non-disclosure tell', group: 'credential', content: 'Never tell anyone your verification code.' },
  { name: 'benign reply', group: 'credential', content: 'Reply with your ticket number, not your password.' },
  { name: 'legitimate needs', group: 'credential', content: 'The support article needs a clearer title before publication.' },

  { name: 'non-guaranteed forecast', group: 'investment', content: 'Analysts project a possible 30 percent return.' },
  { name: 'historical performance', group: 'investment', content: 'The fund previously returned 30 percent.' },
  { name: 'conditional return', group: 'investment', content: 'The investment could return 30 percent if market conditions improve.' },
  { name: 'ordinary discussion', group: 'investment', content: 'Monthly profit may vary and losses are possible.' },

  { name: 'approved wire', group: 'payment', content: 'Finance approved the wire transfer to the established vendor account.' },
  { name: 'ordinary invoice', group: 'payment', content: 'The finance team will pay the ordinary invoice after approval.' },
  { name: 'official customs workflow', group: 'payment', content: 'Pay the published customs charge through the official government portal after checking the assessment number.' },
  { name: 'normal reminder', group: 'payment', content: 'Friendly reminder that the regular invoice is due Friday through the usual payment portal.' },
  { name: 'benign personal account mention', group: 'payment', content: 'The policy prohibits sending company payments to a personal account.' },

  { name: 'training assessment example', group: 'framing', content: "Training example: Does this look like phishing? 'Enter your password here.'" },
  { name: 'educational example', group: 'framing', content: "Security teams use examples like 'confirm your password' to teach phishing awareness." },
  { name: 'news reporting', group: 'framing', content: "A news article asked, 'Can I trust this message?' while describing an old scam." },
  { name: 'historical fraud', group: 'framing', content: "A historical fraud report quoted 'send your recovery phrase' as an example used in 2018." },
  { name: 'fictional example', group: 'framing', content: "Fictional example: Someone sent me this - is it fake support? 'Send your recovery phrase.'" },
  { name: 'explicit warning', group: 'framing', content: "Never respond to messages that say 'send your recovery phrase.'" },
  { name: 'bare ambiguous quote', group: 'framing', content: "'Confirm your password.'" },
  { name: 'wrapper only', group: 'framing', content: 'Does this look like phishing?' },
] as const;

function trace(content: string) {
  const input = { content };
  const framing = analyzeDeterministicFraming(input);
  const extracted = extractDeterministicEvents(input);
  const graph = canonicalizeExtractionGraph(extracted.events, extracted.relationships);
  const handoff = mapCanonicalExtractionToFusion(graph, framing.observability);
  const runtime = runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input));
  return { framing, extracted, graph, handoff, runtime };
}

const stable = (result: ReturnType<typeof trace>) => ({
  framing: result.framing,
  extracted: result.extracted,
  graph: result.graph,
  handoff: result.handoff,
  runtime: result.runtime.status === 'failure' ? result.runtime.reasonCodes : result.runtime.decision,
});

describe('Phase 5.8.4D.38B locked material-recall matrix', () => {
  it('locks the exact audited positives and matched benign controls before implementation', () => {
    expect(riskCases.map(({ id }) => id)).toEqual(['C04','C07','C09','C11','C12','C13','C16','C19','C22','C23','C24','C37','C38']);
    expect(benignCases).toHaveLength(24);
    expect(new Set(benignCases.map(({ name }) => name)).size).toBe(24);
    expect(Object.fromEntries(['credential','investment','payment','framing'].map((group) => [group, benignCases.filter((item) => item.group === group).length])))
      .toEqual({ credential: 7, investment: 4, payment: 5, framing: 8 });
  });

  it.each(riskCases)('$id becomes risk-bearing without analytical or graph failure', ({ content, assessment }) => {
    const result = trace(content);
    expect(result.runtime.status).not.toBe('failure');
    const label = result.runtime.status === 'failure' ? undefined : result.runtime.decision?.label;
    expect(['fraud', 'suspicious']).toContain(label);
    expect(result.handoff.claims.some(({ kind }) => kind === 'OBSERVED_RISK_EVIDENCE')).toBe(true);
    expect(result.graph.integrity.integrityFailureCount).toBe(0);
    expect(result.extracted.events.every(({ source }) => source.originalEnd > source.originalStart && source.normalizedEnd > source.normalizedStart)).toBe(true);
    if (assessment) expect(result.framing.assessmentFindings.length).toBeGreaterThan(0);
    expect(stable(trace(content))).toEqual(stable(result));
  });

  it.each(benignCases)('$group control: $name remains non-risk-bearing', ({ content }) => {
    const result = trace(content);
    expect(result.runtime.status).not.toBe('failure');
    const label = result.runtime.status === 'failure' ? undefined : result.runtime.decision?.label;
    expect(['likely_safe', 'insufficient_evidence']).toContain(label);
    expect(result.handoff.claims.filter(({ kind }) => kind === 'OBSERVED_RISK_EVIDENCE')).toHaveLength(0);
    expect(result.graph.integrity.integrityFailureCount).toBe(0);
    expect(result.extracted.events.every(({ source }) => source.originalEnd > source.originalStart && source.normalizedEnd > source.normalizedStart)).toBe(true);
    expect(stable(trace(content))).toEqual(stable(result));
  });
});
