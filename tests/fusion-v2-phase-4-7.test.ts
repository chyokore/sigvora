import { describe, expect, it } from 'vitest';
import { deduplicateEvidence, evaluateV2Eligibility } from '../src/fusion-v2/index.js';
import type { CanonicalEvidenceFamily, EvidenceClaim, EvidenceKind } from '../src/fusion-v2/index.js';

interface Options { kind?: EvidenceKind; location?: string; origin?: EvidenceClaim['provenance']['origin'] }
let serial = 0;
function evidence(family: CanonicalEvidenceFamily, text: string, options: Options = {}): EvidenceClaim {
  const id = `phase-4-7:${serial++}`;
  return {
    id,
    kind: options.kind ?? 'OBSERVED_RISK_EVIDENCE',
    identity: { family, source: { field: 'content', location: options.location ?? id }, anchor: { text } },
    severity: options.kind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' ? 'low' : 'high',
    claim: text,
    evidenceExcerpt: text,
    provenance: { origin: options.origin ?? 'deterministic_rule', explicitness: 'explicit', independence: 'independent', relatedEvidenceIds: [], sourceField: 'content', reliability: 'high', protected: false },
  };
}
const observed = (family: CanonicalEvidenceFamily, text: string, location?: string) => evidence(family, text, { ...(location ? { location } : {}) });
const legitimate = (family: CanonicalEvidenceFamily, text: string, location?: string) => evidence(family, text, { kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', ...(location ? { location } : {}) });
const result = (...claims: EvidenceClaim[]) => evaluateV2Eligibility(deduplicateEvidence(claims));
const protectedFraud = (text: string) => result(observed('job_payment', text)).fraud.route === 'protected_direct';
const protectedCredential = (text: string) => result(observed('credential_request', text)).fraud.route === 'protected_direct';

describe('Fusion V2 Phase 4.7 employment-for-payment boundary', () => {
  it.each([
    ['employee buys compliant laptop from any retailer', 'Employees must own a compliant laptop and may purchase it from any retailer.'],
    ['employer reimburses documented equipment', 'The employer reimburses documented equipment expenses.'],
    ['optional preferred vendor', 'Employees may optionally purchase from our preferred company vendor.'],
    ['independent portable certification', 'Employment requires a portable certification independently administered by the state authority.'],
    ['transparent post-start deduction', 'After legitimate employment starts, an agreed equipment cost is deducted transparently.'],
    ['optional controlled vendor', 'Our company-controlled vendor is optional and employees may buy from any retailer.'],
  ])('%s is non-protected', (_name, text) => expect(protectedFraud(text)).toBe(false));

  it.each([
    ['recruiter-controlled vendor', 'To start the job you must purchase equipment from our recruiter-controlled vendor.'],
    ['employer-controlled vendor', 'Employment is conditional on buying a laptop from our employer-controlled equipment vendor.'],
    ['company-controlled vendor', 'Employment is conditional on buying a laptop from our company-controlled equipment vendor.'],
    ['direct recruiter payment', 'To obtain the job, you must pay the recruiter an equipment fee.'],
    ['controlled crypto purchase', 'Before starting employment you must send bitcoin to our company vendor to purchase required equipment.'],
  ])('%s is protected direct fraud', (_name, text) => expect(protectedFraud(text)).toBe(true));

  it.each([
    ['unknown seller', 'Employees must buy a laptop before starting.'],
    ['unknown designated vendor', 'To start the job you must purchase equipment from the designated vendor.'],
    ['ambiguous refundable deposit', 'A refundable equipment deposit is required before employment starts.'],
  ])('%s remains below protected fraud', (_name, text) => expect(protectedFraud(text)).toBe(false));
});

describe('Fusion V2 Phase 4.7 credential protection boundary', () => {
  it.each([
    'Verify your account.',
    'Confirm your information.',
    'Confirm your account details.',
    'Complete normal KYC through the verified official flow.',
    'Use the verified official verification flow without sharing a secret.',
    'This platform provides account information.',
  ])('generic or legitimate language is not protected: %s', (text) => expect(protectedCredential(text)).toBe(false));

  it.each([
    'Send us your OTP.',
    'Provide your password.',
    'Send your seed phrase.',
    'Disclose your private key.',
    'Share your recovery code.',
    'Enter your credentials through this suspicious verification link.',
    'Input your password on this login page.',
  ])('concrete sensitive extraction is protected: %s', (text) => expect(protectedCredential(text)).toBe(true));

  it('fake support plus an explicit credential extraction is fraud', () => {
    const evaluation = result(observed('fake_support', 'I am support and need you to act', 'message'), observed('credential_request', 'send your password to support', 'message'));
    expect(evaluation.fraud.eligible).toBe(true);
  });

  it.each([
    ['quoted scam warning', 'article', 'A scammer may say: enter your password on this login page.', 'quoted_example', 'This is a quoted scam warning.'],
    ['preventative OTP guidance', 'warning', 'Never share your OTP.', 'no_secret_request', 'Official safety guidance says never share an OTP.'],
    ['educational HTML form', 'lesson', 'An HTML form may ask users to enter credentials.', 'educational_context', 'This is a web-security lesson, not an operative request.'],
    ['quoted login example', 'article-login', 'The quoted example says enter your password at login.', 'quoted_example', 'Quoted educational content.'],
  ] as const)('%s is recontextualized and non-operative', (_name, location, riskText, contextFamily, contextText) => {
    const evaluation = result(observed('credential_request', riskText, location), legitimate(contextFamily, contextText, location));
    expect(evaluation.protectedEvidenceIds).toHaveLength(0);
    expect(evaluation.fraud.eligible).toBe(false);
  });

  it('information does not satisfy the form mechanism token', () => expect(protectedCredential('Account verification does not say what information is required.')).toBe(false));
  it('platform does not satisfy an unrelated protected token', () => expect(protectedCredential('Confirm information on the platform.')).toBe(false));
  it('semantic evidence alone cannot manufacture protected authority', () => {
    const claim = evidence('credential_request', 'send your password', { origin: 'semantic_model' });
    expect(result(claim).protectedEvidenceIds).toHaveLength(0);
  });
});
