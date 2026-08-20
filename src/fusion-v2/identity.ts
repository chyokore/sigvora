import type { EvidenceAnchor, EvidenceIdentity, EvidenceRelationshipType } from './evidence.js';
import { familyContains } from './taxonomy.js';

const normalized = (value: string | undefined): string | undefined => value?.trim().toLowerCase().replace(/\s+/g, ' ');
const differs = (left: string | undefined, right: string | undefined): boolean => left !== undefined && right !== undefined && normalized(left) !== normalized(right);
const anchorTokens = (value: string | undefined): Set<string> => new Set((normalized(value) ?? '').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((token) => token.length > 2));

function anchorsSemanticallyOverlap(left: EvidenceAnchor | undefined, right: EvidenceAnchor | undefined): boolean {
  if (!left?.text || !right?.text) return false;
  const leftTokens = anchorTokens(left.text);
  const rightTokens = anchorTokens(right.text);
  if (!leftTokens.size || !rightTokens.size) return false;
  const shared = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  return shared / Math.min(leftTokens.size, rightTokens.size) >= 0.6;
}

function anchorRelation(left: EvidenceAnchor | undefined, right: EvidenceAnchor | undefined): 'same' | 'different' | 'unknown' {
  if (!left || !right) return 'unknown';
  const positionedLeft = left.start !== undefined || left.end !== undefined || left.occurrence !== undefined;
  const positionedRight = right.start !== undefined || right.end !== undefined || right.occurrence !== undefined;
  if (positionedLeft && positionedRight) {
    if (left.occurrence !== undefined && right.occurrence !== undefined && left.occurrence !== right.occurrence) return 'different';
    if (left.start !== undefined && right.start !== undefined) return left.start === right.start ? 'same' : 'different';
    if (left.end !== undefined && right.end !== undefined && left.end === right.end) return 'same';
    return 'unknown';
  }
  if (left.text !== undefined && right.text !== undefined) return normalized(left.text) === normalized(right.text) ? 'same' : 'unknown';
  return 'unknown';
}

export function compareEvidenceIdentity(left: EvidenceIdentity, right: EvidenceIdentity): EvidenceRelationshipType {
  if (left.source.field !== right.source.field) return 'independent';
  if (differs(left.source.location, right.source.location)) return 'independent';
  if (differs(left.target, right.target) || differs(left.action, right.action) || differs(left.mechanism, right.mechanism) || differs(left.actorRole, right.actorRole)) return 'independent';

  const anchor = anchorRelation(left.anchor, right.anchor);
  if (anchor === 'different') return 'independent';

  if (left.family === right.family) {
    const hasComparableIdentity = [left.action, left.target, left.mechanism, left.actorRole].some((value) => value !== undefined)
      && [right.action, right.target, right.mechanism, right.actorRole].some((value) => value !== undefined);
    if (anchor === 'same' || hasComparableIdentity || anchorsSemanticallyOverlap(left.anchor, right.anchor)) return 'duplicate';
    return 'undetermined';
  }

  if (familyContains(left.family, right.family) || familyContains(right.family, left.family)) {
    return 'containment';
  }
  return 'independent';
}
