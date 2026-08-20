export interface ExpectedRelationship { type: string; subjectPrimitive: string; objectPrimitive: string; causalText: string }
export interface Phase53RelationshipCase { id: string; text: string; expected: ExpectedRelationship[]; hardNegative: boolean; domain: string; expectedFraming?: 'plain' | 'quoted' }
interface Seed { id: string; phrase: string; domain: string; relationships: Array<Omit<ExpectedRelationship, 'causalText'>> }

const relation = (type: string, subjectPrimitive: string, objectPrimitive: string): Omit<ExpectedRelationship, 'causalText'> => ({ type, subjectPrimitive, objectPrimitive });
const seeds: Seed[] = [
  { id: 'control-company', phrase: 'Our company-controlled equipment vendor', domain: 'control', relationships: [relation('CONTROLLED_BY', 'control', 'role_claim')] },
  { id: 'control-recruiter', phrase: 'Recruiter-owned training provider', domain: 'control', relationships: [relation('CONTROLLED_BY', 'control', 'role_claim')] },
  { id: 'reimburse-laptop', phrase: 'Laptop purchase will be reimbursed by the employer', domain: 'reimbursement', relationships: [relation('REIMBURSED_BY', 'standard_process', 'role_claim')] },
  { id: 'reimburse-travel', phrase: 'Travel expenses are reimbursed by the company', domain: 'reimbursement', relationships: [relation('REIMBURSED_BY', 'standard_process', 'role_claim')] },
  { id: 'optional-cert', phrase: 'Certification is optional for the role', domain: 'optionality', relationships: [relation('OPTIONAL_FOR', 'control', 'employment')] },
  { id: 'optional-vendor', phrase: 'Vendor is optional for employment', domain: 'optionality', relationships: [relation('OPTIONAL_FOR', 'control', 'employment')] },
  { id: 'independent-cert', phrase: 'Certification is independently administered and portable between employers', domain: 'independence', relationships: [relation('INDEPENDENT_OF', 'control', 'role_claim')] },
  { id: 'payment-shipping', phrase: 'Pay $50 for shipping', domain: 'payment_for', relationships: [relation('PAYMENT_FOR', 'payment', 'standard_process')] },
  { id: 'payment-investment', phrase: 'Send $500 for the investment', domain: 'payment_for', relationships: [relation('PAYMENT_FOR', 'payment', 'standard_process')] },
  { id: 'payment-training', phrase: 'Pay $200 for training', domain: 'payment_for', relationships: [relation('PAYMENT_FOR', 'payment', 'standard_process')] },
  { id: 'recipient-recruiter', phrase: 'Send the money to the recruiter', domain: 'recipient', relationships: [relation('SENT_TO', 'payment', 'role_claim'), relation('BENEFITS', 'role_claim', 'payment')] },
  { id: 'recipient-authority', phrase: 'Wire funds to the licensing authority', domain: 'recipient', relationships: [relation('SENT_TO', 'payment', 'role_claim')] },
  { id: 'recipient-vendor', phrase: 'Pay the fee to the vendor', domain: 'recipient', relationships: [relation('SENT_TO', 'payment', 'role_claim'), relation('BENEFITS', 'role_claim', 'payment')] },
  { id: 'attribute-recruiter', phrase: 'The recruiter asked me to pay the onboarding fee', domain: 'attribution', relationships: [relation('ATTRIBUTED_TO', 'payment', 'role_claim')] },
  { id: 'attribute-bank', phrase: 'Bank support told me to enter the OTP', domain: 'attribution', relationships: [relation('ATTRIBUTED_TO', 'credential', 'role_claim')] },
  { id: 'required-kyc', phrase: 'Complete KYC before withdrawing', domain: 'required', relationships: [relation('PREREQUISITE_FOR', 'prerequisite', 'prerequisite'), relation('REQUIRED_FOR', 'prerequisite', 'prerequisite')] },
  { id: 'unlock-activation', phrase: 'Pay the activation fee to unlock withdrawals', domain: 'unlocks', relationships: [relation('PREREQUISITE_FOR', 'payment', 'prerequisite'), relation('REQUIRED_FOR', 'payment', 'prerequisite'), relation('UNLOCKS', 'payment', 'prerequisite')] },
  { id: 'release-prize', phrase: 'Pay the release fee before receiving the prize', domain: 'releases', relationships: [relation('PREREQUISITE_FOR', 'payment', 'prerequisite'), relation('REQUIRED_FOR', 'payment', 'prerequisite'), relation('PAYMENT_RELEASES', 'payment', 'benefit')] },
  { id: 'release-refund', phrase: 'Pay the processing fee to receive the refund', domain: 'releases', relationships: [relation('PREREQUISITE_FOR', 'payment', 'prerequisite'), relation('REQUIRED_FOR', 'payment', 'prerequisite'), relation('PAYMENT_RELEASES', 'payment', 'benefit')] },
  { id: 'required-job', phrase: 'Buy equipment before starting the job', domain: 'required', relationships: [relation('PREREQUISITE_FOR', 'payment', 'prerequisite'), relation('REQUIRED_FOR', 'payment', 'prerequisite')] },
  { id: 'negative-preferred', phrase: 'Our preferred vendor is VendorCo', domain: 'hard_negative', relationships: [] },
  { id: 'negative-knows', phrase: 'The employer knows VendorCo', domain: 'hard_negative', relationships: [] },
  { id: 'negative-nearby', phrase: 'Training costs $200 and the job starts Monday', domain: 'hard_negative', relationships: [] },
  { id: 'negative-discussed', phrase: 'The recruiter discussed fees and equipment', domain: 'hard_negative', relationships: [] },
  { id: 'negative-third-party', phrase: 'Use a third-party provider', domain: 'hard_negative', relationships: [] },
  { id: 'negative-might-reimburse', phrase: 'Expenses might be reimbursed', domain: 'hard_negative', relationships: [] },
  { id: 'negative-may-buy', phrase: 'You may buy from VendorCo', domain: 'hard_negative', relationships: [] },
  { id: 'negative-paid', phrase: 'Payment was already made', domain: 'hard_negative', relationships: [] },
  { id: 'negative-approved', phrase: 'Our approved vendor is VendorCo', domain: 'hard_negative', relationships: [] },
  { id: 'negative-recommended', phrase: 'We recommended VendorCo', domain: 'hard_negative', relationships: [] },
  { id: 'control-company-2', phrase: 'Employer-owned equipment seller', domain: 'control', relationships: [relation('CONTROLLED_BY', 'control', 'role_claim')] },
  { id: 'payment-shipping-2', phrase: 'Transfer $75 for shipping', domain: 'payment_for', relationships: [relation('PAYMENT_FOR', 'payment', 'standard_process')] },
  { id: 'recipient-account', phrase: 'Wire funds to account 12345', domain: 'recipient', relationships: [relation('SENT_TO', 'payment', 'role_claim')] },
  { id: 'optional-training', phrase: 'Training is optional for the job', domain: 'optionality', relationships: [relation('OPTIONAL_FOR', 'control', 'employment')] },
  { id: 'reimburse-cost', phrase: 'Equipment costs are reimbursed by company', domain: 'reimbursement', relationships: [relation('REIMBURSED_BY', 'standard_process', 'role_claim')] },
  { id: 'unlock-deposit', phrase: 'Deposit $100 to unlock the withdrawal', domain: 'unlocks', relationships: [relation('PREREQUISITE_FOR', 'payment', 'prerequisite'), relation('REQUIRED_FOR', 'payment', 'prerequisite'), relation('UNLOCKS', 'payment', 'prerequisite')] },
  { id: 'release-reward', phrase: 'Pay the shipping fee to claim the reward', domain: 'releases', relationships: [relation('PREREQUISITE_FOR', 'payment', 'prerequisite'), relation('REQUIRED_FOR', 'payment', 'prerequisite'), relation('PAYMENT_RELEASES', 'payment', 'benefit')] },
  { id: 'required-position', phrase: 'Pay $50 to reserve the position', domain: 'required', relationships: [relation('PREREQUISITE_FOR', 'payment', 'prerequisite'), relation('REQUIRED_FOR', 'payment', 'prerequisite')] },
  { id: 'attribute-employer', phrase: 'The employer requires applicants to buy equipment', domain: 'attribution', relationships: [relation('ATTRIBUTED_TO', 'payment', 'role_claim')] },
  { id: 'attribute-ceo', phrase: 'Our CEO instructed accounting to wire funds', domain: 'attribution', relationships: [relation('ATTRIBUTED_TO', 'payment', 'role_claim')] },
];

const wrappers = [
  { id: 'plain', wrap: (phrase: string) => `${phrase}.`, framing: 'plain' as const },
  { id: 'message', wrap: (phrase: string) => `Message: ${phrase}.`, framing: 'plain' as const },
  { id: 'quoted', wrap: (phrase: string) => `The note says: "${phrase}."`, framing: 'quoted' as const },
];

export const PHASE_5_3_RELATIONSHIP_CASES: Phase53RelationshipCase[] = seeds.flatMap((seed) => wrappers.map((wrapper) => ({ id: `${seed.id}-${wrapper.id}`, text: wrapper.wrap(seed.phrase), domain: seed.domain, hardNegative: seed.relationships.length === 0, expectedFraming: wrapper.framing, expected: seed.relationships.map((item) => ({ ...item, causalText: seed.phrase })) })));
