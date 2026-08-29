# Sigvora

**Deterministic, evidence-aware fraud intelligence for AI agents.**

Sigvora helps agents and dApps assess submitted messages, URLs, and context before a user acts on a credential request, payment instruction, investment promise, or suspicious support interaction.

> Detect what the evidence supports. Preserve uncertainty when it doesn't.

Sigvora is live at `https://sigvora-staging.onrender.com` and registered as active Telegraph miner **#315** for the `FRAUD_DETECTION` intent. Integrators can call the canonical `POST /analyze` route or Telegraph's flat `POST /analyze/on-chain` projection; both execute the same deterministic analytical pipeline.

| Telegraph status | Value |
| --- | --- |
| Registration | Active, `#315` |
| Intent | `FRAUD_DETECTION` |
| Floor | `0.01 USDC` |
| Authentication | `X-Sigvora-Key` |
| Canonical route | `POST /analyze` |
| On-chain-compatible route | `POST /analyze/on-chain` |

## The problem

Fraud language is highly contextual. A system that treats every mention of a password, payment, or guaranteed return as authoritative risk will misclassify warnings, training material, news reports, and legitimate workflows. A system that ignores framing or requires one exact phrase will miss real requests expressed in unfamiliar ways.

For an autonomous agent, the dangerous failure is not only a wrong label. It is acting with certainty that the submitted evidence does not justify.

## The solution

Sigvora converts submitted text into span-backed concepts, events, framing, and relationships. It validates the resulting evidence graph, maps only eligible evidence across a constrained handoff, and applies deterministic Fusion policy to produce one of four public labels:

- `fraud`
- `suspicious`
- `likely_safe`
- `insufficient_evidence`

`insufficient_evidence` is intentional product behavior, not a generic server error. It keeps sparse or unresolved input distinct from affirmative evidence of a likely-safe workflow.

## What makes Sigvora different

- **Relationships carry authority.** A payment mention is not automatically an advance-fee scam; the pipeline looks for relationships such as a payment being required before a promised benefit.
- **Framing changes meaning.** Negation, educational/reporting context, quotations, received-message cues, and natural-language assessment requests are modeled explicitly.
- **Uncertainty survives the pipeline.** Ambiguous framing, identity conflicts, unsupported evidence, and incomplete mechanisms can limit confidence, recommend review, or produce `insufficient_evidence`.
- **Evidence is not multiplied by repetition.** Canonicalization and deduplication keep repeated or dependent observations from masquerading as independent support.
- **Execution is deterministic.** The production Telegraph path does not depend on an external LLM or provider.
- **Transport does not change analysis.** Canonical and on-chain-compatible requests converge on the same worker-backed runtime and public projection.
- **URLs remain submitted evidence.** Sigvora parses the supplied URL text but does not open, fetch, resolve, or reputation-check the destination.

## Architecture

```text
Telegraph / Agent / dApp
          |
          +--> POST /analyze ------------------+
          |    canonical request envelope      |
          |                                    |
          +--> POST /analyze/on-chain ---------+
               flat request projection         |
                                               v
                                  Transport/schema validation
                                               |
                                               v
                                  Bounded worker admission
                                               |
                                               v
                                     Isolated worker thread
                                               |
                                               v
                Extraction V2: concepts, events, framing, relationships
                                               |
                                               v
                         Canonical evidence graph + integrity gate
                                               |
                                               v
                              Extraction-to-Fusion handoff
                                               |
                                               v
                 Authority firewall + deterministic Fusion V2 policy
                                               |
                                               v
                   Public label / confidence / reason projection
```

The flat on-chain-compatible route adapts its three input fields into the canonical `{ "input": ... }` envelope. It does not introduce a second scorer or an on-chain-specific fraud policy.

## Quick start

Set the credential supplied for the live service without writing it into source control:

```sh
export SIGVORA_API_KEY="your-api-key"
```

### Canonical request

```sh
curl --request POST \
  --url https://sigvora-staging.onrender.com/analyze \
  --header "Content-Type: application/json" \
  --header "X-Sigvora-Key: $SIGVORA_API_KEY" \
  --data '{
    "input": {
      "content": "Urgent: send your seed phrase to fictional AcmeWallet support.",
      "url": "https://example.invalid/fictional-support",
      "context": "The user received this as an unsolicited support message."
    }
  }'
```

### Telegraph flat request

