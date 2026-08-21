export const PHASE_5_8_4D5_SEMANTIC_INVARIANTS = Object.freeze([
  'Event authority is observed-risk authority, not generic evidence authority.',
  'Distinct event identity does not imply independent authority.',
  'Composite membership cannot create independence.',
  'Duplicate or corroborating evidence cannot manufacture independence.',
  'Protected eligibility is category-specific; observed risk alone does not imply protection.',
  'Explicit prize_fee is protected under the current protected policy.',
  'Explicit OTP or private credential requests are protected credential risk.',
  'Mandatory recruiter-controlled employment purchase or payment may be protected.',
  'Impersonation plus irreversible payment may satisfy protected policy.',
  'Likely-safe requires affirmative legitimacy; absence of risk is not legitimacy.',
  'Compatibility conflict is not automatically EvidenceUncertainty.',
  'Material EvidenceUncertainty may trigger review and confidence limitations.',
  'Undetermined independence may limit confidence without erasing event authority.',
  'Mechanism constituents do not automatically establish independent authority.',
  'Registered mechanisms require their required constituent structure.',
  'Relationship-dependent mechanisms require valid causal support unless constituent events explicitly establish the causal relation.',
  'Conflicted causal support cannot be used as valid causal support.',
  'Level-1 ordinary urgency alone is not a material contradiction against compatible standard-process legitimacy.',
  'Sidecars cannot mutate evidence identity, severity, independence, or protected status.',
  'Extraction or model confidence cannot create Fusion authority.',
]);

export const PHASE_5_8_4D5_VERSIONING_PLAN = Object.freeze({
  historicalInputs: {
    v1CorpusSha256:'6ab48821ada5dfe8a2b8631c16a94aae46d238ade77bf3a4f6ff931ac023a328',
    v2CorpusSha256:'9ac79de87b8439f603a072015cdb15a6070e0aec3e9de0378652b89698d80559',
    v2ConstructionSha256:'af5dfe1163e8c72601941bfb69d5c8446335909c358f21124554f54b9bcd255e',
    v2CorrectionManifestSha256:'2b4ec46393f103797c820840b83d062d05b7c27faa6e3dc40169d621380666c3',
  },
  expectationDerivation:'v3 policy corpus = v2 expectations + D.5 expectation-correction manifest only',
  constructionDerivation:'v3 construction fixture = v2 construction facts + D.5 construction-correction manifest only',
  firewall:'Construction derivation must not import or consume corrected expectation values; expectation derivation must not import or consume construction corrections.',
  historicalMutation:'Forbidden: v1, v2, and the v2 construction fixture remain immutable.',
});

