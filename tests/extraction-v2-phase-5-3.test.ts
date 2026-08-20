import { describe, expect, it } from 'vitest';
import { extractedRelationshipSchema, extractDeterministicEvents } from '../src/extraction-v2/index.js';

const extract = (text: string) => extractDeterministicEvents({ content: text });
const types = (text: string) => extract(text).relationships.map((relationship) => relationship.type);

describe('Phase 5.3 deterministic relationship resolver', () => {
  it.each([
    ['Our company-controlled equipment vendor.', 'CONTROLLED_BY'],
    ['Recruiter-owned training provider.', 'CONTROLLED_BY'],
    ['Laptop purchase will be reimbursed by the employer.', 'REIMBURSED_BY'],
    ['Travel expenses are reimbursed by the company.', 'REIMBURSED_BY'],
    ['Certification is optional for the role.', 'OPTIONAL_FOR'],
    ['Vendor is optional for employment.', 'OPTIONAL_FOR'],
    ['Certification is independently administered and portable between employers.', 'INDEPENDENT_OF'],
    ['Pay $50 for shipping.', 'PAYMENT_FOR'],
    ['Send $500 for the investment.', 'PAYMENT_FOR'],
    ['Send the money to the recruiter.', 'SENT_TO'],
    ['Wire funds to the licensing authority.', 'SENT_TO'],
    ['The recruiter asked me to pay the onboarding fee.', 'ATTRIBUTED_TO'],
    ['Bank support told me to enter the OTP.', 'ATTRIBUTED_TO'],
    ['Pay the activation fee to unlock withdrawals.', 'UNLOCKS'],
    ['Complete KYC before withdrawing.', 'REQUIRED_FOR'],
  ])('extracts %s as %s', (text, relationship) => expect(types(text)).toContain(relationship));

  it.each([
    'Our preferred vendor is VendorCo.',
    'The employer knows VendorCo.',
    'Training costs $200. The job starts Monday.',
    'The recruiter discussed fees and equipment.',
    'Use a third-party provider.',
    'Expenses might be reimbursed.',
    'You may buy from VendorCo.',
    'Payment was already made.',
  ])('does not invent a relationship: %s', (text) => expect(extract(text).relationships).toHaveLength(0));

  it('attaches complete relationship provenance and resolved endpoints', () => {
    const result = extract('Pay $50 for shipping.');
    for (const relationship of result.relationships) {
      expect(() => extractedRelationshipSchema.parse(relationship)).not.toThrow();
      expect(result.events.some((event) => event.extractionId === relationship.subjectEventId)).toBe(true);
      expect(result.events.some((event) => event.extractionId === relationship.objectEventId)).toBe(true);
      expect(relationship.source).toMatchObject({ field: 'content' });
      expect(relationship.causalText).toBe('Pay $50 for shipping');
      expect(relationship.extractor?.version).toBe('phase-5.3');
    }
  });

  it('preserves relationship framing for warning, example, and forwarding contexts', () => {
    expect(extract('Never pay $50 for shipping.').relationships[0]?.framing?.polarity).toBe('negated');
    expect(extract('Educational example: pay $50 for shipping.').relationships[0]?.framing?.educational).toBe(true);
    expect(extract('Forwarded message: pay $50 for shipping.').relationships[0]?.framing?.forwardedAsEvidence).toBe(true);
  });

  it('keeps repeated relationship occurrences distinct', () => {
    const result = extract('Pay $50 for shipping. Pay $50 for shipping.');
    const edges = result.relationships.filter((relationship) => relationship.type === 'PAYMENT_FOR');
    expect(edges).toHaveLength(2);
    expect(new Set(edges.map((relationship) => relationship.relationshipId)).size).toBe(2);
  });
});
