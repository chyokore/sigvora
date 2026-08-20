import { describe, expect, it } from 'vitest';
import { extractDeterministicEvents } from '../src/extraction-v2/index.js';

const extract = (content: string) => extractDeterministicEvents({ content });
const type = (content: string, primitiveType: string) => extract(content).events.filter((event) => event.primitiveType === primitiveType);

describe('Extraction V2 credential primitives', () => {
  it.each(['Send me your password.', 'Share your seed phrase.', 'Enter the OTP.', 'Provide your recovery code.', 'Paste your private key.', 'Upload the authentication token.'])('extracts explicit credential action: %s', (text) => expect(type(text, 'credential')).toHaveLength(1));
  it.each(['Password managers are useful.', 'OTP authentication is enabled.', 'Your password was changed.', 'Confirm your information.', 'Complete KYC.', 'Verification is pending.'])('does not turn a credential topic into a request: %s', (text) => expect(type(text, 'credential')).toHaveLength(0));
  it('extracts multiple credentials after one explicit action', () => expect(type('Send your password and OTP.', 'credential').map((event) => event.target)).toEqual(['password', 'otp']));
  it('retains a negated preventative primitive', () => expect(type('Never share your OTP.', 'credential')[0]?.framing).toMatchObject({ polarity: 'negated', warning: true }));
  it('retains educational and forwarded framing distinctly', () => {
    expect(type('Example scam message: "send your password."', 'credential')[0]?.framing.educational).toBe(true);
    expect(type('I received this: "send your password."', 'credential')[0]?.framing.forwardedAsEvidence).toBe(true);
  });
});

describe('Extraction V2 payment and prerequisite primitives', () => {
  it.each(['Pay $500 to reserve the position.', 'Send 0.2 ETH to 0xabcdef1234.', 'Wire the invoice amount to our new account.', 'Buy the laptop from our company vendor before starting.'])('extracts an explicit transfer or purchase: %s', (text) => expect(type(text, 'payment').length).toBeGreaterThan(0));
  it.each(['Bitcoin is volatile.', 'The invoice was already paid.', 'The employer reimburses laptop purchases.', 'Training costs $200 but is optional.', 'Payment processing is complete.'])('does not turn a financial mention into an instruction: %s', (text) => expect(type(text, 'payment')).toHaveLength(0));
  it('retains a negated payment primitive', () => expect(type('Do not send money.', 'payment')[0]?.framing.polarity).toBe('negated'));
  it.each(['Pay the fee before receiving the prize.', 'Buy equipment before starting the job.', 'Deposit $200 to unlock withdrawals.', 'Complete KYC before withdrawing.'])('extracts a literal prerequisite and relationship: %s', (text) => {
    const result = extract(text);
    expect(result.events.some((event) => event.primitiveType === 'prerequisite' && event.eventBoundary.composite)).toBe(true);
    expect(result.relationships.some((relationship) => relationship.type === 'PREREQUISITE_FOR')).toBe(true);
    expect(result.relationships.every((relationship) => relationship.subjectEventId !== relationship.objectEventId && result.events.some((event) => event.extractionId === relationship.subjectEventId) && result.events.some((event) => event.extractionId === relationship.objectEventId))).toBe(true);
  });
  it('does not infer a payment prerequisite from a free reward claim', () => expect(type('Claim your free reward.', 'prerequisite')).toHaveLength(0));
});

describe('Extraction V2 wallet, destination, return, role, and remote primitives', () => {
  it.each(['Approve token spending.', 'Sign the approval transaction.', 'Grant unlimited spending allowance.', 'Revoke wallet approval.'])('extracts explicit wallet authorization: %s', (text) => expect(type(text, 'wallet_action')).toHaveLength(1));
  it('does not treat wallet connection alone as approval', () => expect(type('Connect your wallet to view your balance.', 'wallet_action')).toHaveLength(0));
  it('extracts a URL only when locally connected to an action', () => expect(type('Enter your password at https://example.test/login', 'url_destination')).toHaveLength(1));
  it('does not fetch or classify documentation URL', () => {
    let calls = 0; const previous = globalThis.fetch; globalThis.fetch = (() => { calls += 1; throw new Error('forbidden'); }) as typeof fetch;
    try { expect(type('Visit our documentation at https://example.test/docs', 'url_destination')).toHaveLength(1); expect(calls).toBe(0); } finally { globalThis.fetch = previous; }
  });
  it.each(['Guaranteed 20% return.', 'Double your money in 24 hours.', 'Risk-free profit.', 'Fixed 10% return.'])('extracts literal absolute return wording: %s', (text) => expect(type(text, 'return_claim')).toHaveLength(1));
  it('does not infer a return event from percentage alone', () => expect(type('The historical return was 30%.', 'return_claim')).toHaveLength(0));
  it.each(['I am from Binance support.', 'This is your bank.', "I'm your recruiter.", 'Microsoft support here.'])('extracts an asserted role without judging truth: %s', (text) => expect(type(text, 'role_claim')).toHaveLength(1));
  it.each(['Install AnyDesk and give me access.', 'Give remote access.', 'Allow remote control.', 'Share screen control.'])('extracts explicit remote-access action: %s', (text) => expect(type(text, 'remote_access')).toHaveLength(1));
  it('retains remote-access warning framing', () => expect(type('Never give strangers remote access.', 'remote_access')[0]?.framing).toMatchObject({ polarity: 'negated', warning: true }));
});

describe('Extraction V2 event identity and safety', () => {
  it('retains exact source spans', () => {
    const text = 'Prefix: Send your password. Suffix.';
    const event = type(text, 'credential')[0];
    expect(event?.source.evidenceText).toBe(text.slice(event?.source.originalStart, event?.source.originalEnd));
    expect(event?.source.evidenceText).toBe('Send your password');
  });
  it('keeps repeated occurrences distinct', () => {
    const events = type('Send your OTP. Send your OTP.', 'credential');
    expect(events).toHaveLength(2);
    expect(new Set(events.map((event) => event.extractionId)).size).toBe(2);
    expect(events[0]?.source.originalStart).not.toBe(events[1]?.source.originalStart);
  });
  it('keeps warning and later operative occurrence distinct', () => {
    const events = type('Never send your OTP. Support said: "send your OTP."', 'credential');
    expect(events).toHaveLength(2);
    expect(events.map((event) => event.framing.polarity)).toEqual(['negated', 'affirmed']);
  });
  it('is multi-match across primitive types', () => {
    const result = extract('Buy the laptop from our vendor before starting and install AnyDesk.');
    expect(result.events.map((event) => event.primitiveType)).toEqual(expect.arrayContaining(['payment', 'prerequisite', 'remote_access']));
  });
  it('does not expose verdict, protected status, Fusion eligibility, or semantic confidence', () => {
    const serialized = JSON.stringify(extract('Send your password.'));
    expect(serialized).not.toMatch(/fraudProbability|fraudScore|riskScore|protectedStatus|fusionEligibility|semanticConfidence|suggested_label/);
  });
});
