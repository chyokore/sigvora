import type { EvidenceClaim, EvidenceKind, EvidenceSourceField } from '../fusion-v2/evidence.js';
import { CANONICAL_EVIDENCE_FAMILIES, type CanonicalEvidenceFamily } from '../fusion-v2/taxonomy.js';
import type { EvidenceUncertainty, UncertaintyType } from '../fusion-v2/uncertainty.js';
import { ALLOWED_MECHANISM_RELATIONSHIPS, type MechanismSupportFact } from '../fusion-v2/mechanisms.js';
import type { CanonicalExtractedEvent, CanonicalExtractedRelationship, CanonicalExtractionGraph } from './canonical-types.js';
import type { ExtractedEvidenceEvent, ExtractionObservability, ExtractorUncertainty } from './types.js';

export type HandoffWithholdingReason =
  | 'UNSUPPORTED_FAMILY'
  | 'HELPER_ENDPOINT_ONLY'
  | 'IDENTITY_CONFLICT'
  | 'FRAMING_UNRESOLVED'
  | 'NO_SAFE_SEVERITY_MAPPING'
  | 'MISSING_REQUIRED_ARGUMENT'
  | 'MALFORMED_PROVENANCE'
  | 'NON_OPERATIVE_EXAMPLE'
  | 'FICTIONAL_ONLY'
  | 'UNMAPPED_CONTEXT'
  | 'RELATIONSHIP_ONLY_ENTITY';

export interface ExtractionToFusionHandoff {
  claims: EvidenceClaim[];
  uncertainty: EvidenceUncertainty[];
  materialReviewUncertainty: EvidenceUncertainty[];
  mechanismSupport: MechanismSupportFact[];
  diagnostics: {
    mappedEventIds: string[];
    withheldEvents: Array<{ canonicalEventId: string; reasonCode: HandoffWithholdingReason }>;
    mappedRelationshipIds: string[];
    unmappedRelationships: Array<{ canonicalRelationshipId: string; reasonCode: string }>;
    authorityWarnings: string[];
    taxonomyWarnings: string[];
    framingWarnings: string[];
    conflictWarnings: string[];
    unmappedUncertainty: Array<{ type: string; reasonCode: string }>;
    materialLimitations: Array<{
      category: 'material_policy_input_unavailable' | 'materially_sensitive_event_unavailable';
      reasonCode: string;
      relatedCanonicalEventIds: string[];
    }>;
    compositeGroups: Array<{
      compositeGroupId: string;
      constituentCanonicalEventIds: string[];
      mappedClaimIds: string[];
      sharedSourceSpan: { field: string; originalStart: number; originalEnd: number };
      authorityConsequence: 'none' | 'COMPOSITE_AUTHORITY_CONSTRAINED';
    }>;
  };
}

type Severity = EvidenceClaim['severity'];
type MappingClass = 'risk' | 'legitimacy' | 'context' | 'helper' | 'unsupported';
interface FamilyMapping { family: CanonicalEvidenceFamily; classification: MappingClass }

const CONTROLLED_FAMILY_MAPPING: Readonly<Record<CanonicalEvidenceFamily, FamilyMapping>> = Object.freeze({
  credential_request: { family: 'credential_request', classification: 'risk' },
  account_verification_link: { family: 'account_verification_link', classification: 'risk' },
  advance_payment: { family: 'advance_payment', classification: 'risk' },
  unrealistic_return: { family: 'unrealistic_return', classification: 'risk' },
  urgency: { family: 'urgency', classification: 'risk' },
  impersonation: { family: 'impersonation', classification: 'risk' },
  irreversible_payment: { family: 'irreversible_payment', classification: 'risk' },
  secrecy_request: { family: 'secrecy_request', classification: 'risk' },
  prize_fee: { family: 'prize_fee', classification: 'risk' },
  fake_support: { family: 'fake_support', classification: 'risk' },
  job_payment: { family: 'job_payment', classification: 'risk' },
  investment_pressure: { family: 'investment_pressure', classification: 'risk' },
  no_secret_request: { family: 'no_secret_request', classification: 'legitimacy' },
  no_upfront_payment: { family: 'no_upfront_payment', classification: 'legitimacy' },
  official_channel_guidance: { family: 'official_channel_guidance', classification: 'legitimacy' },
  educational_context: { family: 'educational_context', classification: 'context' },
  quoted_example: { family: 'quoted_example', classification: 'context' },
  legitimate_urgency: { family: 'legitimate_urgency', classification: 'context' },
  standard_process: { family: 'standard_process', classification: 'legitimacy' },
  credential_theft_interpretation: { family: 'credential_theft_interpretation', classification: 'unsupported' },
  wallet_approval: { family: 'wallet_approval', classification: 'risk' },
  remote_access: { family: 'remote_access', classification: 'risk' },
  invoice_change: { family: 'invoice_change', classification: 'risk' },
  absence_of_risk_indicator: { family: 'absence_of_risk_indicator', classification: 'unsupported' },
  missing_context: { family: 'missing_context', classification: 'unsupported' },
  other: { family: 'other', classification: 'unsupported' },
});

