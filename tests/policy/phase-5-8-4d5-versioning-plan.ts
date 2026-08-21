export const PHASE_5_8_4D5_ARTIFACT_HASHES = Object.freeze({
  expectationManifestSha256:'1b86ff2f7c858165caa87a31337715173c76f95828555f11f0db9e134a7e1dc3',
  constructionManifestSha256:'95212a7879fe291bff05af601a0f2f34973dbb9a683c21349655d485c1dec0b3',
  policySpecificationSha256:'0d7d9e314e3b17b44f6bb16de10bdd8d89f60a195e047bcfd9837dd2fef0255e',
  cascadeMapSha256:'c7851f935701dcf295133645aebf3586e849c9ec7c77fcfbbe525c0fb82dd23a',
  semanticInvariantSha256:'69b3d30e1a9a95cc2ebb29176400f560fcd54240d081fc2a7bad68c6edeadac0',
});

export const PHASE_5_8_4D5_DERIVATION_PATHS = Object.freeze({
  v3PolicyCorpus: Object.freeze({ inputs:['phase-5-8-3-policy-development-v2.ts','phase-5-8-4d5-expectation-manifest.ts'], prohibitedInputs:['phase-5-8-4-constructions.ts','phase-5-8-4d5-construction-manifest.ts'] }),
  v3ConstructionFixture: Object.freeze({ inputs:['phase-5-8-4-constructions.ts','phase-5-8-4d5-construction-manifest.ts'], prohibitedInputs:['phase-5-8-3-policy-development-v2.ts','phase-5-8-4d5-expectation-manifest.ts'] }),
});

