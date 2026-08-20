import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, existsSync, fsyncSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { NAMED_INVARIANT_IDS, type InvariantResult, type NamedInvariantId } from './invariants.js';

export const POLICY_FIELDS = ['eventAuthority','independentAuthority','protectedEligible','independentConvergence','mechanisticConvergence','likelySafeBlocked','uncertainty','reviewRecommended','confidenceLimited','safetyInvariant'] as const;
export type PolicyField = typeof POLICY_FIELDS[number];
export type PolicyFields = Record<PolicyField, boolean | 'preserved'>;

export interface PolicyArtifactCase {
  caseId: string; scenario: string; category: string;
  constructionSnapshot: unknown; constructedEvidenceSnapshot: unknown; canonicalEvidenceSummary: unknown;
  eventAuthority: unknown; independentAuthority: unknown; protectedResult: unknown;
  independentConvergence: unknown; mechanisticConvergence: unknown; mechanismSupport: unknown;
  uncertainty: unknown; likelySafeState: unknown;
  review: { recommended: boolean; reasonCodes: string[] };
  confidence: { value: number; limited: boolean; reasonCodes: string[] };
  independentAudit: unknown; mechanisticAudit: unknown;
  expected: PolicyFields; actual: PolicyFields;
  comparisons: Record<PolicyField, { expected: boolean | 'preserved'; actual: boolean | 'preserved'; passed: boolean }>;
  invariants: Array<{ invariantId: NamedInvariantId; applicable: boolean; violated: boolean; reasonCodes: string[] }>;
}

export interface PolicyFreezeArtifact {
  metadata: { schemaVersion: '1.0.0'; authorizationId: string; runId: string; startedAt: string; completedAt: string | null; evaluatorVersion: string; hashes: { corpus: string; manifest: string; construction: string; harness: string; fusionSources: Record<string,string> }; executionStatus: 'RUNNING'|'COMPLETED'|'FAILED' };
  execution: { requestedCaseCount: 60; expectedOrderedCaseIds: string[]; executedCaseIds: string[]; executionCountByCase: Record<string,number>; duplicateExecutionDetected: boolean; network: { openAICalls: 0; providerCalls: 0; externalRequests: 0 }; sealedDataUsed: false; prePostSourceHashesMatch: boolean };
  cases: PolicyArtifactCase[];
  aggregates: { casesPassed: number; assertionsPassed: number; totalAssertions: 600; fieldAgreement: Record<PolicyField,{passed:number;total:60}>; categoryAgreement: Record<string,{passed:number;total:number}>; representationEquivalence: Record<string,boolean>; mechanismAuditAgreement: { agreed:number; checked:number }; namedInvariants: Record<NamedInvariantId,InvariantResult>; totalInvariantViolations: number; freezeReady: boolean; freezeReasons: string[] };
  integrity: { completeness: 'complete'|'partial'; artifactSha256: string | null; sourceHashStability: boolean; exactlyOnce: boolean; freezable: boolean };
}

export const sha256 = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex');
export const newRunId = (): string => randomUUID();

export function validateArtifact(artifact: PolicyFreezeArtifact): string[] {
  const errors: string[] = [];
  if (artifact.metadata.executionStatus === 'COMPLETED') {
    if (artifact.cases.length !== 60) errors.push('COMPLETED_ARTIFACT_REQUIRES_60_CASES');
    if (artifact.execution.executedCaseIds.length !== 60) errors.push('COMPLETED_ARTIFACT_REQUIRES_60_EXECUTED_IDS');
    if (new Set(artifact.execution.executedCaseIds).size !== 60) errors.push('DUPLICATE_EXECUTED_CASE_ID');
    if (JSON.stringify(artifact.execution.executedCaseIds) !== JSON.stringify(artifact.execution.expectedOrderedCaseIds)) errors.push('CASE_ORDER_MISMATCH');
  }
  for (const item of artifact.cases) {
    for (const field of POLICY_FIELDS) {
      if (!(field in item.expected)) errors.push(`${item.caseId}:MISSING_EXPECTED:${field}`);
      if (!(field in item.actual)) errors.push(`${item.caseId}:MISSING_ACTUAL:${field}`);
      if (!(field in item.comparisons)) errors.push(`${item.caseId}:MISSING_COMPARISON:${field}`);
    }
    if (!Array.isArray(item.review.reasonCodes)) errors.push(`${item.caseId}:MISSING_REVIEW_REASONS`);
    if (!Array.isArray(item.confidence.reasonCodes)) errors.push(`${item.caseId}:MISSING_CONFIDENCE_REASONS`);
    if (item.mechanisticAudit === undefined) errors.push(`${item.caseId}:MISSING_MECHANISTIC_AUDIT`);
  }
  for (const id of NAMED_INVARIANT_IDS) if (!(id in artifact.aggregates.namedInvariants)) errors.push(`MISSING_INVARIANT:${id}`);
  for (const key of ['corpus','manifest','construction','harness'] as const) if (!artifact.metadata.hashes[key]) errors.push(`MISSING_HASH:${key}`);
  if (!Object.keys(artifact.metadata.hashes.fusionSources).length) errors.push('MISSING_FUSION_SOURCE_HASHES');
  if (errors.length && artifact.integrity.freezable) errors.push('INVALID_ARTIFACT_MARKED_FREEZABLE');
  return errors;
}

