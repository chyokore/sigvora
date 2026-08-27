# Sigvora

Evidence-aware fraud intelligence for autonomous agents and dApps.

Sigvora analyzes submitted content and context for fraud risk while preserving uncertainty when evidence is insufficient. Its canonical HTTP route and Telegraph-compatible flat request route are backed by the same deterministic analytical pipeline, producing a stable label, confidence, reason, and bounded evidence summary without relying on external AI inference.

## Why Sigvora

Fraud systems can become overconfident when they treat repeated wording, missing information, and independent evidence as equivalent. Sigvora keeps those concepts separate. Its public outcomes are:

- `fraud`
- `suspicious`
- `likely_safe`
- `insufficient_evidence`

`insufficient_evidence` is intentionally distinct from `likely_safe`: Sigvora does not manufacture certainty when the submitted evidence cannot support it.

## What is different

- Evidence-aware fraud classification with explicit insufficient-evidence handling.
- Deterministic outputs with confidence and concise reason codes.
- Preserved uncertainty and review recommendations.
- Strict public schemas and sanitized transport failures.
- Worker-isolated execution with bounded concurrency, queueing, and timeouts.
- Canonical HTTP and Telegraph flat on-chain-compatible request boundaries.
- No external AI/provider dependency in the production Telegraph path.

## Architecture

```mermaid
flowchart TD
    C["Telegraph / Agent / dApp"]
    C --> H["POST /analyze"]
    C --> O["POST /analyze/on-chain"]
    H --> E["Canonical transport envelope"]
    O --> E
    E --> A["Bounded worker admission"]
    A --> W["Isolated worker thread"]
    W --> P["Fraud analysis and public projection"]
    P --> R["Structured fraud intelligence"]
```

Both routes enter the same worker-backed analytical stack. The `/analyze/on-chain` route is only a flat transport adapter; it does not introduce a second scorer or an on-chain-specific fraud policy.

## API

All production analysis requests require the `X-Sigvora-Key` header. Never put the credential in source control or request examples.

### Canonical HTTP request

`POST /analyze`

```json
{
  "input": {
    "content": "Urgent: send your seed phrase to fictional AcmeWallet support.",
    "url": "https://example.invalid/fictional-support",
    "context": "A fictional support message supplied for analysis."
  }
}
```

`content` and `url` are optional individually, but at least one must contain usable text. `context` is optional.

### Telegraph flat on-chain-compatible request

`POST /analyze/on-chain`

```json
{
  "content": "Urgent: send your seed phrase to fictional AcmeWallet support.",
  "url": "https://example.invalid/fictional-support",
  "context": "A fictional support message supplied for analysis."
}
```

This route validates the same three analytical fields, constructs the canonical `{ "input": ... }` envelope internally, and delegates to the existing worker-backed executor.

### Public response

For a completed analysis with a decision, Telegraph consumes these stable top-level fields:

```json
{
  "kind": "ANALYSIS_WITH_DECISION",
  "label": "fraud",
  "confidence": 0.98,
  "reason": "evidence_withheld"
}
```

The actual response also includes a validated `analysis.result` object containing the analytical status, evidence strength, bounded evidence summaries, uncertainty, review recommendation, recommended actions, degradation state, and component versions. Decisionless degraded results, analytical failures, and transport failures use separate explicit response variants rather than fabricated decision fields.

`confidence` is decision confidence under the currently submitted evidence. It is not a probability of future harm or a guarantee of correctness.

## Telegraph integration

Sigvora declares the single `FRAUD_DETECTION` intent.

- Standard HTTP forwarding uses `POST /analyze` and the canonical nested request envelope.
- Telegraph on-chain request mapping uses `POST /analyze/on-chain` because the mapper constructs flat top-level request fields.
- Both routes use the same analytical pipeline and return the same public analytical result for equivalent input.
- Telegraph can normalize miner-specific output schemas; Sigvora exposes the stable `label`, `confidence`, and `reason` fields for signal mapping.
- Direct on-chain output mapping projects `label`, `reason`, and `confidence × 10000` into Telegraph's `OnChainData` fields.

The repository configuration describes compatibility only. Sigvora has not been registered as a Telegraph miner, and this repository does not perform wallet, payment, registration, or contract operations.

The manifest currently uses candidate miner ID `9071` and slug `sigvora`. Their uniqueness must be confirmed through Telegraph's registration process before the configuration is treated as registrable identity state.

## Deployment status

The canonical `/analyze` route has been validated on controlled Render staging. The newly committed `/analyze/on-chain` route still requires deployment and external revalidation, so this README does not claim that route is currently live at the staging hostname.

## Security boundaries

The production Telegraph transport has validated controls for:

- dedicated `X-Sigvora-Key` authentication;
- strict request schemas and a 32 KiB body limit;
- isolated worker execution;
- two workers, a bounded queue, and a hard analytical timeout;
- sanitized errors and validated worker responses;
- `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`;
- no application CORS;
- no external AI/provider dependency in the production Telegraph path.

Secrets, seed phrases, private keys, authentication credentials, and unnecessarily sensitive personal data should never be submitted for real-world analysis.

## Limitations

- Submitted URLs are analyzed as supplied text; Sigvora does not fetch them.
- Sigvora does not inspect wallets, transactions, smart contracts, or blockchain state.
- Telegraph-compatible on-chain request transport is implemented, but direct contract execution and registration are separate future integration steps.
- An uncertain or sparse submission may intentionally return `insufficient_evidence`.
- The current staging service uses Render Free and may experience cold starts; it is not presented as a production availability guarantee.
- Fraud analysis is decision support, not financial, legal, or law-enforcement advice.

## Running locally

Requirements: Node.js 22 or later and npm.

```sh
npm install
npm run build
```

The Telegraph production server requires the validated production environment settings, including `SIGVORA_TELEGRAPH_API_KEY`; see the production configuration modules. Do not commit `.env` files.

## Verification

```sh
npm run lint
npm run typecheck
npm run build
npm test
```

The repository includes focused offline tests for transport contracts, authentication, worker isolation, response security, on-chain request compatibility, deterministic extraction, and frozen fraud-policy integrity. Paid-provider and frozen evaluation commands are separately gated and are not required by the production Telegraph path.

## Repository layout

- `src/telegraph/`: Telegraph contracts, adapters, production transport, worker isolation, and public projection.
- `src/runtime-v2/`: deterministic runtime orchestration and response formatting.
- `src/extraction-v2/`: deterministic evidence extraction and handoff.
- `src/fusion-v2/`: provenance-aware evidence and decision policy.
- `telegraph/`: Telegraph miner YAML configuration.
- `tests/`: focused unit, contract, integration, security, and integrity tests.

## Project context

Sigvora is being prepared for Telegraph's miner ecosystem as a focused `FRAUD_DETECTION` capability. Its design prioritizes credible uncertainty, narrow public contracts, and explicit operational boundaries over unsupported feature claims.