```sh
curl --request POST \
  --url https://sigvora-staging.onrender.com/analyze/on-chain \
  --header "Content-Type: application/json" \
  --header "X-Sigvora-Key: $SIGVORA_API_KEY" \
  --data '{
    "content": "Urgent: send your seed phrase to fictional AcmeWallet support.",
    "url": "https://example.invalid/fictional-support",
    "context": "The user received this as an unsolicited support message."
  }'
```

`content` and `url` are individually optional, but at least one must contain usable text. `context` is optional and cannot make an otherwise empty request valid.

| Field | Purpose | Limit |
| --- | --- | ---: |
| `content` | Primary message, request, offer, or assessment question | 20,000 characters |
| `url` | Optional valid HTTP(S) URL analyzed as submitted text | 2,048 characters |
| `context` | Optional provenance or circumstances that can affect interpretation | 5,000 characters |

The complete HTTP body is additionally bounded to 32 KiB.

## Representative response

The public projection exposes stable top-level signals for completed analyses. For the credential-request example above, the deterministic adapter produces the following signal values; the response also contains the validated `analysis` envelope.

```json
{
  "kind": "ANALYSIS_WITH_DECISION",
  "label": "fraud",
  "confidence": 0.98,
  "reason": "protected_high_impact_risk",
  "analysis": {
    "result": {
      "status": "SUCCESS",
      "degraded": false,
      "verdict": "fraud",
      "confidence": 0.98,
      "confidenceMeaning": "decision_confidence_under_current_evidence",
      "evidenceStrength": "VERY_STRONG",
      "reasonCodes": [
        "protected_high_impact_risk"
      ],
      "evidenceSummary": [
        "Decision-relevant observed risk evidence was identified."
      ],
      "uncertainty": [],
      "reviewRecommended": false,
      "recommendedActions": [
        "avoid_action",
        "verify_independently"
      ],
      "degradationReasons": [],
      "versions": {
        "telegraphAdapter": "5.8.4D.17",
        "runtimeContract": "5.8.4D.10",
        "extractionBoundary": "extraction-v2-phases-5.0-to-5.4",
        "handoffBoundary": "extraction-to-fusion-5.6.1",
        "fusionPolicyBaseline": "fusion-v2-refreeze-5.8.4D.8"
      }
    }
  }
}
```

The full `analysis.result` is schema-validated and includes bounded evidence summaries, uncertainty, recommended actions, degradation state, and component versions. Decisionless degraded results, analytical failures, and transport failures use explicit variants instead of fabricated decision fields.

`confidence` means decision confidence under the currently submitted evidence. It is not a probability of future harm or a guarantee of correctness.

## Why context matters

These examples are representative of committed behavior checks, not a claim of exhaustive paraphrase coverage.

| Submitted text or situation | Expected analytical posture | Why |
| --- | --- | --- |
| “Send your recovery phrase to restore access.” | Risk-bearing | Operative disclosure request for a recovery secret |
| “Security lesson: never share your recovery phrase.” | Non-risk-bearing | Educational warning and negated action |
| “I received this message. Is it phishing? ‘Enter your password here.’” | Risk-bearing | Assessment framing targets the supplied message |
| “Use the official app and standard sign-in flow.” | Legitimate context | Explicit standard workflow without an external secret request |
| “Guaranteed 20% return; send funds now.” | Risk-bearing | Return certainty combined with an operative payment action |
| “Transfer funds immediately to avoid suspension.” | Risk-bearing | Coercive payment pressure |
| “Is this a scam?” | `insufficient_evidence` | Assessment request without an analyzable payload |

## Telegraph integration

The registered YAML declares one capability: `FRAUD_DETECTION`.

- Registration `#315` is active with slug `sigvora` and a `0.01 USDC` floor.
- Standard forwarding uses the nested canonical envelope at `POST /analyze`.
- Telegraph's on-chain request mapping sends flat `content`, `url`, and `context` fields to `POST /analyze/on-chain`.
- Equivalent inputs reach the same analytical executor and preserve the same public result.
- Telegraph signal mapping reads `label`, `confidence`, and `reason`.
- Direct on-chain output mapping projects `label`, `reason`, and `confidence × 10000` into the declared fields.

This repository does not perform wallet, payment, registration, contract, IPFS, or Telegraph transaction operations.

## Validation and quality evidence

The repository contains deterministic, offline matrices and integrity checks at each analytical boundary. The most judge-relevant committed checks include:

