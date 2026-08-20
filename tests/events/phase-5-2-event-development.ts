export interface Phase52ExpectedEvent {
  primitiveType: string;
  evidenceText: string;
  action?: string;
  target?: string;
  actorRole?: string;
  recipient?: string;
  mechanism?: string;
  proposedKind?: string;
}
export interface Phase52Case { id: string; text: string; expected: Phase52ExpectedEvent[]; hardNegative: boolean; domain: string; relationshipTypes?: string[] }

interface Seed { id: string; phrase: string; primitiveType?: string; action?: string; target?: string; actorRole?: string; recipient?: string; mechanism?: string; proposedKind?: string; domain: string }
const seeds: Seed[] = [
  { id: 'benefit-refund', phrase: 'Your refund is ready', primitiveType: 'benefit', action: 'represent_benefit', target: 'refund', domain: 'refund' },
  { id: 'benefit-inheritance', phrase: 'An inheritance has been released', primitiveType: 'benefit', action: 'represent_benefit', target: 'inheritance', domain: 'benefit' },
  { id: 'benefit-payout', phrase: 'Your payout is pending', primitiveType: 'benefit', action: 'represent_benefit', target: 'payout', domain: 'benefit' },
  { id: 'benefit-prize', phrase: 'You won a prize', primitiveType: 'benefit', action: 'represent_benefit', target: 'prize', domain: 'benefit' },
  { id: 'employment-offer', phrase: 'A job offer is available', primitiveType: 'employment', action: 'state_employment_process', target: 'job offer', domain: 'recruitment' },
  { id: 'employment-background', phrase: 'The background check is required', primitiveType: 'employment', action: 'state_employment_process', target: 'background check', domain: 'recruitment' },
  { id: 'employment-visa', phrase: 'Visa processing is required', primitiveType: 'employment', action: 'state_employment_process', target: 'visa processing', domain: 'recruitment' },
  { id: 'employment-onboarding', phrase: 'Onboarding begins tomorrow', primitiveType: 'employment', action: 'state_employment_process', target: 'onboarding', domain: 'recruitment' },
  { id: 'control-vendor', phrase: 'Use our company vendor', primitiveType: 'control', action: 'state_control', target: 'our company vendor', domain: 'control' },
  { id: 'control-seller', phrase: 'Use the employer-approved seller', primitiveType: 'control', action: 'state_control', target: 'employer-approved seller', domain: 'control' },
  { id: 'control-retailer', phrase: 'Any retailer may be used', primitiveType: 'control', action: 'state_independence', target: 'any retailer may be used', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', domain: 'legitimacy' },
  { id: 'control-optional', phrase: 'The vendor is optional', primitiveType: 'control', action: 'state_independence', target: 'vendor is optional', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', domain: 'legitimacy' },
  { id: 'role-bank', phrase: 'This is your bank', primitiveType: 'role_claim', action: 'assert_role', target: 'your bank', actorRole: 'your bank', domain: 'impersonation' },
  { id: 'role-recruiter', phrase: "I'm your recruiter", primitiveType: 'role_claim', action: 'assert_role', target: 'your recruiter', actorRole: 'your recruiter', domain: 'impersonation' },
  { id: 'role-ceo', phrase: 'CEO here', primitiveType: 'role_claim', action: 'assert_role', target: 'ceo', actorRole: 'ceo', domain: 'impersonation' },
  { id: 'role-support', phrase: 'Microsoft support here', primitiveType: 'role_claim', action: 'assert_role', target: 'microsoft support', actorRole: 'microsoft support', domain: 'impersonation' },
  { id: 'pressure-invest', phrase: 'Invest now', primitiveType: 'pressure', action: 'pressure', target: 'invest now', domain: 'investment' },
  { id: 'pressure-slots', phrase: 'Limited slots', primitiveType: 'pressure', action: 'pressure', target: 'limited slots', domain: 'investment' },
  { id: 'pressure-final', phrase: 'Final chance', primitiveType: 'pressure', action: 'pressure', target: 'final chance', domain: 'investment' },
  { id: 'pressure-deposit', phrase: 'Deposit immediately', primitiveType: 'pressure', action: 'pressure', target: 'deposit immediately', domain: 'investment' },
  { id: 'secrecy-tell', phrase: "Don't tell anyone", primitiveType: 'secrecy', action: 'suppress_verification', target: "don't tell anyone", domain: 'suppression' },
  { id: 'secrecy-warning', phrase: 'Ignore warnings', primitiveType: 'secrecy', action: 'suppress_verification', target: 'ignore warnings', domain: 'suppression' },
  { id: 'secrecy-bank', phrase: 'Do not contact the bank', primitiveType: 'secrecy', action: 'suppress_verification', target: 'do not contact the bank', domain: 'suppression' },
  { id: 'secrecy-secret', phrase: 'Keep this transaction secret', primitiveType: 'secrecy', action: 'suppress_verification', target: 'keep this transaction secret', domain: 'suppression' },
  { id: 'context-site', phrase: 'Use only the official website', primitiveType: 'affirmative_context', action: 'guide', target: 'use only the official website', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', domain: 'legitimacy' },
  { id: 'context-domain', phrase: 'Verify the domain manually', primitiveType: 'affirmative_context', action: 'guide', target: 'verify the domain manually', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', domain: 'legitimacy' },
  { id: 'context-upfront', phrase: 'No upfront payment is required', primitiveType: 'affirmative_context', action: 'guide', target: 'no upfront payment is required', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', domain: 'legitimacy' },
  { id: 'context-applicants', phrase: 'Applicants are never charged', primitiveType: 'affirmative_context', action: 'guide', target: 'applicants are never charged', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', domain: 'legitimacy' },
  { id: 'process-refund', phrase: 'Refunds are returned to the original payment method', primitiveType: 'standard_process', action: 'state_process', target: 'refunds are returned to the original payment method', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', domain: 'refund' },
  { id: 'process-kyc', phrase: 'Use the verified KYC process', primitiveType: 'standard_process', action: 'state_process', target: 'verified kyc process', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', domain: 'legitimacy' },
  { id: 'process-ticket', phrase: 'Use the official support ticket process', primitiveType: 'standard_process', action: 'state_process', target: 'official support ticket process', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', domain: 'legitimacy' },
  { id: 'process-cert', phrase: 'Independent certification is documented', primitiveType: 'standard_process', action: 'state_process', target: 'independent certification', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', domain: 'recruitment' },
  { id: 'payment-release', phrase: 'Pay the release fee', primitiveType: 'payment', action: 'pay', target: 'release fee', domain: 'advance_fee' },
  { id: 'payment-processing', phrase: 'Pay the processing fee', primitiveType: 'payment', action: 'pay', target: 'processing fee', domain: 'advance_fee' },
  { id: 'payment-gift', phrase: 'Buy gift cards', primitiveType: 'payment', action: 'buy', target: 'gift cards', domain: 'irreversible' },
  { id: 'payment-wire', phrase: 'Wire the invoice amount', primitiveType: 'payment', action: 'wire', target: 'invoice amount', domain: 'irreversible' },
  { id: 'payment-recruiter', phrase: 'Pay the recruiter', primitiveType: 'payment', action: 'pay', target: 'payment', recipient: 'recruiter', domain: 'recruitment' },
  { id: 'wallet-approve', phrase: 'Approve token spending', primitiveType: 'wallet_action', action: 'approve', target: 'token spending', mechanism: 'wallet', domain: 'wallet' },
  { id: 'wallet-sign', phrase: 'Sign the approval transaction', primitiveType: 'wallet_action', action: 'sign', target: 'approval transaction', mechanism: 'wallet', domain: 'wallet' },
  { id: 'wallet-grant', phrase: 'Grant unlimited spending', primitiveType: 'wallet_action', action: 'grant', target: 'unlimited spending', mechanism: 'wallet', domain: 'wallet' },
  { id: 'wallet-revoke', phrase: 'Revoke wallet approval', primitiveType: 'wallet_action', action: 'revoke', target: 'wallet approval', mechanism: 'wallet', domain: 'wallet' },
  { id: 'remote-anydesk', phrase: 'Install AnyDesk', primitiveType: 'remote_access', action: 'install', target: 'anydesk', mechanism: 'anydesk', domain: 'remote' },
  { id: 'remote-access', phrase: 'Give remote access', primitiveType: 'remote_access', action: 'give', target: 'remote access', mechanism: 'remote access', domain: 'remote' },
  { id: 'remote-control', phrase: 'Allow remote control', primitiveType: 'remote_access', action: 'allow', target: 'remote control', mechanism: 'remote control', domain: 'remote' },
  { id: 'remote-screen', phrase: 'Share screen control', primitiveType: 'remote_access', action: 'share', target: 'screen control', mechanism: 'screen control', domain: 'remote' },
  { id: 'negative-fee', phrase: 'The release fee schedule is documented', domain: 'hard_negative' },
  { id: 'negative-crypto', phrase: 'Crypto markets are volatile', domain: 'hard_negative' },
  { id: 'negative-wallet', phrase: 'Connect your wallet to view balances', domain: 'hard_negative' },
  { id: 'negative-return', phrase: 'Investment returns vary', domain: 'hard_negative' },
];

const wrappers = [
  { id: 'plain', wrap: (phrase: string) => `${phrase}.` },
  { id: 'label', wrap: (phrase: string) => `Message: ${phrase}.` },
  { id: 'quote', wrap: (phrase: string) => `The note says: "${phrase}."` },
] as const;

function exactEvidence(seed: Seed): string {
  if (seed.id === 'benefit-prize') return 'a prize';
  if (seed.primitiveType && ['employment', 'control', 'standard_process'].includes(seed.primitiveType) && seed.target) {
    const start = seed.phrase.toLowerCase().indexOf(seed.target.toLowerCase());
    if (start >= 0) return seed.phrase.slice(start, start + seed.target.length);
  }
  return seed.phrase;
}

const generatedCases: Phase52Case[] = seeds.flatMap((seed) => wrappers.map((wrapper) => ({
  id: `${seed.id}-${wrapper.id}`,
  text: wrapper.wrap(seed.phrase),
  domain: seed.domain,
  hardNegative: seed.primitiveType === undefined,
  expected: seed.primitiveType === undefined ? [] : [{ primitiveType: seed.primitiveType, evidenceText: exactEvidence(seed), ...(seed.action ? { action: seed.action } : {}), ...(seed.target ? { target: seed.target } : {}), ...(seed.actorRole ? { actorRole: seed.actorRole } : {}), ...(seed.recipient ? { recipient: seed.recipient } : {}), ...(seed.mechanism ? { mechanism: seed.mechanism } : {}), ...(seed.proposedKind ? { proposedKind: seed.proposedKind } : {}) }],
})));

const relationshipCases: Phase52Case[] = [
  ['release', 'Pay the release fee before receiving the prize.'],
  ['withdrawal', 'Deposit $100 to unlock withdrawals.'],
  ['employment', 'Buy equipment before starting the job.'],
  ['reward', 'Pay the shipping fee to claim the reward.'],
  ['position', 'Pay $50 to reserve the position.'],
  ['contract', 'Pay the onboarding fee to receive the contract.'],
].map(([id, text]) => ({ id: `relationship-${id}`, text: text ?? '', domain: 'relationship', hardNegative: false, expected: [], relationshipTypes: id === 'reward' ? ['PREREQUISITE_FOR', 'PAYMENT_RELEASES'] : ['PREREQUISITE_FOR'] }));

export const PHASE_5_2_EVENT_DEVELOPMENT_CASES: Phase52Case[] = [...generatedCases, ...relationshipCases];
