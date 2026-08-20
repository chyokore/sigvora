import type { ExtractionSourceField } from './types.js';

export interface OffsetRange { start: number; end: number }
export interface LossAwareSource {
  field: ExtractionSourceField;
  original: string;
  normalized: string;
  normalizedToOriginal: OffsetRange[];
  originalToNormalized: Array<OffsetRange | null>;
}

export interface ExtractionSourceInput { content?: string; url?: string; context?: string; metadata?: string }

export function normalizedSpanToOriginal(source: LossAwareSource, start: number, end: number): OffsetRange {
  if (start < 0 || end < start || end > source.normalized.length) throw new RangeError('Invalid normalized span');
  if (start === end) {
    const boundary = start === source.normalized.length ? source.original.length : source.normalizedToOriginal[start]?.start ?? 0;
    return { start: boundary, end: boundary };
  }
  const first = source.normalizedToOriginal[start];
  const last = source.normalizedToOriginal[end - 1];
  if (!first || !last) throw new RangeError('Normalized span has no original mapping');
  return { start: first.start, end: last.end };
}

export function originalSpanToNormalized(source: LossAwareSource, start: number, end: number): OffsetRange | null {
  if (start < 0 || end < start || end > source.original.length) throw new RangeError('Invalid original span');
  if (start === end) return { start: 0, end: 0 };
  const mappings = source.originalToNormalized.slice(start, end).filter((item): item is OffsetRange => item !== null);
  if (!mappings.length) return null;
  return { start: Math.min(...mappings.map((item) => item.start)), end: Math.max(...mappings.map((item) => item.end)) };
}

export const originalTextForNormalizedSpan = (source: LossAwareSource, start: number, end: number): string => {
  const mapped = normalizedSpanToOriginal(source, start, end);
  return source.original.slice(mapped.start, mapped.end);
};
