import { makeSegment } from './segments.js';
import type { LossAwareSource } from './source.js';
import type { SegmentKind, StructuralSegment } from './types.js';

interface Span { start: number; end: number; depth?: number }

function matches(text: string, pattern: RegExp, group = 0): Span[] {
  return [...text.matchAll(pattern)].flatMap((match) => {
    const value = match[group];
    if (value === undefined || match.index === undefined) return [];
    const relative = group === 0 ? 0 : match[0].indexOf(value);
    const start = match.index + Math.max(relative, 0);
    return [{ start, end: start + value.length }];
  });
}

function quotedSpans(text: string): Span[] {
  const opening: Readonly<Record<string, string>> = { '"': '"', "'": "'", '\u201c': '\u201d', '\u2018': '\u2019' };
  const stack: Array<{ character: string; expected: string; start: number; depth: number }> = [];
  const spans: Span[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? '';
    const top = stack.at(-1);
    if (top && character === top.expected) {
      stack.pop();
      spans.push({ start: top.start, end: index + 1, depth: top.depth });
      continue;
    }
    const expected = opening[character];
    if (!expected) continue;
    if ((character === '"' || character === "'") && /[A-Za-z0-9]/.test(text[index - 1] ?? '') && /[A-Za-z0-9]/.test(text[index + 1] ?? '')) continue;
    stack.push({ character, expected, start: index, depth: stack.length + 1 });
  }
  return spans.sort((left, right) => left.start - right.start || right.end - left.end);
}

function balancedRegions(text: string): Span[] {
  const regions: Span[] = [];
  const stack: Array<{ start: number; opener: string }> = [];
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? '';
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') { quoted = true; continue; }
    if (character === '{' || character === '[') stack.push({ start: index, opener: character });
    if (character === '}' || character === ']') {
      const top = stack.at(-1);
      if (top && ((top.opener === '{' && character === '}') || (top.opener === '[' && character === ']'))) {
        stack.pop();
        if (stack.length === 0) regions.push({ start: top.start, end: index + 1 });
      }
    }
  }
  return regions;
}

function parseUrl(raw: string): StructuralSegment['url'] {
  try {
    const parsed = new URL(raw);
    return { raw, scheme: parsed.protocol.slice(0, -1), hostname: parsed.hostname, path: parsed.pathname, query: parsed.search.slice(1), fragment: parsed.hash.slice(1), valid: true };
  } catch {
    return { raw, valid: false };
  }
}

export function segmentSource(source: LossAwareSource): StructuralSegment[] {
  const parentId = `field:${source.field}`;
  const segments: StructuralSegment[] = [];
  const counters = new Map<SegmentKind, number>();
  const add = (kind: SegmentKind, span: Span, parent = parentId, url?: StructuralSegment['url']): void => {
    const index = counters.get(kind) ?? 0;
    counters.set(kind, index + 1);
    const segment = makeSegment(source, kind, index, span.start, span.end, parent, span.depth ?? 0, url);
    if (segment) segments.push(segment);
  };

  const urlSpans = matches(source.original, /\bhttps?:\/\/[^\s<>"']+|\bwww\.[^\s<>"']+/gi);
  const insideUrl = (span: Span): boolean => urlSpans.some((url) => url.start <= span.start && url.end >= span.end);
  const field = makeSegment(source, 'field', 0, 0, source.original.length);
  if (field) segments.push(field);
  matches(source.original, /(?:^|\r?\n)[ \t]*\S[\s\S]*?(?=\r?\n[ \t]*\r?\n|$)/gm).forEach((span) => add('paragraph', span));
  matches(source.original, /[^.!?\r\n]+(?:[.!?]+|$)/gm).filter((span) => !insideUrl(span)).forEach((span) => add('sentence', span));
  matches(source.original, /[^,;:\r\n]+(?:[,;:]|$)/gm).filter((span) => !insideUrl(span)).forEach((span) => add('clause', span));
  matches(source.original, /^(?:[ \t]*>[ \t]?.*(?:\r?\n|$))+/gm).forEach((span) => add('markdown_blockquote', { ...span, depth: 1 }));
  matches(source.original, /```[^\r\n]*\r?\n[\s\S]*?(?:```|$)/g).forEach((span) => add('fenced_code', span));
  matches(source.original, /`[^`\r\n]+`/g).forEach((span) => add('inline_code', span));
  balancedRegions(source.original).forEach((span) => add('json_region', span));
  matches(source.original, /<([A-Za-z][\w:-]*)\b[^>]*>[\s\S]*?<\/\1\s*>|<[^>]+>/g).forEach((span) => add('html_region', span));
  urlSpans.forEach((span) => add('url', span, parentId, parseUrl(source.original.slice(span.start, span.end))));
  const quotes = quotedSpans(source.original);
  quotes.forEach((span) => {
    const parentQuote = quotes.filter((candidate) => candidate !== span && candidate.start < span.start && candidate.end > span.end)
      .sort((left, right) => (left.end - left.start) - (right.end - right.start))[0];
    const parent = parentQuote ? `segment:${source.field}:quoted_region:${quotes.indexOf(parentQuote)}` : parentId;
    add('quoted_region', span, parent);
  });
  return segments.sort((left, right) => left.originalStart - right.originalStart || left.originalEnd - right.originalEnd || left.id.localeCompare(right.id));
}

export const segmentSources = (sources: readonly LossAwareSource[]): StructuralSegment[] => sources.flatMap(segmentSource);