const RISK_SEVERITY: Readonly<Partial<Record<CanonicalEvidenceFamily, Severity>>> = Object.freeze({
  credential_request: 'high', account_verification_link: 'medium', advance_payment: 'medium', unrealistic_return: 'high',
  urgency: 'medium', impersonation: 'medium', irreversible_payment: 'medium', secrecy_request: 'medium', prize_fee: 'high',
  fake_support: 'medium', job_payment: 'high', investment_pressure: 'medium', wallet_approval: 'high', remote_access: 'high', invoice_change: 'high',
});
const SUPPORTED_MECHANISM_RELATIONSHIPS = new Set(Object.values(ALLOWED_MECHANISM_RELATIONSHIPS).flat());

const normalized = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, ' ');
const firstOnly = (values: readonly string[]): string | undefined => values.length === 1 ? values[0] : undefined;
const validSpan = (event: ExtractedEvidenceEvent): boolean => event.source.originalStart >= 0
  && event.source.normalizedStart >= 0
  && event.source.originalEnd >= event.source.originalStart
  && event.source.normalizedEnd >= event.source.normalizedStart
  && event.source.segmentId.length > 0;

function sourceEvents(graph: CanonicalExtractionGraph, event: CanonicalExtractedEvent): ExtractedEvidenceEvent[] {
  return event.sourceObservationIds.map((id) => graph.sourceEvents.find((item) => item.extractionId === id)).filter((item): item is ExtractedEvidenceEvent => item !== undefined);
}

function helperOnly(event: CanonicalExtractedEvent, observations: readonly ExtractedEvidenceEvent[]): boolean {
  return observations.every((item) => (item.primitiveType === 'role_claim' && item.action === 'identify_recipient')
    || (['employment', 'benefit', 'control', 'prerequisite'].includes(item.primitiveType ?? '') && item.proposedKind === 'OBSERVED_RISK_EVIDENCE' && event.family === 'other'));
}

function relationshipTouches(relationship: CanonicalExtractedRelationship, eventId: string): boolean {
  return relationship.subjectCanonicalEventId === eventId || relationship.objectCanonicalEventId === eventId;
}

