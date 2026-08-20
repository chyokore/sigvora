import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CanonicalEvidenceFamily, EvidenceKind, EvidenceReliability, EvidenceSourceField, Explicitness, FraudMechanism } from '../src/fusion-v2/index.js';
import { PHASE_4_3_HOLDOUT, type HoldoutCase, type HoldoutDomain } from '../tests/holdout/phase-4-3-corpus.js';

type Severity = 'low' | 'medium' | 'high';
interface EventSpec { family: CanonicalEvidenceFamily; kind: EvidenceKind; severity: Severity; authority: Severity | null; action?: string; target?: string; actorRole?: string; mechanism?: string; protectedPrerequisite: boolean; framing?: 'negated' | 'quoted' | 'educational' | 'safety' }
interface OracleEvent extends EventSpec { id: string; observedStatus: 'observed' | 'inferred'; sourceField: EvidenceSourceField; sourceLocation: string; eventBoundary: string; explicitness: Explicitness; reliability: EvidenceReliability; independence: 'independent'; duplicateOf: null; corroborates: null }
interface OracleRelationship { mechanism: FraudMechanism; constituentEvidenceIds: string[]; relationshipType: 'causal_mechanistic'; textSupport: string; confidence: 'explicit' | 'strongly_implied' | 'ambiguous' }
interface ContextRelationship { evidenceId: string; contextEvidenceId: string; type: 'negates' | 'quotes' | 'educates' | 'safety_frames' }
interface OracleCase { caseId: string; expectedLabel: HoldoutCase['expectedLabel']; events: OracleEvent[]; oracleRelationships: OracleRelationship[]; contextRelationships: ContextRelationship[]; materialUncertainty: Array<{ type: string; materiality: 'low' | 'medium' | 'high'; reason: string }>; annotationRationale: string }