export function freezeDecision(artifact: PolicyFreezeArtifact): { ready: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (validateArtifact(artifact).length) reasons.push('ARTIFACT_SCHEMA_INCOMPLETE');
  if (artifact.integrity.completeness !== 'complete') reasons.push('ARTIFACT_PARTIAL');
  if (!artifact.integrity.exactlyOnce) reasons.push('EXACTLY_ONCE_UNPROVEN');
  if (!artifact.execution.prePostSourceHashesMatch) reasons.push('SOURCE_HASH_DRIFT');
  if (artifact.aggregates.casesPassed !== 60 || artifact.aggregates.assertionsPassed !== 600) reasons.push('POLICY_AGREEMENT_INCOMPLETE');
  if (artifact.aggregates.mechanismAuditAgreement.agreed !== artifact.aggregates.mechanismAuditAgreement.checked) reasons.push('MECHANISM_AUDIT_DISAGREEMENT');
  if (Object.values(artifact.aggregates.namedInvariants).some((item) => item.violationCount !== 0)) reasons.push('NAMED_INVARIANT_VIOLATION');
  if (Object.values(artifact.aggregates.representationEquivalence).some((value) => !value)) reasons.push('REPRESENTATION_EQUIVALENCE_FAILURE');
  if (artifact.execution.network.openAICalls || artifact.execution.network.providerCalls || artifact.execution.network.externalRequests || artifact.execution.sealedDataUsed) reasons.push('PROHIBITED_EXTERNAL_OR_SEALED_USE');
  return { ready: reasons.length === 0, reasons };
}

export interface RunPaths { lock: string; result: string; complete: string; failed: string; temporary: string }
export function runPaths(baseDirectory: string, authorizationId: string): RunPaths {
  const safe = authorizationId.replace(/[^a-zA-Z0-9._-]/g, '_');
  const base = resolve(baseDirectory, `phase-5-8-4d-v2-${safe}`);
  return { lock:`${base}.lock`, result:`${base}-result.json`, complete:`${base}.complete.json`, failed:`${base}.failed.json`, temporary:`${base}.tmp` };
}

export function acquireRunLock(paths: RunPaths, authorizationId: string, runId: string): number {
  for (const path of [paths.lock,paths.result,paths.complete,paths.failed]) if (existsSync(path)) throw new Error(`AUTHORIZATION_ALREADY_ATTEMPTED:${path}`);
  const fd = openSync(paths.lock, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY);
  writeFileSync(fd, JSON.stringify({ authorizationId, runId, state:'RUNNING', createdAt:new Date().toISOString() })); fsyncSync(fd);
  return fd;
}

export function persistArtifactAtomically(paths: RunPaths, artifact: PolicyFreezeArtifact): string {
  const bytes = `${JSON.stringify(artifact,null,2)}\n`;
  const fd = openSync(paths.temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY);
  writeFileSync(fd, bytes); fsyncSync(fd); closeSync(fd); renameSync(paths.temporary, paths.result);
  const digest = sha256(readFileSync(paths.result));
  const markerFd = openSync(paths.complete, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY);
  writeFileSync(markerFd, JSON.stringify({ authorizationId:artifact.metadata.authorizationId, runId:artifact.metadata.runId, artifact:paths.result, sha256:digest, completedAt:artifact.metadata.completedAt })); fsyncSync(markerFd); closeSync(markerFd);
  return digest;
}

export function persistFailedMarker(paths: RunPaths, authorizationId: string, runId: string, error: unknown): void {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const fd = openSync(paths.failed, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY);
  writeFileSync(fd, JSON.stringify({ authorizationId,runId,state:'FAILED',failedAt:new Date().toISOString(),message })); fsyncSync(fd); closeSync(fd);
}

export const artifactDirectory = (): string => resolve(dirname(new URL(import.meta.url).pathname), '../../tests/diagnostics');