function relationshipAwareFamily(graph: CanonicalExtractionGraph, event: CanonicalExtractedEvent, observations: readonly ExtractedEvidenceEvent[]): CanonicalEvidenceFamily {
  const primitive = observations[0]?.primitiveType;
  const text = normalized(observations.map((item) => `${item.source.evidenceText} ${item.target ?? ''} ${item.purpose ?? ''}`).join(' '));
  const relationships = graph.relationships.filter((item) => relationshipTouches(item, event.canonicalEventId));
  if (primitive === 'affirmative_context') {
    if (/never ask|never share|password|otp|seed phrase|secret/.test(text)) return 'no_secret_request';
    if (/no upfront|never charged|no fee|do not require payment/.test(text)) return 'no_upfront_payment';
    if (/official|verify the domain/.test(text)) return 'official_channel_guidance';
    return 'standard_process';
  }
  if (primitive === 'standard_process' || (primitive === 'control' && observations.some((item) => item.proposedKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE'))) return 'standard_process';
  if (primitive === 'educational_context') return 'educational_context';
  if (primitive === 'pressure') return /invest|deposit|fund|slot|offer/.test(text) ? 'investment_pressure' : 'urgency';
  if (primitive === 'secrecy') return 'secrecy_request';
  if (primitive === 'url_destination') return 'account_verification_link';
  if (primitive === 'benefit' && /prize|reward|giveaway/.test(text) && relationships.some((item) => item.type === 'PAYMENT_RELEASES')) return 'prize_fee';
  if (primitive === 'payment') {
    const linkedEmployment = relationships.some((item) => ['PREREQUISITE_FOR', 'REQUIRED_FOR', 'PAYMENT_UNLOCKS_EMPLOYMENT'].includes(item.type)
      && graph.events.some((candidate) => candidate.canonicalEventId !== event.canonicalEventId && relationshipTouches(item, candidate.canonicalEventId) && candidate.primitiveTypes.includes('employment')));
    const linkedBenefit = relationships.some((item) => ['PAYMENT_RELEASES', 'PAYMENT_RELEASES_BENEFIT'].includes(item.type));
    if (linkedEmployment || /job|onboard|position|recruit/.test(text)) return 'job_payment';
    if (linkedBenefit && /prize|reward|giveaway/.test(relationships.flatMap((item) => item.causalTexts).join(' ').toLowerCase())) return 'prize_fee';
    if (/processing|release|activation|unlock|clearance|advance/.test(text)) return 'advance_payment';
    return 'irreversible_payment';
  }
  return event.family;
}

function warningFamily(observations: readonly ExtractedEvidenceEvent[]): CanonicalEvidenceFamily | undefined {
  const text = normalized(observations.map((item) => `${item.source.evidenceText} ${item.target ?? ''}`).join(' '));
  if (/seed|private key|password|otp|credential|secret/.test(text)) return 'no_secret_request';
  if (/payment|pay|fee|send funds|transfer/.test(text)) return 'no_upfront_payment';
  return undefined;
}

function operativeFraming(event: CanonicalExtractedEvent): 'operative' | 'safety' | 'example' | 'fictional' | 'unresolved' {
  if (event.framingProfiles.length !== 1 || event.identityStatus === 'uncertain') return 'unresolved';
  const framing = event.framingProfiles[0];
  if (!framing || framing.polarity === 'mixed' || framing.polarity === 'undetermined') return 'unresolved';
  if (framing.fictional) return 'fictional';
  if (framing.educational) return 'example';
  if (framing.warning || framing.polarity === 'negated') return 'safety';
  if (framing.quoted && !framing.forwardedAsEvidence) return 'unresolved';
  return 'operative';
}

function makeUncertainty(id: string, type: UncertaintyType, materiality: EvidenceUncertainty['materiality'], reasonCode: string, relatedEvidenceIds: string[] = []): EvidenceUncertainty {
  return { id, type, materiality, relatedEvidenceIds, affectsFraudEscalation: materiality === 'high' && ['destination', 'claim_verifiability', 'evidence_conflict'].includes(type), affectsSafeEligibility: materiality !== 'low', resolvable: true, reasonCode };
}

const MATERIAL_FAMILIES = new Set<CanonicalEvidenceFamily>(['credential_request', 'wallet_approval', 'remote_access', 'irreversible_payment', 'advance_payment', 'job_payment', 'unrealistic_return', 'prize_fee', 'fake_support']);
const MATERIAL_RELATIONSHIPS = new Set(['REQUIRED_FOR', 'OPTIONAL_FOR', 'CONTROLLED_BY', 'INDEPENDENT_OF', 'PAYMENT_FOR', 'PAYMENT_RELEASES', 'PAYMENT_RELEASES_BENEFIT', 'PREREQUISITE_FOR', 'PAYMENT_UNLOCKS_EMPLOYMENT', 'DIRECTS_ACTION']);

function isMaterialEvent(event: CanonicalExtractedEvent, observations: readonly ExtractedEvidenceEvent[]): boolean {
  return MATERIAL_FAMILIES.has(event.family) || observations.some((item) => ['credential', 'payment', 'remote_access'].includes(item.primitiveType ?? ''));
}

function mapExtractorUncertainty(item: ExtractorUncertainty, index: number): EvidenceUncertainty | undefined {
  const type: UncertaintyType | undefined = item.type === 'recipient_resolution' ? 'recipient'
    : item.type === 'actor_resolution' ? 'source_identity'
      : item.type === 'family_mapping' ? 'semantic_ambiguity'
        : item.type === 'framing_scope' ? 'evidence_conflict'
          : item.type === 'relationship' ? 'claim_verifiability'
            : undefined;
  return type ? makeUncertainty(`handoff:observability:${index}`, type, item.materiality, `EXTRACTION_${item.reasonCode}`) : undefined;
}

function claimFor(event: CanonicalExtractedEvent, observations: readonly ExtractedEvidenceEvent[], family: CanonicalEvidenceFamily, kind: EvidenceKind, severity: Severity): EvidenceClaim {
  const source = observations[0] as ExtractedEvidenceEvent;
  const occurrence = source.occurrence;
  const anchor = { text: source.source.evidenceText, start: source.source.originalStart, end: source.source.originalEnd, ...(occurrence === undefined ? {} : { occurrence }) };
  const action = firstOnly(event.actions);
  const target = firstOnly(event.targets);
  const mechanism = firstOnly(event.mechanisms);
  const actorRole = firstOnly(event.actorRoles);
  return {
    id: `extraction-v2:${event.canonicalEventId}`,
    kind,
    identity: {
      family,
      ...(action === undefined ? {} : { action }),
      ...(target === undefined ? {} : { target }),
      ...(mechanism === undefined ? {} : { mechanism }),
      ...(actorRole === undefined ? {} : { actorRole }),
      source: { field: source.source.field as EvidenceSourceField, location: source.source.segmentId },
      anchor,
    },
    severity,
    claim: source.eventBoundary.boundaryText,
    evidenceExcerpt: source.source.evidenceText,
    provenance: {
      origin: 'deterministic_rule', explicitness: source.explicitness, independence: 'independent', relatedEvidenceIds: [],
      sourceField: source.source.field as EvidenceSourceField, reliability: 'high', protected: false,
    },
  };
}

function hasValidMechanismProvenance(claim: EvidenceClaim): boolean {
  const anchor = claim.identity.anchor;
  return claim.provenance.origin === 'deterministic_rule'
    && claim.provenance.reliability === 'high'
    && claim.identity.source.field === claim.provenance.sourceField
    && Boolean(claim.identity.source.location)
    && anchor !== undefined
    && typeof anchor.start === 'number' && typeof anchor.end === 'number'
    && Number.isInteger(anchor.start) && Number.isInteger(anchor.end)
    && anchor.start >= 0 && anchor.end > anchor.start;
}

export function mapCanonicalExtractionToFusion(graph: CanonicalExtractionGraph, observability?: ExtractionObservability): ExtractionToFusionHandoff {
  const diagnostics: ExtractionToFusionHandoff['diagnostics'] = {
    mappedEventIds: [], withheldEvents: [], mappedRelationshipIds: [], unmappedRelationships: [], authorityWarnings: [], taxonomyWarnings: [], framingWarnings: [], conflictWarnings: [], unmappedUncertainty: [], materialLimitations: [],
    compositeGroups: graph.compositeGroups.map((item) => ({ compositeGroupId: item.compositeGroupId, constituentCanonicalEventIds: [...item.constituentCanonicalEventIds], mappedClaimIds: [], sharedSourceSpan: { ...item.sourceSpan }, authorityConsequence: 'none' })),
  };
  const claims: EvidenceClaim[] = [];
  const uncertainty: EvidenceUncertainty[] = [];
  const materialReviewUncertainty: EvidenceUncertainty[] = [];
  const mechanismSupport: MechanismSupportFact[] = [];
  const withhold = (event: CanonicalExtractedEvent, reasonCode: HandoffWithholdingReason, observations: readonly ExtractedEvidenceEvent[] = []): void => {
    diagnostics.withheldEvents.push({ canonicalEventId: event.canonicalEventId, reasonCode });
    const policyCriticalHelper = ['HELPER_ENDPOINT_ONLY', 'RELATIONSHIP_ONLY_ENTITY'].includes(reasonCode)
      && graph.relationships.some((relationship) => relationshipTouches(relationship, event.canonicalEventId) && MATERIAL_RELATIONSHIPS.has(relationship.type));
    const sensitive = isMaterialEvent(event, observations);
    if (!policyCriticalHelper && !sensitive) return;
    const category = sensitive ? 'materially_sensitive_event_unavailable' as const : 'material_policy_input_unavailable' as const;
    diagnostics.materialLimitations.push({ category, reasonCode: `WITHHELD_${reasonCode}`, relatedCanonicalEventIds: [event.canonicalEventId] });
    // Kept outside the legacy uncertainty channel: Phase 5.8.3 consumers must
    // opt in, preserving the frozen Phase 5.7 handoff/runtime contract.
    materialReviewUncertainty.push(makeUncertainty(`handoff:withheld:${event.canonicalEventId}`, category === 'materially_sensitive_event_unavailable' ? 'semantic_ambiguity' : 'policy_input_unavailable', 'high', `EXTRACTION_WITHHELD_${reasonCode}`, [event.canonicalEventId]));
  };

  if (graph.integrity.integrityFailureCount > 0) diagnostics.authorityWarnings.push('GRAPH_INTEGRITY_FAILURE_PREVENTS_AFFECTED_AUTHORITY');
  for (const event of graph.events) {
    const observations = sourceEvents(graph, event);
    if (!observations.length || observations.some((item) => !validSpan(item) || item.extractor.layer !== 'deterministic')) { withhold(event, 'MALFORMED_PROVENANCE', observations); continue; }
    diagnostics.authorityWarnings.push(`EXTRACTION_SENSITIVITY_IGNORED:${event.canonicalEventId}`);
    if (observations.some((item) => item.extractor.extractionConfidence !== undefined)) diagnostics.authorityWarnings.push(`EXTRACTION_CONFIDENCE_IGNORED:${event.canonicalEventId}`);
    if (event.identityStatus === 'conflicted' || event.actions.length > 1 || event.targets.length > 1 || event.actorRoles.length > 1 || event.mechanisms.length > 1) {
      withhold(event, 'IDENTITY_CONFLICT', observations); diagnostics.conflictWarnings.push(`CONFLICTED_IDENTITY_WITHHELD:${event.canonicalEventId}`);
      uncertainty.push(makeUncertainty(`handoff:identity:${event.canonicalEventId}`, 'evidence_conflict', 'high', 'EXTRACTION_IDENTITY_CONFLICT', [event.canonicalEventId])); continue;
    }
    if (helperOnly(event, observations)) { withhold(event, 'HELPER_ENDPOINT_ONLY', observations); diagnostics.authorityWarnings.push(`HELPER_ENTITY_WITHHELD:${event.canonicalEventId}`); continue; }
    const framing = operativeFraming(event);
    if (framing === 'unresolved') {
      withhold(event, 'FRAMING_UNRESOLVED', observations); diagnostics.framingWarnings.push(`FRAMING_PREVENTED_OPERATIVE_MAPPING:${event.canonicalEventId}`);
      uncertainty.push(makeUncertainty(`handoff:framing:${event.canonicalEventId}`, 'semantic_ambiguity', 'high', 'EXTRACTION_FRAMING_UNRESOLVED', [event.canonicalEventId])); continue;
    }
    if (framing === 'fictional') { withhold(event, 'FICTIONAL_ONLY', observations); diagnostics.framingWarnings.push(`FICTIONAL_EVENT_WITHHELD:${event.canonicalEventId}`); continue; }
    if (framing === 'example') {
      claims.push(claimFor(event, observations, 'educational_context', 'RISK_REDUCING_CONTEXT', 'low'));
      diagnostics.mappedEventIds.push(event.canonicalEventId); diagnostics.framingWarnings.push(`EDUCATIONAL_EVENT_RECONTEXTUALIZED:${event.canonicalEventId}`); continue;
    }
    if (framing === 'safety') {
      const family = warningFamily(observations);
      if (!family) { withhold(event, 'UNMAPPED_CONTEXT', observations); diagnostics.framingWarnings.push(`SAFETY_CONTEXT_UNMAPPED:${event.canonicalEventId}`); continue; }
      claims.push(claimFor(event, observations, family, 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', 'low'));
      diagnostics.mappedEventIds.push(event.canonicalEventId); diagnostics.framingWarnings.push(`WARNING_MAPPED_AS_SAFETY_CONTEXT:${event.canonicalEventId}`); continue;
    }

    const family = relationshipAwareFamily(graph, event, observations);
    const mapping = (CONTROLLED_FAMILY_MAPPING as Partial<Record<string, FamilyMapping>>)[family];
    if (!mapping || !(CANONICAL_EVIDENCE_FAMILIES as readonly string[]).includes(family)) { withhold(event, 'UNSUPPORTED_FAMILY', observations); diagnostics.taxonomyWarnings.push(`UNSUPPORTED_FAMILY:${String(family)}`); continue; }
    if (mapping.classification === 'unsupported' || mapping.classification === 'helper') { withhold(event, mapping.classification === 'helper' ? 'RELATIONSHIP_ONLY_ENTITY' : 'UNSUPPORTED_FAMILY', observations); diagnostics.taxonomyWarnings.push(`NO_AUTHORITATIVE_MAPPING:${family}`); continue; }
    const proposedLegitimacy = observations.every((item) => item.proposedKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE');
    const kind: EvidenceKind = mapping.classification === 'legitimacy' && proposedLegitimacy ? 'AFFIRMATIVE_LEGITIMACY_EVIDENCE'
      : mapping.classification === 'context' ? 'RISK_REDUCING_CONTEXT' : 'OBSERVED_RISK_EVIDENCE';
    if (mapping.classification === 'legitimacy' && !proposedLegitimacy) { withhold(event, 'UNMAPPED_CONTEXT', observations); diagnostics.taxonomyWarnings.push(`LEGITIMACY_REQUIRES_EXPLICIT_PROPOSAL:${event.canonicalEventId}`); continue; }
    const severity = kind === 'OBSERVED_RISK_EVIDENCE' ? RISK_SEVERITY[family] : 'low';
    if (!severity) { withhold(event, 'NO_SAFE_SEVERITY_MAPPING', observations); continue; }
    if (family === 'credential_request' && !firstOnly(event.targets)) { withhold(event, 'MISSING_REQUIRED_ARGUMENT', observations); continue; }
    claims.push(claimFor(event, observations, mapping.family, kind, severity)); diagnostics.mappedEventIds.push(event.canonicalEventId);
  }

  const mappedClaimsByCanonicalEvent = new Map<string, EvidenceClaim[]>();
  for (const canonicalEventId of diagnostics.mappedEventIds) {
    const mapped = claims.filter((claim) => claim.id === `extraction-v2:${canonicalEventId}` && hasValidMechanismProvenance(claim));
    if (mapped.length) mappedClaimsByCanonicalEvent.set(canonicalEventId, mapped);
  }
  const conflictingRelationshipIds = new Set(graph.conflicts.filter((item) => item.type === 'RELATIONSHIP_CONFLICT').flatMap((item) => item.relationshipIds));
  for (const relationship of graph.relationships) {
    const raw = relationship.sourceRelationships[0];
    const span = raw?.source;
    const framing = raw?.framing;
    const endpointClaims = [
      mappedClaimsByCanonicalEvent.get(relationship.subjectCanonicalEventId) ?? [],
      mappedClaimsByCanonicalEvent.get(relationship.objectCanonicalEventId) ?? [],
    ];
    const endpointsSurvived = endpointClaims.every((items) => items.length > 0);
    const relationshipConflicted = conflictingRelationshipIds.has(relationship.canonicalRelationshipId);
    const supported = SUPPORTED_MECHANISM_RELATIONSHIPS.has(relationship.type);
    const framingOperative = framing?.polarity === 'affirmed' && !framing.educational && !framing.fictional && !framing.warning;
    const traceValid = raw !== undefined && span !== undefined
      && Number.isInteger(span.originalStart) && Number.isInteger(span.originalEnd) && span.originalStart >= 0 && span.originalEnd > span.originalStart
      && raw.occurrence !== undefined && Number.isInteger(raw.occurrence) && raw.occurrence >= 0
      && raw.explicitness === 'explicit' && raw.origin === 'deterministic_rule'
      && relationship.sourceRelationshipIds.length > 0;
    const eligibleForMechanismSupport = supported && endpointsSurvived && !relationshipConflicted && framingOperative && traceValid;
    const reasonCode = !endpointsSurvived ? 'MECHANISM_SUPPORT_ENDPOINT_WITHHELD'
      : !supported ? 'NO_SUPPORTED_MECHANISM_RELATIONSHIP'
        : relationshipConflicted ? 'RELATIONSHIP_CONFLICT_RETAINED_OUTSIDE_FUSION'
          : !framingOperative ? 'MECHANISM_SUPPORT_NON_OPERATIVE'
            : !traceValid ? 'MECHANISM_SUPPORT_INVALID_TRACE'
              : 'DOMAIN_RELATIONSHIP_RETAINED_WITH_MECHANISM_SUPPORT';
    diagnostics.unmappedRelationships.push({ canonicalRelationshipId: relationship.canonicalRelationshipId, reasonCode });
    if (relationshipConflicted) diagnostics.conflictWarnings.push(`RELATIONSHIP_CONFLICT:${relationship.canonicalRelationshipId}`);
    if (eligibleForMechanismSupport && raw && span && framing) mechanismSupport.push({
      relationshipType: relationship.type,
      constituentEvidenceIds: endpointClaims.flat().map((claim) => `event:${claim.id}`),
      sourceSpan: { field: span.field, start: span.originalStart, end: span.originalEnd },
      sourceOccurrence: raw.occurrence as number,
      explicitness: raw.explicitness,
      framingOperative: true,
      conflictState: 'none',
      origin: 'deterministic_rule', reliability: 'high', extractionRelationshipIds: [...relationship.sourceRelationshipIds],
    });
  }
  if (conflictingRelationshipIds.size) uncertainty.push(makeUncertainty('handoff:relationship-conflict', 'evidence_conflict', 'high', 'EXTRACTION_RELATIONSHIP_CONFLICT'));

  for (const group of diagnostics.compositeGroups) {
    const constituentIds = new Set(group.constituentCanonicalEventIds.map((id) => `extraction-v2:${id}`));
    const constituentClaims = claims.filter((claim) => constituentIds.has(claim.id));
    group.mappedClaimIds = constituentClaims.map((claim) => claim.id);
    if (constituentClaims.length < 2) continue;
    group.authorityConsequence = 'COMPOSITE_AUTHORITY_CONSTRAINED';
    const claimIds = constituentClaims.map((claim) => claim.id);
    for (const claim of constituentClaims) {
      // Composite constituents remain distinct events, but shared occurrence
      // provenance does not establish independently authoritative evidence.
      claim.provenance.independence = 'undetermined';
      claim.provenance.relatedEvidenceIds = claimIds.filter((id) => id !== claim.id);
      diagnostics.authorityWarnings.push(`COMPOSITE_AUTHORITY_CONSTRAINED:${claim.id}`);
    }
  }

  observability?.extractorUncertainty.forEach((item, index) => {
    const mapped = mapExtractorUncertainty(item, index);
    if (mapped) uncertainty.push(mapped); else diagnostics.unmappedUncertainty.push({ type: item.type, reasonCode: item.reasonCode });
  });
  if (observability && observability.extractionCoverage !== 'complete') {
    diagnostics.unmappedUncertainty.push({ type: 'coverage', reasonCode: `EXTRACTION_COVERAGE_${observability.extractionCoverage.toUpperCase()}` });
    const hasMaterialSurface = graph.events.some((event) => isMaterialEvent(event, sourceEvents(graph, event)))
      || observability.extractorUncertainty.some((item) => item.materiality !== 'low' && ['recipient_resolution', 'relationship', 'framing_scope'].includes(item.type));
    if (hasMaterialSurface) {
      const reasonCode = `EXTRACTION_MATERIAL_COVERAGE_${observability.extractionCoverage.toUpperCase()}`;
      diagnostics.materialLimitations.push({ category: 'material_policy_input_unavailable', reasonCode, relatedCanonicalEventIds: [] });
      materialReviewUncertainty.push(makeUncertainty('handoff:coverage:material', 'extraction_coverage', 'high', reasonCode));
    }
  }
  return { claims, uncertainty, materialReviewUncertainty, mechanismSupport, diagnostics };
}