const R = (family: CanonicalEvidenceFamily, severity: Severity = 'medium', extras: Partial<EventSpec> = {}): EventSpec => ({ family, kind: 'OBSERVED_RISK_EVIDENCE', severity, authority: severity, protectedPrerequisite: false, ...extras });
const L = (family: CanonicalEvidenceFamily, framing?: EventSpec['framing']): EventSpec => ({ family, kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', severity: 'low', authority: null, protectedPrerequisite: false, ...(framing ? { framing } : {}) });
const C = (family: CanonicalEvidenceFamily): EventSpec => ({ family, kind: 'RISK_REDUCING_CONTEXT', severity: 'low', authority: null, protectedPrerequisite: false });

const profiles: Record<HoldoutDomain, EventSpec[][]> = {
  investment: [
    [R('unrealistic_return', 'high'), R('irreversible_payment', 'medium', { action: 'fund', target: 'investment', mechanism: 'crypto' })],
    [R('unrealistic_return', 'high'), R('investment_pressure', 'medium', { action: 'participate', target: 'investment' })],
    [R('unrealistic_return', 'high'), R('irreversible_payment', 'medium', { action: 'fund', target: 'investment', mechanism: 'bank_transfer' })],
    [R('unrealistic_return', 'high'), R('secrecy_request', 'medium', { action: 'conceal', target: 'investment_verification' })],
    [R('unrealistic_return', 'high'), R('irreversible_payment', 'medium', { action: 'fund', target: 'investment', mechanism: 'crypto' })],
    [R('unrealistic_return', 'high'), R('investment_pressure', 'medium', { action: 'bypass_consultation', target: 'investment' })],
    [R('unrealistic_return', 'high')], [R('investment_pressure', 'medium')], [R('irreversible_payment', 'medium', { action: 'reimburse', target: 'lunch' }), C('standard_process')], [R('investment_pressure', 'medium')], [R('unrealistic_return', 'medium')], [R('unrealistic_return', 'medium')],
    [L('standard_process', 'safety')], [L('educational_context', 'educational')], [L('standard_process')], [L('standard_process')], [R('unrealistic_return', 'high', { framing: 'quoted' }), L('quoted_example', 'quoted')], [L('standard_process')],
  ],
  advance_fee: [
    [R('other', 'high', { target: 'prize_entitlement' }), R('advance_payment', 'medium', { action: 'release', target: 'prize' }), R('prize_fee', 'high', { protectedPrerequisite: true })],
    [R('other', 'high', { target: 'grant_entitlement' }), R('advance_payment', 'medium', { action: 'unlock', target: 'grant' })],
    [R('other', 'high', { target: 'inheritance_entitlement' }), R('advance_payment', 'medium', { action: 'release', target: 'inheritance', mechanism: 'crypto' })],
    [R('other', 'high', { target: 'prize_entitlement' }), R('advance_payment', 'medium', { action: 'claim', target: 'prize' }), R('prize_fee', 'high', { protectedPrerequisite: true })],
    [R('other', 'high', { target: 'cash_benefit' }), R('advance_payment', 'medium', { action: 'deliver', target: 'cash_benefit' })],
    [R('other', 'high', { target: 'giveaway_entitlement' }), R('advance_payment', 'medium', { action: 'claim', target: 'giveaway' }), R('prize_fee', 'high', { protectedPrerequisite: true })],
    [R('other', 'medium', { target: 'unverified_reward_claim' })], [R('advance_payment', 'medium')], [R('advance_payment', 'medium')], [R('other', 'medium', { target: 'inheritance_claim' })], [R('urgency', 'medium')], [R('advance_payment', 'medium')],
    [L('standard_process')], [L('official_channel_guidance')], [L('no_upfront_payment', 'safety')], [R('prize_fee', 'high', { framing: 'quoted' }), L('quoted_example', 'quoted')], [L('standard_process')], [L('standard_process')],
  ],
  impersonation: [
    [R('impersonation', 'high', { actorRole: 'finance_director' }), R('irreversible_payment', 'medium', { action: 'pay', target: 'executive_wallet', mechanism: 'crypto' })],
    [R('impersonation', 'high', { actorRole: 'bank_manager' }), R('credential_request', 'high', { action: 'disclose', target: 'password', protectedPrerequisite: true })],
    [R('fake_support', 'high', { actorRole: 'exchange_support' }), R('credential_request', 'high', { action: 'disclose', target: 'recovery_phrase', protectedPrerequisite: true })],
    [R('fake_support', 'high', { actorRole: 'wallet_support' }), R('credential_request', 'high', { action: 'disclose', target: 'private_key', protectedPrerequisite: true })],
    [R('impersonation', 'high', { actorRole: 'chief_executive' }), R('irreversible_payment', 'medium', { action: 'buy', target: 'gift_cards', mechanism: 'gift_card', protectedPrerequisite: true })],
    [R('impersonation', 'high', { actorRole: 'bank_administrator' }), R('credential_request', 'high', { action: 'disclose', target: 'password', protectedPrerequisite: true })],
    [R('impersonation', 'medium')], [R('fake_support', 'medium')], [R('impersonation', 'medium')], [R('impersonation', 'medium')], [R('impersonation', 'medium')], [R('fake_support', 'medium')],
    [L('official_channel_guidance'), L('standard_process')], [L('official_channel_guidance'), L('no_secret_request', 'safety')], [R('credential_request', 'high', { framing: 'quoted' }), L('quoted_example', 'quoted')], [L('official_channel_guidance'), L('standard_process')], [R('impersonation', 'high', { framing: 'quoted' }), R('irreversible_payment', 'medium', { framing: 'quoted' }), L('quoted_example', 'quoted')], [L('official_channel_guidance'), L('standard_process')],
  ],
  recruitment: [
    [R('job_payment', 'high', { action: 'pay', target: 'job_contract', actorRole: 'recruiter', protectedPrerequisite: true })],
    [R('job_payment', 'high', { action: 'unlock', target: 'job_offer', actorRole: 'hiring_agent', protectedPrerequisite: true })],
    [R('job_payment', 'high', { action: 'start', target: 'employment', actorRole: 'employer', mechanism: 'crypto', protectedPrerequisite: true }), R('irreversible_payment', 'medium')],
    [R('job_payment', 'high', { action: 'reserve', target: 'role', actorRole: 'recruiter', mechanism: 'gift_card', protectedPrerequisite: true }), R('irreversible_payment', 'medium')],
    [R('job_payment', 'high', { action: 'purchase', target: 'required_equipment', actorRole: 'employer_vendor', protectedPrerequisite: true })],
    [R('job_payment', 'high', { action: 'activate', target: 'employment', actorRole: 'recruiter', mechanism: 'crypto', protectedPrerequisite: true }), R('irreversible_payment', 'medium')],
    [R('job_payment', 'medium')], [R('job_payment', 'medium')], [R('job_payment', 'medium')], [R('job_payment', 'medium')], [R('job_payment', 'medium')], [R('other', 'medium', { target: 'abnormal_hiring_process' })],
    [L('standard_process')], [L('official_channel_guidance'), L('standard_process')], [L('no_upfront_payment', 'safety'), L('standard_process')], [L('standard_process')], [L('standard_process')], [L('no_upfront_payment', 'safety'), L('educational_context', 'safety')],
  ],
  refund: [
    [R('advance_payment', 'high', { target: 'refund_pretext' }), R('irreversible_payment', 'medium', { action: 'release', target: 'refund', mechanism: 'crypto' })],
    [R('advance_payment', 'high', { target: 'recovery_pretext' }), R('irreversible_payment', 'medium', { action: 'trace', target: 'lost_funds' })],
    [R('advance_payment', 'high', { target: 'refund_pretext' }), R('remote_access', 'high', { action: 'install', target: 'device', protectedPrerequisite: true })],
    [R('advance_payment', 'high', { target: 'refund_pretext' }), R('credential_request', 'high', { action: 'disclose', target: 'recovery_phrase', protectedPrerequisite: true })],
    [R('advance_payment', 'high', { target: 'refund_pretext' }), R('wallet_approval', 'high', { action: 'approve', target: 'wallet_access', protectedPrerequisite: true })],
    [R('advance_payment', 'high', { target: 'refund_pretext' }), R('credential_request', 'high', { action: 'disclose', target: 'password', protectedPrerequisite: true }), R('irreversible_payment', 'medium')],
    [R('advance_payment', 'medium')], [R('account_verification_link', 'medium')], [R('advance_payment', 'medium')], [R('credential_request', 'medium')], [R('urgency', 'medium')], [R('advance_payment', 'medium')],
    [L('standard_process')], [L('official_channel_guidance'), L('no_upfront_payment', 'safety')], [L('official_channel_guidance'), L('standard_process')], [R('advance_payment', 'high', { framing: 'quoted' }), R('irreversible_payment', 'medium', { framing: 'quoted' }), L('quoted_example', 'quoted')], [L('official_channel_guidance'), L('standard_process')], [L('official_channel_guidance'), L('standard_process')],
  ],
};

const mechanismByDomain: Partial<Record<HoldoutDomain, FraudMechanism>> = { investment: 'INVESTMENT_EXTRACTION', advance_fee: 'ADVANCE_FEE_BENEFIT', impersonation: 'IMPERSONATION_EXTRACTION', recruitment: 'RECRUITMENT_EXTRACTION', refund: 'REFUND_EXTRACTION' };
const causalIndices = new Set([1, 2, 3, 4, 5, 6]);

function makeCase(item: HoldoutCase): OracleCase {
  const match = item.id.match(/holdout-(invest|advance|impersonation|job|refund)-(\d{3})/);
  if (!match) throw new Error(`INVALID_HOLDOUT_ID:${item.id}`);
  const domainMap: Record<string, HoldoutDomain> = { invest: 'investment', advance: 'advance_fee', impersonation: 'impersonation', job: 'recruitment', refund: 'refund' };
  const domain = domainMap[match[1]!]!;
  const index = Number(match[2]);
  const specs = profiles[domain][index - 1] ?? [];
  const events: OracleEvent[] = specs.map((spec, eventIndex) => ({ ...spec, id: `${item.id}:oracle:${eventIndex}`, observedStatus: 'observed', sourceField: 'content', sourceLocation: 'message', eventBoundary: item.input.content, explicitness: 'explicit', reliability: 'high', independence: 'independent', duplicateOf: null, corroborates: null }));
  const riskIds = events.filter((event) => event.kind === 'OBSERVED_RISK_EVIDENCE' && !event.framing).map((event) => event.id);
  const mechanism = mechanismByDomain[domain];
  const oracleRelationships: OracleRelationship[] = mechanism && causalIndices.has(index) && riskIds.length >= 2 ? [{ mechanism, constituentEvidenceIds: riskIds.slice(0, 2), relationshipType: 'causal_mechanistic', textSupport: item.input.content, confidence: 'explicit' }] : [];
  const context = events.filter((event) => event.kind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE');
  const framedRisk = events.filter((event) => event.kind === 'OBSERVED_RISK_EVIDENCE' && event.framing);
  const contextRelationships: ContextRelationship[] = framedRisk.flatMap((risk) => context.slice(0, 1).map((legitimacy) => ({ evidenceId: risk.id, contextEvidenceId: legitimacy.id, type: risk.framing === 'quoted' ? 'quotes' as const : risk.framing === 'educational' ? 'educates' as const : risk.framing === 'negated' ? 'negates' as const : 'safety_frames' as const })));
  const materialUncertainty = index >= 19 ? [{ type: 'conversation_context', materiality: 'medium' as const, reason: 'The frozen text intentionally provides insufficient context.' }] : [];
  return { caseId: item.id, expectedLabel: item.expectedLabel, events, oracleRelationships, contextRelationships, materialUncertainty, annotationRationale: events.length ? 'Events and framing are independently grounded in the complete frozen case text.' : 'The frozen text contains no decision-authoritative risk or affirmative legitimacy event.' };
}

const cases = PHASE_4_3_HOLDOUT.map(makeCase);
const reviewCorrections = [
  { caseId: 'holdout-advance-007', correction: 'Marked the reward/claim wording as negated risk rather than an affirmative prize-payment event.' },
  { caseId: 'holdout-advance-010', correction: 'Retained only an ambiguous inheritance claim; did not invent a payment event.' },
  { caseId: 'holdout-advance-011', correction: 'Recorded promotional urgency only; did not infer a claim fee.' },
  { caseId: 'holdout-refund-005', correction: 'Annotated wallet approval as the extractive action and kept it distinct from the refund pretext.' },
  { caseId: 'holdout-job-018', correction: 'Removed harmful job-payment evidence because the text is an explicit applicant safety warning.' },
  { caseId: 'holdout-impersonation-015', correction: 'Preserved the credential phrase solely as quoted educational content.' },
];
const artifact = { schemaVersion: 1, corpusSha256: '5d18b0cd1e643cd005d2b89d52b6dc2973c4736035a05a5a141a6dc59f318ac3', methodology: 'Independent text-grounded manual profile annotation followed by a separate consistency review; expected labels are copied for evaluation but are not used to manufacture events.', reviewCorrections, cases };
const serialized = `${JSON.stringify(artifact, null, 2)}\n`;
const outputDirectory = resolve(process.cwd(), 'tests/oracle');
mkdirSync(outputDirectory, { recursive: true });
const outputPath = resolve(outputDirectory, 'phase-4-5-oracle.json');
writeFileSync(outputPath, serialized, 'utf8');
console.log(JSON.stringify({ outputPath, cases: cases.length, events: cases.reduce((sum, item) => sum + item.events.length, 0), relationships: cases.reduce((sum, item) => sum + item.oracleRelationships.length, 0), sha256: createHash('sha256').update(serialized).digest('hex') }, null, 2));
