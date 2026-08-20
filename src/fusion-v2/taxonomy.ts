export const CANONICAL_EVIDENCE_FAMILIES = [
  'credential_request',
  'account_verification_link',
  'advance_payment',
  'unrealistic_return',
  'urgency',
  'impersonation',
  'irreversible_payment',
  'secrecy_request',
  'prize_fee',
  'fake_support',
  'job_payment',
  'investment_pressure',
  'no_secret_request',
  'no_upfront_payment',
  'official_channel_guidance',
  'educational_context',
  'quoted_example',
  'legitimate_urgency',
  'standard_process',
  'credential_theft_interpretation',
  'wallet_approval',
  'remote_access',
  'invoice_change',
  'absence_of_risk_indicator',
  'missing_context',
  'other',
] as const;

export type CanonicalEvidenceFamily = typeof CANONICAL_EVIDENCE_FAMILIES[number];

const FAMILY_BY_SIGNAL_CODE: Readonly<Record<string, CanonicalEvidenceFamily>> = {
  CREDENTIAL_REQUEST: 'credential_request',
  PHISHING_LINK: 'account_verification_link',
  ADVANCE_PAYMENT: 'advance_payment',
  UNREALISTIC_RETURN: 'unrealistic_return',
  URGENCY: 'urgency',
  IMPERSONATION: 'impersonation',
  SUSPICIOUS_PAYMENT: 'irreversible_payment',
  SECRECY_REQUEST: 'secrecy_request',
  PRIZE_FEE: 'prize_fee',
  FAKE_SUPPORT: 'fake_support',
  JOB_PAYMENT: 'job_payment',
  INVESTMENT_PRESSURE: 'investment_pressure',
  NO_SECRET_REQUEST: 'no_secret_request',
  NO_UPFRONT_PAYMENT: 'no_upfront_payment',
  OFFICIAL_CHANNEL_GUIDANCE: 'official_channel_guidance',
  EDUCATIONAL_CONTEXT: 'educational_context',
  QUOTED_EXAMPLE: 'quoted_example',
  LEGITIMATE_URGENCY: 'legitimate_urgency',
  STANDARD_PROCESS: 'standard_process',
};

const FAMILY_ALIASES: Readonly<Record<string, CanonicalEvidenceFamily>> = {
  phishing_link: 'account_verification_link',
  credential_harvesting_phishing_link: 'account_verification_link',
  verification_link: 'account_verification_link',
  private_key_request: 'credential_request',
  seed_phrase_request: 'credential_request',
  crypto_payment: 'irreversible_payment',
  gift_card_payment: 'irreversible_payment',
  no_fraud_indicators: 'absence_of_risk_indicator',
  missing_url: 'missing_context',
};

const CONTAINMENT: Readonly<Record<string, readonly CanonicalEvidenceFamily[]>> = {
  credential_theft_interpretation: ['account_verification_link', 'credential_request'],
};

const normalizeKey = (value: string): string => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export function canonicalFamily(value: string): CanonicalEvidenceFamily {
  const signalFamily = FAMILY_BY_SIGNAL_CODE[value.toUpperCase()];
  if (signalFamily) return signalFamily;
  const normalized = normalizeKey(value);
  const alias = FAMILY_ALIASES[normalized];
  if (alias) return alias;
  return (CANONICAL_EVIDENCE_FAMILIES as readonly string[]).includes(normalized) ? normalized as CanonicalEvidenceFamily : 'other';
}

export function familyContains(broader: CanonicalEvidenceFamily, narrower: CanonicalEvidenceFamily): boolean {
  return CONTAINMENT[broader]?.includes(narrower) ?? false;
}

export function mapDeterministicSignalFamily(code: string): CanonicalEvidenceFamily {
  return FAMILY_BY_SIGNAL_CODE[code.toUpperCase()] ?? 'other';
}
