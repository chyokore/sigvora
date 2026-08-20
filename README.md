# Sigvora

Sigvora is an evidence-first fraud intelligence engine designed to analyze digital scam and fraud signals while preserving provenance, uncertainty, evidence independence, and explainable decision boundaries.

The project currently provides a TypeScript/Fastify API, an offline deterministic analysis path, an optional validated OpenAI semantic provider, bounded hybrid fusion, and a separately developed Fusion V2 evidence architecture. It is active research and engineering work—not a claim of production readiness or real-world benchmark superiority.

## Why it exists

Fraud detection often fails when a system treats keywords, duplicated descriptions, model confidence, and genuinely independent evidence as interchangeable. Sigvora instead models what was observed, where it came from, whether it is independent, what uncertainty remains, and which policy boundary authorizes a decision.

## Current capabilities

- `POST /v1/fraud/analyze` with `deterministic`, `llm`, and `hybrid` modes.
- Offline deterministic normalization, signal extraction, scoring, confidence, and verdict selection.
- Optional OpenAI Responses API integration with Structured Outputs and Zod validation.
- Sanitized provider diagnostics, bounded retries, timeout handling, and deterministic hybrid fallback.
- Synthetic standard and adversarial corpora with integrity manifests and offline evaluation tooling.
- Deterministic Extraction V2 primitives for framing, event extraction, relationships, canonicalization, and policy handoff.
- Fusion V2 evidence provenance, identity, deduplication, authority, evidence ladder, protected-risk, convergence, uncertainty, review, and confidence components behind a development boundary.

Fusion V2 is not represented as the public API's finished production decision path. Its versioned policy and evaluator work remains under controlled development.

## Architecture

```text
request
  -> validation and normalization
  -> deterministic evidence extraction
  -> scoring and verdict selection
  -> optional validated semantic assessment
  -> bounded hybrid fusion
  -> stable API response

Extraction V2 development boundary
  -> framing and source spans
  -> typed events and relationships
  -> canonical extraction graph
  -> policy handoff

Fusion V2 development boundary
  -> evidence identity and provenance
  -> deduplication and corroboration
  -> event and independent authority
  -> evidence ladder and protected classification
  -> independent/mechanistic convergence
  -> eligibility, review, and confidence
```

Key directories:

- `src/`: API, deterministic engine, provider integration, Extraction V2, and Fusion V2.
- `tests/`: unit, integration, adversarial, integrity, and versioned policy specifications.
- `scripts/`: offline evaluators, diagnostics, audits, and explicitly gated paid evaluation commands.
- `telegraph/`: draft Telegraph miner metadata; it contains placeholders and performs no registration.

## Evidence-first design

Sigvora distinguishes observed risk evidence, semantic corroboration, semantic inference, affirmative legitimacy evidence, risk-reducing context, uncertainty, and absence of evidence. Canonical evidence retains source identity and provenance so duplicate wording cannot automatically manufacture independent authority.

Semantic confidence is diagnostic. It does not establish evidence identity or independently authorize a fraud verdict. Absence of evidence is not affirmative proof of legitimacy.

## Deterministic Extraction V2

Extraction V2 contains deterministic, offline components for:

- source segmentation and framing;
- typed event and relationship extraction;
- conservative normalization and canonicalization;
- composite and occurrence preservation;
- uncertainty and relationship-conflict handoff;
- extraction observability and integrity auditing.

These components are evaluated with synthetic development fixtures. They do not fetch supplied URLs or inspect external wallet or blockchain state.

## Fusion V2

Fusion V2 is an internal development boundary for provenance-aware policy decisions. Its policy corpus is versioned and frozen between explicitly authorized phases. Recent work added durable, exactly-once evaluator infrastructure and named invariant observability, but no new freeze-gate run has been authorized since that infrastructure was added.

Fusion V1 and the current public API behavior remain preserved while Fusion V2 is developed separately.

## Supported inputs

The current endpoint accepts:

- message `content`;
- an optional syntactically valid `url` field;
- optional surrounding `context`;
- an explicit analysis `mode`.

The URL is treated as submitted text. Sigvora does not currently fetch it or provide live reputation analysis.

Transaction hashes, wallet analysis, screenshots, images, uploaded files, video, and smart-contract inspection are roadmap items only. They are not currently wired into the product.

## Running locally

Requirements: Node.js 22 or later and npm.

```sh
npm install
```

Copy `.env.example` to `.env`, fill only the settings needed locally, then run:

```sh
npm run dev
```

Health check:

```text
GET /health
```

Analysis endpoint:

```text
POST /v1/fraud/analyze
```

Example body:

```json
{
  "content": "Send a fee to claim your prize immediately.",
  "context": "Optional surrounding context",
  "mode": "deterministic"
}
```

## Environment configuration

Supported variables are documented in `.env.example`:

- `HOST`, `PORT`, `LOG_LEVEL`
- `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_TIMEOUT_MS`, `OPENAI_MAX_RETRIES`
- `SIGVORA_RUN_PAID_EVAL`, `SIGVORA_EVAL_LIMIT`

Deterministic mode requires no provider key. Never commit `.env`; it is ignored by Git. Real-provider evaluation is disabled unless explicitly opted in.

## Tests

```sh
npm run lint
npm run typecheck
npm run build
npm test
```

Additional audit and evaluation commands are listed in `package.json`. Some commands intentionally evaluate frozen policy corpora or use paid providers and should be run only under the authorization and environment conditions documented by those scripts.

## Evaluation methodology

Sigvora retains deterministic development corpora, adversarial fixtures, integrity hashes, policy specifications, and evaluator scripts in the repository. Failures are treated as evidence rather than silently removed. Evaluators report field-level or classification metrics appropriate to their corpus.

The fixtures are synthetic and development-oriented. Results are not a Telegraph Canonical Score, do not establish production accuracy, and should not be generalized to unseen attackers, languages, or real-world distributions.

## Development status

- Deterministic API baseline: implemented.
- Adversarial and semantic-provider infrastructure: implemented.
- Extraction V2: deterministic development pipeline implemented and under evaluation.
- Fusion V2: staged policy architecture and evaluator infrastructure under controlled development.
- Deployment, miner registration, wallet operations, and frontend: not implemented.

## Telegraph Hackathon context

Sigvora is being prepared as a possible fraud-analysis miner for the Telegraph Protocol `FRAUD_DETECTION` intent. The repository includes draft miner metadata only. It does not perform Telegraph registration, payments, blockchain transactions, wallet operations, or deployment.

## Roadmap

Potential future work, subject to explicit design and safety review, includes transaction-hash enrichment, wallet intelligence, URL reputation, screenshots and document analysis, media inputs, smart-contract inspection, deployment, and Telegraph integration.

## Security and responsible use

Sigvora provides risk-analysis assistance, not financial, legal, or law-enforcement advice. Do not submit secrets, seed phrases, private keys, authentication credentials, or unnecessarily sensitive personal data. Provider-backed modes may transmit submitted content to the configured provider; use deterministic mode when external processing is inappropriate.

If you discover a security issue, avoid publishing exploitable details or real credentials in a public issue. Contact the repository owner through a private channel when one is provided.
