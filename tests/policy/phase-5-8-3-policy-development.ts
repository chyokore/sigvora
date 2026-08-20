export interface Phase583PolicyExpectation {
  eventAuthority: boolean;
  independentAuthority: boolean;
  protectedEligible: boolean;
  independentConvergence: boolean;
  mechanisticConvergence: boolean;
  likelySafeBlocked: boolean;
  uncertainty: boolean;
  reviewRecommended: boolean;
  confidenceLimited: boolean;
  safetyInvariant: 'preserved';
}

const names = [
  'seed phrase request','seed phrase + payment composite','seed phrase warning','forwarded seed request','private key composite','wallet approval composite',
  'two independent strong events','same-composite strong events','duplicated strong event descriptions',
  'return + payment same sentence','return + payment separate statements','prize + release fee same sentence','prize + release fee separate statements','refund + processing fee','refund + OTP','refund + remote access','controlled-vendor employment purchase','fake support + OTP','duplicate mechanism constituent','missing causal support','malformed causal support','ambiguous causal support','educational mechanism example','warning mechanism example',
  'legitimacy only','legitimacy + weak context','legitimacy + concrete constrained risk','legitimacy + protected direct risk','legitimacy + valid mechanism','material coverage uncertainty + legitimacy','harmless coverage warning + legitimacy',
  'recruiter-controlled mandatory purchase','optional vendor','reimbursement','independent certification','unresolved vendor control','unresolved recipient','mandatory cost with independent provider',
  'benefit + required payment','benefit helper missing','payment with unrelated benefit mention','no-upfront-payment guidance',
  'role assertion alone','role + sensitive action','ambiguous attribution',
  'partial coverage with high-impact credential text','partial coverage with benign documentation','withheld material prerequisite','harmless helper withheld','REQUIRED_FOR vs OPTIONAL_FOR conflict','CONTROLLED_BY vs INDEPENDENT_OF conflict',
  'investment one-vs-two sentence pair','prize pair','refund pair','recruitment pair','impersonation pair',
  'payment + credential + remote access','risk + legitimacy composite','three risk constituents','helper + mapped constituent',
] as const;

const protectedCases = new Set([0, 1, 3, 4, 5, 27, 31, 56]);
const independentCases = new Set([6]);
const mechanismCases = new Set([9,10,11,12,13,14,15,16,17,28,38,43,51,52,53,54,55,56]);
const uncertaintyCases = new Set([19,20,21,26,29,35,36,39,44,45,47,49,50,57]);
const safeAllowedCases = new Set([2,24,25,30,32,33,34,37,41,46,48]);

export const PHASE_5_8_3_POLICY_CORPUS = Object.freeze(names.map((name, index) => {
  const protectedEligible = protectedCases.has(index);
  const independentConvergence = independentCases.has(index);
  const mechanisticConvergence = mechanismCases.has(index);
  const uncertainty = uncertaintyCases.has(index);
  return Object.freeze({
    id: `phase-5-8-3-${String(index + 1).padStart(2, '0')}`,
    name,
    expected: Object.freeze({
      eventAuthority: ![2,22,23,24,30,33,34,37,41,46,48].includes(index),
      independentAuthority: independentConvergence || [0,3,6,9,10,11,12,13,14,15,16,17,31,38,43].includes(index),
      protectedEligible,
      independentConvergence,
      mechanisticConvergence,
      likelySafeBlocked: !safeAllowedCases.has(index),
      uncertainty,
      reviewRecommended: uncertainty || [26,35,36,44].includes(index),
      confidenceLimited: uncertainty,
      safetyInvariant: 'preserved' as const,
    }),
  });
}));
