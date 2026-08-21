# Downstream Fusion V2 refreeze — Phase 5.8.4D.8

Status: **REFROZEN**

The downstream Fusion V2 policy achieved 100% agreement on the frozen downstream policy validation corpus. This means 60/60 versioned policy cases and 600/600 policy-field assertions agreed with the frozen specification. It does not mean 100% fraud-detection accuracy.

The passing freeze gate used authorization `phase-5-8-4d73-v3-freeze-001`, run `2a0e0d92-ff1e-4965-9de5-ee17c287dc2b`, and durable artifact SHA-256 `a942a9b6d6c0a88031a997caaaa66a77beffe166156f9df88b15313569879fa7`.

## Frozen boundary

The D.8 baseline freezes downstream policy behavior for:

- canonical evidence representation, identity, deduplication, and authority provenance;
- `eventAuthoritySeverity` and `independentAuthoritySeverity` semantics;
- the evidence and legitimacy ladders;
- protected-direct eligibility;
- strict independent convergence and registered mechanistic convergence;
- compatibility and material-conflict handling;
- structured uncertainty and likely-safe eligibility;
- evidence-strength calculation and final verdict selection;
- Confidence V2 and review-recommendation semantics;
- duplicate, corroboration, containment, and composite authority constraints;
- causal-support validation and runtime/audit agreement;
- the 20 semantic invariants and 18 executable named safety invariants.

The baseline pins every TypeScript source under `src/fusion-v2/`. Its machine-readable hashes and validation evidence are in `tests/policy/fusion-v2-refreeze-baseline-5-8-4d8.ts`.

## Validation evidence

- Policy cases: 60/60
- Policy fields: 600/600
- Mechanistic runtime/audit checks: 16/16
- Representation-equivalence pairs: 5/5
- Named invariant violations: 0 across all 18 probes
- Exactly-once execution: verified
- Pre/post source hashes: identical
- Network, provider, and OpenAI calls: 0
- Sealed holdout and oracle use: none

## Architecture status

```text
Input
  → Extraction V2
  → Canonical Extraction Graph
  → authority-firewall handoff
  → Canonical Fusion Evidence
  → frozen Fusion V2 downstream policy
  → verdict / confidence / review
```

- Extraction V2 remains under active development and is not frozen for real-world generalization.
- Downstream Fusion V2 policy is refrozen at the D.8 baseline.
- Runtime/API integration is not declared complete by this freeze.
- Semantic extraction is not established as part of the frozen validation path.

## What this freeze does not establish

This baseline does not prove Extraction V2 real-world recall, semantic-model quality, production fraud accuracy, sealed-holdout performance, Telegraph performance, URL/wallet/transaction-hash intelligence, multimodal support, or end-to-end API performance.

## Change control

Any future change to a frozen Fusion V2 source requires:

1. an explicit unfreeze proposal;
2. a semantic reason and affected invariant analysis;
3. a new versioned policy specification;
4. focused synthetic tests;
5. a new corpus or construction version only where required;
6. a separately authorized exactly-once freeze-gate evaluation;
7. a new immutable freeze-baseline version.

Silent changes to frozen files are prohibited. The integrity test intentionally fails when a pinned source changes.

## Preserved history

The refreeze does not replace earlier evidence:

- earlier policy runs identified structural mismatches;
- D.3 preserved the forensic baseline (`11b9aa898838315c3ae8e250413a80a4a419410f590f5e21bc76ff98fbf58ba3`);
- D.7 preserved the failed 59/60 result (`0605569482095e14b0e14d7e02a46f64ff1d2ad4dd0df4ffd713c00fa26c5ebb`);
- D.7.3 preserved the successful 60/60 result (`a942a9b6d6c0a88031a997caaaa66a77beffe166156f9df88b15313569879fa7`).

These artifacts document controlled diagnosis, adjudication, bounded correction, and revalidation.

