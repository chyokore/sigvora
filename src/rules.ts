import { SIGNAL_WEIGHTS as W } from './config.js';
import type { NormalizedInput, Severity, WeightedSignal } from './types.js';

interface Rule { code: string; category: string; severity: Severity; weight: number; description: string; patterns: RegExp[] }
const rule = (code: string, category: string, severity: Severity, weight: number, description: string, ...patterns: RegExp[]): Rule => ({ code, category, severity, weight, description, patterns });

const riskRules: Rule[] = [
  rule('CREDENTIAL_REQUEST', 'credential_theft', 'high', W.credentialRequest, 'Requests a secret credential or wallet recovery phrase', /\b(seed phrase|recovery phrase|private key|wallet password|login password)\b/, /\b(s e e d|s\.e\.e\.d)\b.{0,12}\b(phrase|words)\b/),
  rule('PHISHING_LINK', 'phishing', 'high', W.phishingLink, 'Directs the recipient to verify or unlock an account through a link', /\b(click|visit|open|follow)\b.{0,35}\b(link|account|verify|unlock|restore|portal)\b/, /\bverify\b.{0,25}\b(account|wallet|identity)\b.{0,25}\b(link|immediately|now|portal)\b/),
  rule('ADVANCE_PAYMENT', 'advance_fee', 'high', W.advancePayment, 'Requires payment before promised value is delivered', /\b(pay|send|transfer)\b.{0,35}\b(fee|deposit|crypto|money|tax|charge)\b.{0,50}\b(receive|release|claim|unlock|start|refund|deliver)\b/, /\b(upfront|advance|processing|release) (fee|payment|deposit|charge)\b/),
  rule('UNREALISTIC_RETURN', 'investment', 'high', W.unrealisticReturn, 'Promises guaranteed or implausible financial returns', /\bguaranteed?\b.{0,35}\b(return|profit|income|double|earnings?)\b/, /\b(double|triple) your (money|crypto|investment|coins?)\b/, /\b\d{2,}%\b.{0,25}\b(daily|weekly|guaranteed|return|profit)\b/),
  rule('URGENCY', 'pressure', 'medium', W.urgency, 'Uses extreme time pressure to force action', /\b(act now|immediately|within (?:the next )?\d+ (?:minutes?|hours?)|last chance|expires? today|urgent action|before it is too late)\b/),
  rule('IMPERSONATION', 'impersonation', 'medium', W.impersonation, 'Claims authority or identity to compel action', /\b(i am|i'm|this is|speaking for)\b.{0,25}\b(ceo|director|police|tax office|bank manager|administrator|manager|founder)\b/, /\bon behalf of\b.{0,25}\b(management|government|executive|finance)\b/),
  rule('SUSPICIOUS_PAYMENT', 'payment', 'medium', W.suspiciousPayment, 'Requests a hard-to-reverse or unusual payment', /\b(send|transfer|pay|wire)\b.{0,40}\b(bitcoin|btc|eth|crypto|gift cards?|wallet address|voucher)\b/, /\bpayment\b.{0,30}\b(wallet address|gift card|crypto only)\b/),
  rule('SECRECY_REQUEST', 'social_engineering', 'medium', W.secrecyRequest, 'Asks the recipient to conceal the interaction', /\b(do not tell|don't tell|keep this (?:strictly )?secret|between us|avoid telling|no one else needs to know)\b/),
  rule('PRIZE_FEE', 'giveaway', 'high', W.prizeFee, 'Links a prize or giveaway to a payment or credential request', /\b(won|winner|prize|giveaway|airdrop|reward)\b.{0,60}\b(fee|pay|send|seed phrase|claim|tax|deposit)\b/),
  rule('FAKE_SUPPORT', 'fake_support', 'medium', W.fakeSupport, 'Unsolicited support language requests sensitive action', /\b(support agent|support team|technical support|help desk)\b.{0,65}\b(seed phrase|private key|password|remote access|send|transfer|install)\b/),
  rule('JOB_PAYMENT', 'job_scam', 'high', W.jobPayment, 'Requires a payment or purchase to obtain work', /\b(job|employment|position|work|recruiter|onboarding)\b.{0,70}\b(pay|fee|deposit|purchase|buy equipment|crypto|training charge)\b/, /\b(pay|fee|deposit)\b.{0,45}\b(interview|training|job|employment|onboarding)\b/),
  rule('INVESTMENT_PRESSURE', 'investment', 'medium', W.investmentPressure, 'Pressures the recipient to invest quickly', /\b(invest|investment|trading|token sale)\b.{0,50}\b(now|today|limited slots?|cannot lose|risk[- ]free|before launch)\b/),
];

const counterRules: Rule[] = [
  rule('NO_SECRET_REQUEST', 'safety_guidance', 'medium', W.noSecretRequest, 'Explicitly warns never to share secrets', /\b(never|do not|don't|will never|would never) (?:ask (?:you )?(?:for|to share) |share )?.{0,18}\b(seed phrase|private key|password|credentials)\b/),
  rule('NO_UPFRONT_PAYMENT', 'safety_guidance', 'medium', W.noUpfrontPayment, 'Explicitly states that no upfront payment is required', /\b(no|never) (upfront )?(fee|payment|deposit) (?:is )?required\b/, /\bwill not ask (?:you )?to pay\b/),
  rule('OFFICIAL_CHANNEL_GUIDANCE', 'verification', 'low', W.officialChannelGuidance, 'Encourages independent verification through an official channel', /\b(official (?:website|app|channel|support page)|verify independently|contact support through)\b/),
  rule('EDUCATIONAL_CONTEXT', 'context', 'low', W.educationalContext, 'Content is framed as education, reporting, policy, satire, or a fraud warning', /\b(example of (?:a )?(?:scam|phishing)|fraud warning|security reminder|educational|policy states|training example|awareness|news report|satire|parody|how scams work)\b/),
  rule('QUOTED_EXAMPLE', 'context', 'low', W.quotedExample, 'Frames suspicious language as a quotation or reported example', /\b(scammer|fraudster|attacker|message|email) (?:may|might|said|says|read|claimed|told)\b.{0,100}["'“]/, /\bquoted? (?:scam|message|email|example)\b/),
  rule('LEGITIMATE_URGENCY', 'context', 'low', W.legitimateUrgency, 'Urgency concerns an ordinary time-sensitive event', /\b(flight|train|bus|meeting|appointment|auction)\b.{0,35}\b(leaves|starts|ends|in \d+ minutes?)\b/),
  rule('STANDARD_PROCESS', 'legitimate_process', 'low', W.standardProcess, 'Describes a routine process without coercion', /\b(no action is required|at your convenience|standard processing time|optional|scheduled maintenance|standard invoice terms)\b/),
];

function extract(rules: Rule[], input: NormalizedInput): WeightedSignal[] {
  return rules.flatMap((candidate) => {
    const match = candidate.patterns.map((pattern) => input.text.match(pattern)).find(Boolean);
    return match ? [{ code: candidate.code, category: candidate.category, severity: candidate.severity, description: candidate.description, evidence: match[0].slice(0, 160), weight: candidate.weight }] : [];
  });
}

export const extractSignals = (input: NormalizedInput): WeightedSignal[] => extract(riskRules, input).filter((signal) => {
  if (signal.code === 'CREDENTIAL_REQUEST' && /\b(never|do not|don't|will never)\b.{0,35}\b(seed phrase|private key|password|credentials)\b/.test(input.text)) return false;
  if (signal.code === 'JOB_PAYMENT' && /\b(no|never) (upfront )?(fee|payment|deposit) (?:is )?required\b/.test(input.text)) return false;
  return true;
});
export const extractCounterSignals = (input: NormalizedInput): WeightedSignal[] => extract(counterRules, input);
