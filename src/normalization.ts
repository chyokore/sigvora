import type { AnalyzeInput, NormalizedInput } from './types.js';

const LEET_MAP: Readonly<Record<string, string>> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's' };
const deobfuscate = (value: string): string => value.replace(/[013457@$]/g, (character) => LEET_MAP[character] ?? character);
const clean = (value: string | undefined): string => value
  ?.normalize('NFKC')
  .replace(/[\u200B-\u200D\uFEFF]/g, '')
  .replace(/[‐‑‒–—]/g, '-')
  .replace(/([!?.,])\1{2,}/g, '$1$1')
  .replace(/\s+/g, ' ')
  .trim() ?? '';

export function normalizeInput(input: AnalyzeInput): NormalizedInput {
  const content = clean(input.content);
  const url = clean(input.url).toLowerCase();
  const context = clean(input.context);
  const lower = [content, url, context].filter(Boolean).join(' ').toLowerCase();
  return { content, url, context, text: deobfuscate(lower) };
}
