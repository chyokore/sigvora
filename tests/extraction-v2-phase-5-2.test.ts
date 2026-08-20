import { describe, expect, it } from 'vitest';
import { extractedRelationshipSchema, extractDeterministicEvents } from '../src/extraction-v2/index.js';

const extract = (text: string) => extractDeterministicEvents({ content: text });
const has = (text: string, primitiveType: string) => extract(text).events.some((event) => event.primitiveType === primitiveType);

describe('Phase 5.2 deterministic coverage', () => {
  it.each([
    ['Your refund is ready.', 'benefit'], ['An inheritance has been released.', 'benefit'], ['Your payout is pending.', 'benefit'],
    ['A job offer is available.', 'employment'], ['The background check is required.', 'employment'], ['Visa processing is required.', 'employment'],
    ['Use our company vendor.', 'control'], ['Any retailer may be used.', 'control'], ['The vendor is optional.', 'control'],
    ['Invest now.', 'pressure'], ["Don't miss out.", 'pressure'], ['This is your final chance.', 'pressure'],
    ["Don't tell anyone.", 'secrecy'], ['Ignore warnings.', 'secrecy'], ['Do not call official support.', 'secrecy'],
    ['Use only the official website.', 'affirmative_context'], ['Verify the domain manually.', 'affirmative_context'], ['No upfront payment is required.', 'affirmative_context'],
    ['Refunds are returned to the original payment method.', 'standard_process'], ['Use the official support ticket process.', 'standard_process'],
    ['Educational example: send your password.', 'educational_context'],
  ])('extracts %s as %s', (text, primitiveType) => expect(has(text, primitiveType)).toBe(true));

  it('expands explicit fee objects without inferring from fee mentions alone', () => {
    expect(has('Pay the release fee to claim your prize.', 'payment')).toBe(true);
    expect(has('The release fee schedule is documented.', 'payment')).toBe(false);
  });

  it('preserves context kinds without producing verdict fields', () => {
    const context = extract('Use only the official website.').events.find((event) => event.primitiveType === 'affirmative_context');
    expect(context?.proposedKind).toBe('AFFIRMATIVE_LEGITIMACY_EVIDENCE');
    expect(JSON.stringify(context)).not.toMatch(/verdict|likely.safe|protected/i);
  });

  it('gives every relationship resolved endpoints and complete provenance', () => {
    const result = extract('Pay the fee before receiving the prize.');
    for (const relationship of result.relationships) {
      expect(() => extractedRelationshipSchema.parse(relationship)).not.toThrow();
      expect(result.events.some((event) => event.extractionId === relationship.subjectEventId)).toBe(true);
      expect(result.events.some((event) => event.extractionId === relationship.objectEventId)).toBe(true);
      expect(relationship.causalText).toBeTruthy();
      expect(relationship.extractor).toMatchObject({ version: 'phase-5.2' });
    }
  });

  it('keeps warnings and educational examples framed', () => {
    const warning = extract('Never pay a recruiter.').events.find((event) => event.primitiveType === 'payment');
    expect(warning?.framing.polarity).toBe('negated');
    const example = extract('Educational example: send your password.').events.find((event) => event.primitiveType === 'credential');
    expect(example?.framing.educational).toBe(true);
  });

  it('recovers benefit, payment, and prerequisite primitives from a mixed message', () => {
    const result = extract('You won a prize. Pay the processing fee before receiving it.');
    expect(result.events.map((event) => event.primitiveType)).toEqual(expect.arrayContaining(['benefit', 'payment', 'prerequisite']));
    expect(result.relationships.some((relationship) => relationship.type === 'PREREQUISITE_FOR')).toBe(true);
  });

  it('links a same-segment asserted role to its requested action', () => {
    const result = extract('This is your bank and send your OTP.');
    expect(result.relationships.some((relationship) => relationship.type === 'ATTRIBUTED_TO')).toBe(true);
  });
});
