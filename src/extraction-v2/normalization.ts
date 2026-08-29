import type { ExtractionSourceInput, LossAwareSource, OffsetRange } from './source.js';
import type { ExtractionSourceField } from './types.js';

const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/u;
const DASHES = /[\u2010-\u2015]/gu;
const SINGLE_QUOTES = /[\u2018\u2019]/gu;
const DOUBLE_QUOTES = /[\u201C\u201D]/gu;
const LEET: Readonly<Record<string, string>> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's' };

interface Unit { text: string; originalStart: number; originalEnd: number }

function originalUnits(original: string): Unit[] {
  const units: Unit[] = [];
  let offset = 0;
  for (const character of original) {
    const end = offset + character.length;
    const previous = units.at(-1);
    if (previous && /^\p{M}+$/u.test(character)) {
      previous.text += character;
      previous.originalEnd = end;
    } else units.push({ text: character, originalStart: offset, originalEnd: end });
    offset = end;
  }
  return units;
}

function leetspeakIndexes(original: string): Set<number> {
  const indexes = new Set<number>();
  const urlSpans = [...original.matchAll(/\bhttps?:\/\/[^\s<>"']+|\bwww\.[^\s<>"']+/gi)].map((match) => ({ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length }));
  for (const match of original.matchAll(/[A-Za-z0-9@$]+/g)) {
    const start = match.index ?? 0;
    const token = match[0];
    const end = start + token.length;
    const letterCount = token.match(/[A-Za-z]/g)?.length ?? 0;
    if (letterCount < 2 || !/^[A-Za-z].*[A-Za-z]$/.test(token) || !/[013457@$]/.test(token)) continue;
    if (original[end] === '%' || urlSpans.some((span) => span.start <= start && span.end >= end)) continue;
    for (let index = start; index < end; index += 1) indexes.add(index);
  }
  return indexes;
}

function normalizedUnit(unit: Unit, lowerCase: boolean, leetspeak: boolean): string {
  if (ZERO_WIDTH.test(unit.text)) return '';
  let value = unit.text.normalize('NFKC').replace(DASHES, '-').replace(SINGLE_QUOTES, "'").replace(DOUBLE_QUOTES, '"');
  if (lowerCase) value = value.toLowerCase();
  if (leetspeak) value = value.replace(/[013457@$]/g, (character) => LEET[character] ?? character);
  return value;
}

export function createLossAwareSource(field: ExtractionSourceField, original: string, options: { lowerCase?: boolean; conservativeLeetspeak?: boolean } = {}): LossAwareSource {
  const lowerCase = options.lowerCase ?? true;
  const leetIndexes = options.conservativeLeetspeak ?? true ? leetspeakIndexes(original) : new Set<number>();
  const pieces: Unit[] = [];
  for (const unit of originalUnits(original)) {
    const transformed = normalizedUnit(unit, lowerCase, leetIndexes.has(unit.originalStart));
    if (!transformed) continue;
    pieces.push({ ...unit, text: transformed });
  }

  const collapsed: Unit[] = [];
  for (const piece of pieces) {
    if (/^\s+$/u.test(piece.text)) {
      const previous = collapsed.at(-1);
      if (previous?.text === ' ') previous.originalEnd = piece.originalEnd;
      else collapsed.push({ ...piece, text: ' ' });
    } else collapsed.push(piece);
  }
  while (collapsed[0]?.text === ' ') collapsed.shift();
  while (collapsed.at(-1)?.text === ' ') collapsed.pop();

  const normalizedToOriginal: OffsetRange[] = [];
  let normalized = '';
  for (const piece of collapsed) {
    normalized += piece.text;
    for (let index = 0; index < piece.text.length; index += 1) normalizedToOriginal.push({ start: piece.originalStart, end: piece.originalEnd });
  }
  const originalToNormalized: Array<OffsetRange | null> = Array.from({ length: original.length }, () => null);
  normalizedToOriginal.forEach((range, index) => {
    for (let originalIndex = range.start; originalIndex < range.end; originalIndex += 1) {
      const current = originalToNormalized[originalIndex];
      originalToNormalized[originalIndex] = current ? { start: Math.min(current.start, index), end: Math.max(current.end, index + 1) } : { start: index, end: index + 1 };
    }
  });
  return { field, original, normalized, normalizedToOriginal, originalToNormalized };
}

export function createExtractionSources(input: ExtractionSourceInput, options: { lowerCase?: boolean; conservativeLeetspeak?: boolean } = {}): LossAwareSource[] {
  return (['content', 'url', 'context', 'metadata'] as const).flatMap((field) => input[field] === undefined ? [] : [createLossAwareSource(field, input[field] ?? '', options)]);
}