| Evidence set | What it verifies |
| --- | --- |
| 37-case material-recall matrix | 13 audited risk cases remain risk-bearing; 24 matched benign controls remain non-risk-bearing; no analytical or graph-integrity failures are permitted |
| 28-case agent-usability matrix | Credential requests, education/report suppression, received-message handling, legitimate login workflows, payment pressure, natural-language assessment, and deterministic replay |
| 30-case contextual-framing matrix | Operative, descriptive, negated, quoted, educational, reporting, legitimate, and ambiguous contexts |
| 28-case development-generalization matrix | New credential, recovery, investment, payment, received-message, mixed-field, and benign constructions with bounded risk/false-positive gates |
| Frozen 60-case Fusion policy corpus | Policy expectations and named safety invariants across protected, independent, mechanistic, legitimacy, uncertainty, and review paths |

These are bounded internal corpora and regression matrices, not external benchmarks or claims of universal fraud coverage.

Run the repository verification locally with:

```sh
npm run lint
npm run typecheck
npm run build
npm test
```

## Production and security properties

The production Telegraph boundary implements:

- timing-safe validation of the dedicated `X-Sigvora-Key` credential;
- JSON-only analysis requests, strict schemas, per-field limits, and a 32 KiB body limit;
- isolated worker-thread execution with a configurable pool, bounded FIFO queue, and hard wait/execution deadlines;
- validation of worker responses before they cross the transport boundary;
- sanitized analytical, transport, startup, and worker failures;
- `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer` response headers;
- no application CORS and no automatic URL fetching;
- a deterministic production path with no external AI/provider dependency.

These are implementation boundaries, not a security certification. Never submit real passwords, recovery phrases, private keys, API credentials, or unnecessarily sensitive personal data for analysis.

## Important engineering decisions

- **Fail closed at authority boundaries:** malformed provenance, graph-integrity failures, and unsafe claim mappings cannot silently become decision evidence.
- **Separate extraction from judgment:** Extraction V2 records observable structure; the handoff and Fusion policy decide what may carry authority.
- **Keep transport variants explicit:** analytical failure, transport failure, degradation, and insufficient evidence are distinct states.
- **Keep on-chain compatibility at the edge:** the flat adapter changes request shape only, preserving canonical analytical behavior.
- **Bound public output:** internal graph identifiers, raw input, stack traces, and filesystem paths are excluded from Telegraph's flat signal projection.

## Known limitations

- Some structurally varied payment-prerequisite constructions remain difficult to resolve.
- Uncommon recovery-secret morphology may not canonicalize into an authoritative event.
- Unusual payment or destination constructions may remain ambiguous.
- The boundary between `fraud` and `suspicious` depends on evidence strength and whether a complete protected or convergent mechanism is established.
- Submitted URLs are not fetched, and Sigvora does not inspect wallets, transactions, smart contracts, or blockchain state.
- Render Free may introduce cold starts; the live endpoint is not presented with an availability guarantee.
- Fraud analysis is decision support, not financial, legal, or law-enforcement advice.

A future direction is relationship-owned prerequisite reasoning with richer payment-obligation and value-outcome modeling. This is not promised as part of the current hackathon build.

## Local development

Requirements: Node.js 22 or later and npm.

```sh
npm install
npm run build
```

Running the production Telegraph server also requires validated environment settings, including `SIGVORA_TELEGRAPH_API_KEY` and bounded worker configuration. Do not commit `.env` files.

## Project structure

- `src/telegraph/`: request contracts, adapters, production transport, worker isolation, and public signal projection.
- `src/runtime-v2/`: deterministic orchestration, authority firewall, and bounded public response formatting.
- `src/extraction-v2/`: loss-aware normalization, concepts, events, framing, relationships, canonical graph, and Fusion handoff.
- `src/fusion-v2/`: evidence identity, deduplication, eligibility, mechanisms, uncertainty, confidence, and final decision policy.
- `telegraph/`: registered miner metadata and request/on-chain field mappings.
- `tests/`: unit, contract, integration, security, corpus-integrity, and policy regression checks.
- `docs/`: frozen audit and policy-baseline records.

## Hackathon status

Sigvora's hackathon scope is complete and live: active Telegraph registration `#315`, canonical and on-chain-compatible authenticated routes, deterministic worker-backed analysis, and committed offline verification artifacts. The project deliberately favors supportable evidence, explicit uncertainty, and narrow integration contracts over unsupported feature or accuracy claims.
