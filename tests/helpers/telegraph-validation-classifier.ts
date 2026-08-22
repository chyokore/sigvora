import { telegraphHttpResponseSchema } from '../../src/telegraph/http.js';

export type TelegraphSanitizationClassification =
  | 'SAFE'
  | 'INVALID_JSON'
  | 'INVALID_SCHEMA'
  | 'FORBIDDEN_VALUE'
  | 'FORBIDDEN_KEY'
  | 'CLASSIFIER_ERROR';

export type TelegraphSanitizationViolationCategory =
  | 'submitted_content'
  | 'submitted_url'
  | 'submitted_context'
  | 'synthetic_secret'
  | 'forbidden_key'
  | 'windows_path'
  | 'unix_path'
  | 'file_url'
  | 'node_modules_path'
  | 'stack_frame'
  | 'source_location'
  | 'parser_internal'
  | 'environment_dump'
  | 'policy_hash'
  | 'response_schema'
  | 'classifier_internal';

export interface TelegraphSanitizationViolation {
  category: TelegraphSanitizationViolationCategory;
  location: 'key' | 'value' | 'schema' | 'classifier';
  count: number;
}

export interface TelegraphSanitizationResult {
  classification: TelegraphSanitizationClassification;
  violations: TelegraphSanitizationViolation[];
}

export interface TelegraphSubmittedMarkers {
  contentMarkers?: readonly string[];
  urlMarkers?: readonly string[];
  contextMarkers?: readonly string[];
  secretMarkers?: readonly string[];
}

const SYNTHETIC_MARKER = /^TEST_[A-Z0-9_]{12,}$/;
const MAX_VIOLATIONS = 32;
const forbiddenKeys = new Set([
  'rawContent', 'rawUrl', 'rawContext', 'evidenceGraph', 'canonicalEventId', 'evidenceId',
  'internalEvidenceId', 'mechanismId', 'graphNodeId', 'provenanceGraph', 'holdoutId',
  'benchmarkCaseId', 'providerConfig', 'openaiApiKey',
]);

const valuePatterns: ReadonlyArray<readonly [TelegraphSanitizationViolationCategory, RegExp]> = [
  ['windows_path', /(?:^|\s)[A-Za-z]:\\(?:Users|workspace|srv|app|node_modules)\\/i],
  ['unix_path', /(?:^|\s)\/(?:home|Users|workspace|srv|app|node_modules)\//i],
  ['file_url', /\bfile:\/\/\/?[^\s"'<>]+/i],
  ['node_modules_path', /(?:^|[\\/])node_modules[\\/]/i],
  ['stack_frame', /(?:^|\n)\s*at\s+(?:async\s+)?[^\n]+/i],
  ['source_location', /(?:[A-Za-z]:\\|\/(?:home|Users|workspace|srv|app)\/)[^\r\n:]+(?:[\\/][^\r\n:]+)*:\d+:\d+/i],
  ['parser_internal', /\b(?:SyntaxError|ZodError|Unexpected token|JSON\.parse|unrecognized_keys)\b/i],
  ['environment_dump', /(?:^|\s)(?:PATH|HOME|USERPROFILE|OPENAI_API_KEY)=/i],
  ['policy_hash', /\b[a-f0-9]{64}\b/i],
];

export function classifyTelegraphResponseSanitization(
  rawBody: string,
  markers: TelegraphSubmittedMarkers = {},
): TelegraphSanitizationResult {
  try {
    const markerEntries = normalizeMarkers(markers);
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody) as unknown;
    } catch (error) {
      if (error instanceof SyntaxError) return closed('INVALID_JSON', []);
      return classifierError();
    }

    if (!telegraphHttpResponseSchema.safeParse(parsed).success) {
      return closed('INVALID_SCHEMA', [{ category: 'response_schema', location: 'schema', count: 1 }]);
    }

    const counts = new Map<string, TelegraphSanitizationViolation>();
    inspect(parsed, markerEntries, counts);
    const violations = [...counts.values()]
      .sort((left, right) => `${left.category}:${left.location}`.localeCompare(`${right.category}:${right.location}`))
      .slice(0, MAX_VIOLATIONS);
    if (violations.some((violation) => violation.category === 'forbidden_key')) return closed('FORBIDDEN_KEY', violations);
    return closed(violations.length === 0 ? 'SAFE' : 'FORBIDDEN_VALUE', violations);
  } catch {
    return classifierError();
  }
}

function normalizeMarkers(markers: TelegraphSubmittedMarkers): ReadonlyArray<readonly [TelegraphSanitizationViolationCategory, string]> {
  const groups: ReadonlyArray<readonly [TelegraphSanitizationViolationCategory, readonly string[] | undefined]> = [
    ['submitted_content', markers.contentMarkers],
    ['submitted_url', markers.urlMarkers],
    ['submitted_context', markers.contextMarkers],
    ['synthetic_secret', markers.secretMarkers],
  ];
  const entries: Array<readonly [TelegraphSanitizationViolationCategory, string]> = [];
  for (const [category, values] of groups) {
    for (const marker of values ?? []) {
      if (!SYNTHETIC_MARKER.test(marker)) throw new Error('invalid synthetic marker');
      entries.push([category, marker]);
    }
  }
  return entries.sort(([leftCategory, left], [rightCategory, right]) => `${leftCategory}:${left}`.localeCompare(`${rightCategory}:${right}`));
}

function inspect(
  value: unknown,
  markers: ReadonlyArray<readonly [TelegraphSanitizationViolationCategory, string]>,
  counts: Map<string, TelegraphSanitizationViolation>,
): void {
  if (typeof value === 'string') {
    for (const [category, marker] of markers) add(counts, category, 'value', occurrences(value, marker));
    for (const [category, pattern] of valuePatterns) add(counts, category, 'value', pattern.test(value) ? 1 : 0);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) inspect(item, markers, counts);
    return;
  }
  if (value === null || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (forbiddenKeys.has(key)) add(counts, 'forbidden_key', 'key', 1);
    inspect(child, markers, counts);
  }
}

function occurrences(value: string, marker: string): number {
  let count = 0;
  for (let index = 0; (index = value.indexOf(marker, index)) !== -1; index += marker.length) count += 1;
  return count;
}

function add(
  counts: Map<string, TelegraphSanitizationViolation>,
  category: TelegraphSanitizationViolationCategory,
  location: TelegraphSanitizationViolation['location'],
  count: number,
): void {
  if (count === 0) return;
  const key = `${category}:${location}`;
  const existing = counts.get(key);
  counts.set(key, { category, location, count: Math.min(999, (existing?.count ?? 0) + count) });
}

function closed(classification: TelegraphSanitizationClassification, violations: TelegraphSanitizationViolation[]): TelegraphSanitizationResult {
  return { classification, violations };
}

function classifierError(): TelegraphSanitizationResult {
  return closed('CLASSIFIER_ERROR', [{ category: 'classifier_internal', location: 'classifier', count: 1 }]);
}
