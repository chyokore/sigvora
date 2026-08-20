import { originalSpanToNormalized } from './source.js';
import type { LossAwareSource } from './source.js';
import type { SegmentKind, StructuralSegment } from './types.js';

export function makeSegment(source: LossAwareSource, kind: SegmentKind, index: number, originalStart: number, originalEnd: number, parentId?: string, quotationDepth = 0, url?: StructuralSegment['url']): StructuralSegment | null {
  const mapped = originalSpanToNormalized(source, originalStart, originalEnd);
  if (!mapped) return null;
  const id = kind === 'field' ? `field:${source.field}` : `segment:${source.field}:${kind}:${index}`;
  return {
    id, kind, field: source.field, ...(parentId ? { parentId } : {}), originalStart, originalEnd,
    normalizedStart: mapped.start, normalizedEnd: mapped.end,
    originalText: source.original.slice(originalStart, originalEnd), normalizedText: source.normalized.slice(mapped.start, mapped.end),
    quoted: quotationDepth > 0 || kind === 'quoted_region' || kind === 'markdown_blockquote', quotationDepth,
    ...(url ? { url } : {}),
  };
}

export const segmentOriginalText = (source: LossAwareSource, segment: StructuralSegment): string => source.original.slice(segment.originalStart, segment.originalEnd);
