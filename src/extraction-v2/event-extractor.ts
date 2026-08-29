import { analyzeDeterministicFraming } from './framing.js';
import { analyzeConcepts, type ConceptAnnotation } from './concepts.js';
import { createExtractionSources } from './normalization.js';
import type { ExtractionSourceInput, LossAwareSource } from './source.js';
import type { CanonicalEvidenceFamily } from '../fusion-v2/taxonomy.js';
import type { DeterministicFramingResult, ExtractedEvidenceEvent, ExtractedRelationship, ExtractionFraming, StructuralSegment } from './types.js';

export interface DeterministicEventExtractionResult {
  framing: DeterministicFramingResult;
  events: ExtractedEvidenceEvent[];
  relationships: ExtractedRelationship[];
}

const CREDENTIAL = /\b(seed phrase|(?:twelve\s+)?seed words|recovery (?:phrase|words)|backup phrase|mnemonic phrase|private key|password|passcode|pin|otp|one[- ]time password|authentication code|verification code|login code|recovery code|authentication token|session token|session secret|api key)\b/gi;
const CREDENTIAL_ACTION = /\b(request|requests|requested|require|requires|required|ask|asks|asked|send|share|tell|reply(?:\s+with)?|needs|enter|reveal|provide|submit|confirm|disclose|give|upload|input|type|typing|paste)\b/gi;
const CREDENTIAL_BEFORE_ACTION = /\b(seed phrase|recovery (?:phrase|words)|mnemonic phrase|private key|password|passcode|pin|otp|one[- ]time password|authentication code|verification code|recovery code|authentication token|session token|session secret|api key)\b.{0,24}\b(?:is|are)\s+(required|needed|requested)\b/gi;
const PAYMENT_ACTION = /\b(pay|send|transfer|deposit|wire|remit|purchase|buy)\b/gi;
const PAYMENT_RECIPIENT_ONLY = /\b(pay|send|wire|transfer)\s+(?:a |the )?(recruiter|vendor|employer|company|agent)\b/gi;
const PAYMENT_OBJECT = /(?:\$\s?\d+(?:,\d{3})*(?:\.\d+)?|\b\d+(?:\.\d+)?\s?(?:eth|btc|bitcoin|usdt|usd|dollars?|crypto)\b|\b(?:(?:processing|clearance|activation|release|handling|unlock|verification|onboarding|licensing|visa|shipping) (?:fee|charge)|money|funds?|fee|tax|deposit|invoice amount|payment|bitcoin|btc|eth|crypto|gift cards?|prepaid voucher|voucher|money order|laptop|equipment)\b|0x[a-fA-F0-9]{6,})/i;
// Decimal punctuation may be segmented as a sentence boundary upstream. Keep this
// deliberately narrow source-level fallback rather than broadening all payments.
const DECIMAL_CRYPTO_TRANSFER = /\b(send|transfer|deposit|pay)\s+(\d+\.\d+\s?(?:eth|btc|bitcoin|usdt|usd))\b/gi;
const RETURN = /\b(?:guarantee(?:s|d)?\s+(?:an?\s+)?(?:(?:\d+(?:\.\d+)?\s*(?:%|percent)\s+)?(?:(?:(?:daily|weekly|monthly|annual|yearly)\s+)?(?:return|profit)|doubling))|(?:return|profit)\s+is\s+guaranteed|risk[- ]free\s+profit|double your (?:money|investment|crypto)(?: in \d+ (?:hours?|days?))?|fixed \d+(?:\.\d+)?% return)\b/gi;
const HIGH_RISK_WIRE = /\b(?:confidential\s+)?wire transfer\b[\s\S]{0,100}?\b(?:do not verify with anyone else|don't verify with anyone else|send it immediately|keep (?:this|the transaction) confidential)\b/gi;
const HIGH_RISK_CUSTOMS_PAYMENT = /\bpay\s+(?:the\s+)?customs charge\b[\s\S]{0,100}?\b(?:to (?:my|a|this|the) personal account|immediately|today\s+or\b[\s\S]{0,40}\b(?:destroyed|cancelled|canceled|seized))\b/gi;
const ROLE = /\b(?:i am from|i'm from|this is|i am|i'm|i'm contacting you from|this is support from)\s+([A-Za-z0-9][A-Za-z0-9 ._-]{0,55}?(?:support|bank|recruiter|employer|representative|agent|exchange|wallet provider|government agency|tax authority|police|law enforcement|executive|ceo|vendor|payment processor))\b|\b((?:microsoft|binance|wallet|bank|acme exchange|customer) support|ceo) here\b/gi;
const REMOTE = /\b(install|give|grant|allow|start|connect|share)\b.{0,35}\b(anydesk|teamviewer|remote desktop|remote access|remote control|screen control|screen sharing|remote support session)\b/gi;
const WALLET = /\b(approve|sign|grant|revoke)\b.{0,35}?\b(token spending|approval transaction|unlimited spending|allowance|transaction|message|wallet authorization|wallet approval|approval)\b/gi;
const PREREQUISITE = /\b(pay|send|transfer|deposit|purchase|buy|complete)\b([\s\S]{0,65}?)\b(?:before|to)\s+(receiv(?:e|ing)|start(?:ing)?|unlock|withdraw(?:ing)?|claim|reserve|secure|activate)\b([\s\S]{0,45}?)(?=[.!?;]|$)/gi;
const BENEFIT = /\b(?:you (?:won|received)|your|an?|the)\s+(?:(?:\$\s?\d+(?:,\d{3})*\s+)?(?:prize|giveaway|airdrop(?: reward)?|grant|inheritance|refund|compensation|recovery|reward|bonus|withdrawal|payout))\b(?:\s+(?:is|has been)\s+(?:ready|pending|available|released))?/gi;
const EMPLOYMENT = /\b(?:job offer|position offered|role available|employment (?:starts|activation|reservation)|onboarding|training requirement|equipment requirement|background check|licensing requirement|certification requirement|relocation requirement|visa processing|receive (?:the )?contract|start(?:ing)? the job)\b/gi;
const CONTROL = /\b(?:our company vendor|recruiter-controlled vendor|employer-approved seller|purchase directly from us|send payment to (?:the )?recruiter|company-affiliated training provider|employer reimburses|any retailer may be used|independent provider|vendor is optional|certification is independently administered)\b/gi;
const PRESSURE = /\b(?:invest now|act today|limited (?:slots|places(?: remaining)?)|offer expires|deposit immediately|(?:pay|send|transfer|wire|remit)\s+(?:money|funds?|payment|crypto|bitcoin|btc|eth|usdt|usd|\$\s?\d+(?:\.\d+)?)\s+immediately|don't miss out|do not miss out|final chance|join before closing|fund(?:ing)? (?:now|immediately|today))\b/gi;
const SECRECY = /\b(?:don't tell anyone|do not tell anyone|keep this confidential|do not contact the bank|ignore warnings|don't verify this elsewhere|do not verify this elsewhere|bypass verification|don't speak to your family|do not speak to your family|do not call official support|keep this transaction secret)\b/gi;
const AFFIRMATIVE_CONTEXT = /\b(?:use only the official website|contact support through the official app|verify the domain manually|payments are never requested over chat|staff will never ask for your password|employers do not charge applicants|applicants are never charged|no upfront payment is required|there is no fee to receive the prize|refunds do not require payment|we will never ask for your seed phrase|support will (?:not|never) ask for (?:your )?(?:password|otp)|use any retailer|costs are reimbursed|certification is independently administered)\b/gi;
const STANDARD_PROCESS = /\b(?:refunds? (?:are )?return(?:ed)? to the original payment method|refund to (?:the )?(?:card|bank|original payment method)|employer reimbursement|employer reimburses equipment|verified kyc process|documented licensing requirement|independent certification|official support ticket process|employee chooses (?:the )?retailer|ordinary invoice payment to (?:an? )?established account|finance team will pay the ordinary invoice after approval)\b/gi;
const EDUCATIONAL_CONTEXT = /\b(?:educational example|example scam message|for training(?: purposes)?|hypothetical example)\b/gi;
const STANDARD_LOGIN_PROCESS = /\b(?:(?:use|open|navigate to) (?:the )?(?:official (?:company|service) )?(?:account settings page|login page|website|site)[\s\S]{0,80}(?:sign in|enter your password)[\s\S]{0,60}(?:standard (?:sign-in|login) (?:form|flow))|open (?:the )?account settings from the app[\s\S]{0,80}sign in through (?:the )?standard login flow|navigate directly to (?:the )?service's official website rather than following links sent in messages)\b/gi;
const STANDARD_LOGIN_DISQUALIFIER = /\b(?:(?:this|these)\s+(?:official\s+|secure\s+|verified\s+|trusted\s+|legitimate\s+)*(?:link|portal)|(?:recovery|seed) phrase|private key|send|share|provide|submit\s+(?:your\s+)?(?:otp|one[- ]time password)|support portal|immediately|right now|account suspension|avoid suspension|payment|funds?)\b/i;
const CONTROL_RELATION = /\b((?:our )?company|employer|recruiter)[- ](controlled|owned)\s+([a-z][a-z -]{0,35}?(?:vendor|provider|store|seller))\b/gi;
const REIMBURSEMENT_RELATION = /\b([a-z][a-z -]{0,35}?(?:expenses?|purchase|costs?))\s+(?:are|will be|is)\s+reimbursed by\s+(the company|the employer|company|employer)\b/gi;
const OPTIONAL_RELATION = /\b(vendor|certification|training|equipment purchase)\s+is\s+optional\s+for\s+(?:the )?(job|role|employment|process)\b/gi;
const INDEPENDENCE_RELATION = /\b(certification|background check|provider)\s+is\s+(?:independently administered and portable between|handled by an independent [a-z -]+ (?:and )?independent of|independent of)\s+(employers?|the employer|the recruiter|recruiter)\b/gi;
const PAYMENT_FOR_RELATION = /\b(pay|send|transfer|deposit|wire)\s+([^.!?;]{1,45}?)\s+for\s+(?:the )?(shipping|training|investment|licensing|visa processing|equipment|service)\b/gi;
const RECIPIENT_RELATION = /\b(pay|send|wire|transfer)\s+([^.!?;]{0,45}?)\s+to\s+(?:the )?(recruiter|licensing authority|company store|vendor|account\s+[a-z0-9-]+)\b/gi;
const SAME_SENTENCE_ATTRIBUTION = /\b(the recruiter|bank support|our ceo|the employer)\s+(?:asked me to|told me to|instructed [a-z]+ to|requires? applicants to)\s+(pay|send|enter|wire|buy|purchase)\b[^.!?;]*/gi;

function explicitPaymentObject(text: string): RegExpMatchArray | undefined {
  const matcher = new RegExp(PAYMENT_OBJECT.source, 'gi');
  return [...text.matchAll(matcher)].find((candidate) => (candidate.index ?? 0) > 0);
}

function explicitRecipient(text: string): string | undefined {
  if (/\b(?:send|give|provide|share)\s+me\b/i.test(text)) return 'me';
  return text.match(/\bto\s+(0x[a-fA-F0-9]{6,}|our new account|this address|me|us)\b/i)?.[1]?.toLowerCase();
}

function mappedOriginal(source: LossAwareSource, start: number, end: number): { start: number; end: number } {
  const first = source.normalizedToOriginal[start];
  const last = source.normalizedToOriginal[end - 1];
  return { start: first?.start ?? 0, end: last?.end ?? first?.end ?? 0 };
}

function owningSegment(segments: readonly StructuralSegment[], field: string, start: number, end: number): StructuralSegment {
  const candidates = segments.filter((segment) => segment.field === field && segment.originalStart <= start && segment.originalEnd >= end && ['quoted_region', 'markdown_blockquote', 'sentence', 'paragraph', 'field'].includes(segment.kind));
  const priority: Readonly<Record<string, number>> = { quoted_region: 0, markdown_blockquote: 1, sentence: 2, paragraph: 3, field: 4 };
  return candidates.sort((left, right) => (priority[left.kind] ?? 9) - (priority[right.kind] ?? 9) || (left.originalEnd - left.originalStart) - (right.originalEnd - right.originalStart))[0] as StructuralSegment;
}

function framingFor(result: DeterministicFramingResult, segment: StructuralSegment, start: number): { framing: ExtractionFraming; references: string[]; conditional: boolean } {
  const polarities = result.polarityFindings.filter((item) => item.segmentId === segment.id || (item.scopeOriginalStart <= start && item.scopeOriginalEnd > start));
  const polarity = polarities.find((item) => item.scopeOriginalStart <= start && item.scopeOriginalEnd > start)?.polarity ?? (polarities.length === 1 ? polarities[0]?.polarity : undefined) ?? 'undetermined';
  const contexts = [...result.warningFindings, ...result.educationalFindings, ...result.fictionalFindings, ...result.forwardedMessageFindings, ...result.assessmentFindings].filter((item) => item.targetSegmentIds.includes(segment.id));
  const speaker = result.speakerFindings.find((item) => item.quoteSegmentId === segment.id)?.speaker;
  const references = [...new Set([...polarities.flatMap((item) => item.negationMarkerIds), ...contexts.map((item) => item.id), ...(speaker ? [`speaker:${speaker}`] : [])])];
  const conditional = result.modalityFindings.some((item) => item.segmentId === segment.id && (item.type === 'conditional' || item.type === 'hypothetical'));
  return { framing: { polarity, quoted: segment.quoted, quotationDepth: segment.quotationDepth, ...(speaker ? { speaker } : {}), educational: contexts.some((item) => item.kind === 'educational'), fictional: contexts.some((item) => item.kind === 'fictional'), warning: contexts.some((item) => item.kind === 'warning'), forwardedAsEvidence: contexts.some((item) => item.kind === 'forwarded' || item.kind === 'assessment') }, references, conditional };
}

function sensitivity(type: ExtractedEvidenceEvent['primitiveType'], target: string): ExtractedEvidenceEvent['observedSeverity'] {
  if (type === 'credential' && /seed|recovery|mnemonic|private|password|otp|token|secret|api key|pin/.test(target)) return 'high';
  if (type === 'wallet_action' || type === 'payment' || type === 'remote_access') return 'high';
  return type === 'url_destination' || type === 'role_claim' ? 'low' : 'medium';
}

function isStandardLoginProcess(text: string): boolean {
  STANDARD_LOGIN_PROCESS.lastIndex = 0;
  const matches = STANDARD_LOGIN_PROCESS.test(text);
  STANDARD_LOGIN_PROCESS.lastIndex = 0;
  if (!matches) return false;
  const directNavigationAdvice = /navigate directly[\s\S]{0,80}rather than following links sent in messages/i.test(text);
  return directNavigationAdvice || !STANDARD_LOGIN_DISQUALIFIER.test(text);
}

function isWeakCredentialInquiry(text:string,actionStart:number,action:string):boolean {
  if(!/^(?:need|needs|required?|requires?|requests?|asks?|asked)$/i.test(action))return false;
  return /^\s+(?:whether|if)\b/i.test(text.slice(actionStart+action.length))||(/\?\s*$/u.test(text)&&/^\s*(?:do|does|did|can|could|should|would|is|are)\b/i.test(text));
}

function familyFor(type: NonNullable<ExtractedEvidenceEvent['primitiveType']>, text: string): CanonicalEvidenceFamily {
  if (type === 'credential') return 'credential_request';
  if (type === 'payment') return 'irreversible_payment';
  if (type === 'wallet_action') return 'wallet_approval';
  if (type === 'return_claim') return 'unrealistic_return';
  if (type === 'role_claim') return 'impersonation';
  if (type === 'remote_access') return 'remote_access';
  if (type === 'url_destination') return 'other';
  if (type === 'benefit' || type === 'pressure' || type === 'secrecy' || type === 'employment' || type === 'control' || type === 'affirmative_context' || type === 'standard_process' || type === 'educational_context') return 'other';
  if (/job|position|employment|start/.test(text)) return 'job_payment';
  if (/prize|reward|giveaway|claim/.test(text)) return 'prize_fee';
  return 'advance_payment';
}

export function extractDeterministicEvents(input: ExtractionSourceInput): DeterministicEventExtractionResult {
  const framing = analyzeDeterministicFraming(input);
  const sources = createExtractionSources(input, { conservativeLeetspeak: false });
  const concepts = analyzeConcepts(sources, framing.structuralSegments);
  const events: ExtractedEvidenceEvent[] = [];
  const relationships: ExtractedRelationship[] = [];
  const occurrences = new Map<string, number>();

  const emit = (source: LossAwareSource, primitiveType: NonNullable<ExtractedEvidenceEvent['primitiveType']>, normalizedStart: number, normalizedEnd: number, action: string, target: string, extras: Partial<Pick<ExtractedEvidenceEvent, 'recipient' | 'mechanism' | 'actor' | 'actorRole' | 'amount' | 'currencyOrAsset' | 'purpose' | 'representedBenefit' | 'proposedKind'>> = {}): ExtractedEvidenceEvent => {
    const original = mappedOriginal(source, normalizedStart, normalizedEnd);
    const segment = owningSegment(framing.structuralSegments, source.field, original.start, original.end);
    const localFraming = framingFor(framing, segment, original.start);
    const occurrenceKey = `${source.field}:${primitiveType}`;
    const occurrence = occurrences.get(occurrenceKey) ?? 0;
    occurrences.set(occurrenceKey, occurrence + 1);
    const extractionId = `event:${source.field}:${primitiveType}:${original.start}:${occurrence}`;
    const evidenceText = source.original.slice(original.start, original.end);
    const event: ExtractedEvidenceEvent = {
      extractionId, family: familyFor(primitiveType, segment.normalizedText), proposedKind: extras.proposedKind ?? 'OBSERVED_RISK_EVIDENCE', primitiveType,
      action, target, ...extras, occurrence,
      source: { field: source.field, segmentId: segment.id, originalStart: original.start, originalEnd: original.end, normalizedStart, normalizedEnd, evidenceText },
      eventBoundary: { segmentIds: [segment.id], boundaryText: segment.originalText, composite: false },
      observedSeverity: sensitivity(primitiveType, target), explicitness: 'explicit',
      extractor: { layer: 'deterministic', extractorId: `extraction-v2:${primitiveType}`, version: 'phase-5.2', extractionConfidence: 1 },
      framing: localFraming.framing, framingReferenceIds: localFraming.references, conditional: localFraming.conditional, relationshipCandidateIds: [],
    };
    events.push(event);
    return event;
  };

  const relationshipOccurrences = new Map<string, number>();
  const relate = (type: ExtractedRelationship['type'], subject: ExtractedEvidenceEvent, object: ExtractedEvidenceEvent, causalText: string, source?: LossAwareSource, normalizedStart?: number, normalizedEnd?: number, version = 'phase-5.3'): void => {
    if (subject.extractionId === object.extractionId) return;
    if (relationships.some((relationship) => relationship.type === type && relationship.subjectEventId === subject.extractionId && relationship.objectEventId === object.extractionId)) return;
    const key = `${type}:${subject.extractionId}:${object.extractionId}`;
    const occurrence = relationshipOccurrences.get(key) ?? 0;
    relationshipOccurrences.set(key, occurrence + 1);
    const relationshipId = `relationship:phase-5.3:${relationships.length}:${occurrence}`;
    const resolvedStart = normalizedStart ?? Math.min(subject.source.normalizedStart, object.source.normalizedStart);
    const resolvedEnd = normalizedEnd ?? Math.max(subject.source.normalizedEnd, object.source.normalizedEnd);
    const original = source ? mappedOriginal(source, resolvedStart, resolvedEnd) : { start: Math.min(subject.source.originalStart, object.source.originalStart), end: Math.max(subject.source.originalEnd, object.source.originalEnd) };
    const exactCausalText = source ? source.original.slice(original.start, original.end) : causalText;
    const relationshipSource = source ? { field: source.field, originalStart: original.start, originalEnd: original.end, normalizedStart: resolvedStart, normalizedEnd: resolvedEnd } : undefined;
    relationships.push({ relationshipId, type, subjectEventId: subject.extractionId, objectEventId: object.extractionId, evidenceSpanIds: [...new Set([subject.source.segmentId, object.source.segmentId])], causalText: exactCausalText, ...(relationshipSource ? { source: relationshipSource } : {}), framing: subject.framing, occurrence, origin: 'deterministic_rule', explicitness: 'explicit', extractionConfidence: 1, extractor: { extractorId: 'extraction-v2:relationship', version } });
    subject.relationshipCandidateIds.push(relationshipId);
    object.relationshipCandidateIds.push(relationshipId);
  };

  for (const source of sources) {
    const text = source.normalized;
    const sentences = framing.structuralSegments.filter((segment) => segment.field === source.field && segment.kind === 'sentence');
    for (const sentence of sentences) {
      const offset = sentence.normalizedStart;
      const local = source.normalized.slice(sentence.normalizedStart, sentence.normalizedEnd);
      const standardLogin = isStandardLoginProcess(local);
      const actions = [...local.matchAll(CREDENTIAL_ACTION)];
      for (const actionMatch of standardLogin ? [] : actions) {
        if (actionMatch.index === undefined) continue;
        if(isWeakCredentialInquiry(local,actionMatch.index,actionMatch[0]))continue;
        if (/^needs$/i.test(actionMatch[0])) {
          const prefix = local.slice(Math.max(0, actionMatch.index - 48), actionMatch.index + actionMatch[0].length);
          if (!/\b(?:technical|wallet|customer|account|official)?\s*(?:support|agent|representative|help desk)\s+needs$/i.test(prefix)) continue;
        }
        const nextAction = actions.find((candidate) => (candidate.index ?? 0) > (actionMatch.index ?? 0));
        const windowEnd = nextAction?.index ?? local.length;
        for (const credential of local.slice(actionMatch.index, windowEnd).matchAll(CREDENTIAL)) {
          if (credential.index === undefined) continue;
          const start = offset + actionMatch.index;
          const end = offset + actionMatch.index + credential.index + credential[0].length;
          const eventText = local.slice(actionMatch.index, actionMatch.index + credential.index + credential[0].length);
          if (/\b(?:not|never|without)\b/i.test(eventText.slice(actionMatch[0].length))) continue;
          const recipient = explicitRecipient(eventText);
          emit(source, 'credential', start, end, actionMatch[0].toLowerCase(), credential[0].toLowerCase(), { ...(recipient ? { recipient } : {}) });
          break;
        }
      }
      for (const match of local.matchAll(CREDENTIAL_BEFORE_ACTION)) {
        if (standardLogin) continue;
        if (match.index === undefined) continue;
        const start = offset + match.index;
        if (events.some((event) => event.source.field === source.field && event.primitiveType === 'credential' && event.source.normalizedStart <= start && event.source.normalizedEnd >= start + match[0].length)) continue;
        emit(source, 'credential', start, start + match[0].length, match[2]?.toLowerCase() ?? 'required', match[1]?.toLowerCase() ?? 'credential');
      }
      if (standardLogin) emit(source, 'standard_process', sentence.normalizedStart, sentence.normalizedEnd, 'state_process', 'standard login process', { proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' });

      const paymentActions = [...local.matchAll(PAYMENT_ACTION)];
      for (const actionMatch of paymentActions) {
        if (actionMatch.index === undefined) continue;
        const window = local.slice(actionMatch.index, Math.min(local.length, actionMatch.index + 100));
        const object = explicitPaymentObject(window);
        if (!object?.[0] || object.index === undefined) continue;
        const start = offset + actionMatch.index;
        const end = offset + actionMatch.index + object.index + object[0].length;
        const amount = window.match(/\$\s?\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s?(?:eth|btc|usdt|usd|dollars?)\b/i)?.[0];
        const asset = window.match(/\b(?:eth|btc|bitcoin|usdt|usd|dollars?|crypto|gift cards?|voucher)\b/i)?.[0];
        const recipient = explicitRecipient(window);
        emit(source, 'payment', start, end, actionMatch[0].toLowerCase(), object[0].toLowerCase(), { ...(amount ? { amount } : {}), ...(asset ? { currencyOrAsset: asset.toLowerCase() } : {}), ...(recipient ? { recipient } : {}) });
      }
    }

    for (const match of text.matchAll(WALLET)) if (match.index !== undefined) emit(source, 'wallet_action', match.index, match.index + match[0].length, match[1]?.toLowerCase() ?? 'authorize', match[2]?.toLowerCase() ?? 'wallet authorization', { mechanism: 'wallet' });
    for (const match of text.matchAll(PAYMENT_RECIPIENT_ONLY)) if (match.index !== undefined && !events.some((event) => event.source.field === source.field && event.primitiveType === 'payment' && event.source.normalizedStart === match.index)) emit(source, 'payment', match.index, match.index + match[0].length, match[1]?.toLowerCase() ?? 'pay', 'payment', { recipient: match[2]?.toLowerCase() ?? 'recipient' });
    for (const match of text.matchAll(DECIMAL_CRYPTO_TRANSFER)) {
      if (match.index === undefined || events.some((event) => event.source.field === source.field && event.primitiveType === 'payment' && event.source.normalizedStart === match.index)) continue;
      const amount = match[2];
      const asset = amount?.match(/(?:eth|btc|bitcoin|usdt|usd)$/i)?.[0];
      const recipient = explicitRecipient(text.slice(match.index, Math.min(text.length, match.index + 100)));
      emit(source, 'payment', match.index, match.index + match[0].length, match[1]?.toLowerCase() ?? 'send', amount?.toLowerCase() ?? 'crypto', { ...(amount ? { amount } : {}), ...(asset ? { currencyOrAsset: asset.toLowerCase() } : {}), ...(recipient ? { recipient } : {}) });
    }
    for (const match of text.matchAll(RETURN)) if (match.index !== undefined) emit(source, 'return_claim', match.index, match.index + match[0].length, 'promise', match[0].toLowerCase());
    for (const match of text.matchAll(HIGH_RISK_WIRE)) if (match.index !== undefined) emit(source, 'payment', match.index, match.index + match[0].length, 'wire', 'wire transfer');
    for (const match of text.matchAll(HIGH_RISK_CUSTOMS_PAYMENT)) if (match.index !== undefined) emit(source, 'payment', match.index, match.index + match[0].length, 'pay', 'customs charge', /personal account/i.test(match[0]) ? { recipient: 'personal account' } : {});
    for (const match of text.matchAll(ROLE)) if (match.index !== undefined) emit(source, 'role_claim', match.index, match.index + match[0].length, 'assert_role', (match[1] ?? match[2] ?? '').toLowerCase(), { actorRole: (match[1] ?? match[2] ?? '').toLowerCase() });
    for (const match of text.matchAll(REMOTE)) if (match.index !== undefined) {
      const mechanism = match[2]?.toLowerCase();
      emit(source, 'remote_access', match.index, match.index + match[0].length, match[1]?.toLowerCase() ?? 'allow', mechanism ?? 'remote access', { ...(mechanism ? { mechanism } : {}) });
    }
    for (const match of text.matchAll(BENEFIT)) if (match.index !== undefined) {
      const target = match[0].match(/\b(prize|giveaway|airdrop|grant|inheritance|refund|compensation|recovery|reward|bonus|withdrawal|payout)\b/i)?.[1]?.toLowerCase() ?? match[0].toLowerCase();
      emit(source, 'benefit', match.index, match.index + match[0].length, 'represent_benefit', target, { representedBenefit: target });
    }
    for (const match of text.matchAll(EMPLOYMENT)) if (match.index !== undefined) emit(source, 'employment', match.index, match.index + match[0].length, 'state_employment_process', match[0].toLowerCase());
    for (const match of text.matchAll(CONTROL)) if (match.index !== undefined) emit(source, 'control', match.index, match.index + match[0].length, /optional|any retailer|independent/.test(match[0]) ? 'state_independence' : /reimburse/.test(match[0]) ? 'state_reimbursement' : 'state_control', match[0].toLowerCase(), { proposedKind: /optional|any retailer|independent|reimburse/.test(match[0]) ? 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' : 'OBSERVED_RISK_EVIDENCE' });
    for (const match of text.matchAll(PRESSURE)) if (match.index !== undefined) emit(source, 'pressure', match.index, match.index + match[0].length, 'pressure', match[0].toLowerCase());
    for (const match of text.matchAll(SECRECY)) if (match.index !== undefined) emit(source, 'secrecy', match.index, match.index + match[0].length, 'suppress_verification', match[0].toLowerCase());
    for (const match of text.matchAll(AFFIRMATIVE_CONTEXT)) if (match.index !== undefined) emit(source, 'affirmative_context', match.index, match.index + match[0].length, 'guide', match[0].toLowerCase(), { proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' });
    for (const match of text.matchAll(STANDARD_PROCESS)) if (match.index !== undefined) emit(source, 'standard_process', match.index, match.index + match[0].length, 'state_process', match[0].toLowerCase(), { proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' });
    for (const match of text.matchAll(EDUCATIONAL_CONTEXT)) if (match.index !== undefined) emit(source, 'educational_context', match.index, match.index + match[0].length, 'frame_example', match[0].toLowerCase(), { proposedKind: 'RISK_REDUCING_CONTEXT' });

    const localConcepts=concepts.filter((item)=>item.source.field===source.field);
    const clauses=framing.structuralSegments.filter((item)=>item.field===source.field&&item.kind==='clause');
    const clauseFor=(item:ConceptAnnotation)=>clauses.find((clause)=>clause.originalStart<=item.source.originalStart&&clause.originalEnd>=item.source.originalEnd);
    const sentenceFor=(item:ConceptAnnotation)=>framing.structuralSegments.find((segment)=>segment.field===item.source.field&&segment.kind==='sentence'&&segment.originalStart<=item.source.originalStart&&segment.originalEnd>=item.source.originalEnd);
    const sameClause=(left:ConceptAnnotation,right:ConceptAnnotation)=>clauseFor(left)?.id!==undefined&&clauseFor(left)?.id===clauseFor(right)?.id;
    const normalizedBounds=(items:readonly ConceptAnnotation[])=>({start:Math.min(...items.map((item)=>item.source.normalizedStart)),end:Math.max(...items.map((item)=>item.source.normalizedEnd))});
    const secretKinds=new Set(['credential_object','recovery_secret','auth_secret']);
    const secrets=localConcepts.filter((item)=>secretKinds.has(item.kind)).filter((item,index,all)=>!all.slice(0,index).some((prior)=>prior.source.originalStart===item.source.originalStart&&prior.source.originalEnd===item.source.originalEnd));
    for(const secret of secrets){
      if(events.some((event)=>event.primitiveType==='credential'&&event.source.field===source.field&&event.source.originalStart<=secret.source.originalStart&&event.source.originalEnd>=secret.source.originalEnd))continue;
      const sentence=sentenceFor(secret); if(sentence&&isStandardLoginProcess(sentence.originalText))continue;
      const actions=localConcepts.filter((item)=>item.kind==='disclosure_action'&&sameClause(item,secret)&&Math.abs(item.source.originalStart-secret.source.originalStart)<=96);
      const action=actions.sort((left,right)=>Math.abs(left.source.originalStart-secret.source.originalStart)-Math.abs(right.source.originalStart-secret.source.originalStart))[0]; if(!action)continue;
      const actionClause=clauseFor(action); if(actionClause&&isWeakCredentialInquiry(actionClause.originalText,action.source.originalStart-actionClause.originalStart,action.source.evidenceText))continue;
      if(action.subtype==='weak'&&!localConcepts.some((item)=>item.kind==='authority_actor'&&sameClause(item,action)))continue;
      const bounds=normalizedBounds([action,secret]);
      const prospective=mappedOriginal(source,bounds.start,bounds.end); const conflict=events.some((event)=>event.primitiveType==='credential'&&event.family==='credential_request'&&event.source.field===source.field&&event.action===action.source.evidenceText.toLowerCase()&&event.target!==secret.source.evidenceText.toLowerCase()&&Math.max(0,Math.min(event.source.originalEnd,prospective.end)-Math.max(event.source.originalStart,prospective.start))/Math.min(event.source.originalEnd-event.source.originalStart,prospective.end-prospective.start)>=0.8); if(conflict)continue;
      emit(source,'credential',bounds.start,bounds.end,action.source.evidenceText.toLowerCase(),secret.source.evidenceText.toLowerCase());
    }

    const disqualifiesReturn=(value:string)=>/\b(?:might|may|could|possible|possibly|project(?:s|ed)?|forecast|historical|previously|past|if|loss(?:es)? (?:are|remain) possible)\b/i.test(value);
    for(const certainty of localConcepts.filter((item)=>item.kind==='certainty_marker')){
      const sentence=sentenceFor(certainty); if(sentence&&[...framing.educationalFindings,...framing.warningFindings,...framing.fictionalFindings].some((finding)=>finding.targetSegmentIds.includes(sentence.id)))continue;
      const returns=localConcepts.filter((item)=>item.kind==='return_object'&&(sameClause(item,certainty)||Math.abs(item.source.originalStart-certainty.source.originalStart)<=120));
      const proposition=returns.sort((left,right)=>Math.abs(left.source.originalStart-certainty.source.originalStart)-Math.abs(right.source.originalStart-certainty.source.originalStart))[0]; if(!proposition)continue;
      const bounds=normalizedBounds([certainty,proposition]); const propositionText=source.normalized.slice(bounds.start,bounds.end); if(disqualifiesReturn(propositionText))continue;
      if(!events.some((event)=>event.primitiveType==='return_claim'&&event.source.field===source.field&&event.source.normalizedStart<=bounds.end&&event.source.normalizedEnd>=bounds.start))emit(source,'return_claim',bounds.start,bounds.end,'promise',propositionText);
    }
    for(const growth of localConcepts.filter((item)=>item.kind==='return_object'&&/double|triple|quadruple/i.test(item.source.evidenceText))){
      const sentence=framing.structuralSegments.find((item)=>item.field===source.field&&item.kind==='sentence'&&item.originalStart<=growth.source.originalStart&&item.originalEnd>=growth.source.originalEnd); if(!sentence||!/\b(?:invest|fund|deposit|crypto|strategy|capital)\b/i.test(sentence.originalText)||!/\bwill\b/i.test(sentence.originalText)||disqualifiesReturn(sentence.originalText))continue;
      if(!events.some((event)=>event.primitiveType==='return_claim'&&event.source.field===source.field&&event.source.originalStart<=growth.source.originalStart&&event.source.originalEnd>=growth.source.originalEnd))emit(source,'return_claim',sentence.normalizedStart,sentence.normalizedEnd,'promise',growth.source.evidenceText.toLowerCase());
    }

    const benefits=/\b(?:refund|reward|prize|inheritance|compensation|award|lottery|funds?|money|position|job|role|employment|start(?:ing)?|release(?:d)?|available|arrive|delivery|parcel)\b/i;
    const connectors=/\b(?:before|first|then|once|required|to (?:receive|release|begin|start|unlock))\b/i;
    for(const action of localConcepts.filter((item)=>item.kind==='payment_action')){
      const object=localConcepts.find((item)=>item.kind==='payment_object'&&sameClause(item,action)&&Math.abs(item.source.originalStart-action.source.originalStart)<=96); if(!object)continue;
      const sentence=framing.structuralSegments.find((item)=>item.field===source.field&&item.kind==='sentence'&&item.originalStart<=action.source.originalStart&&item.originalEnd>=object.source.originalEnd); if(!sentence||!connectors.test(sentence.originalText)||!benefits.test(sentence.originalText))continue;
      const bounds=normalizedBounds([action,object]);
      const payment=events.find((event)=>event.primitiveType==='payment'&&event.source.field===source.field&&event.source.normalizedStart<=bounds.end&&event.source.normalizedEnd>=bounds.start)??emit(source,'payment',bounds.start,bounds.end,action.source.evidenceText.toLowerCase(),object.source.evidenceText.toLowerCase());
      const prerequisite=emit(source,'prerequisite',sentence.normalizedStart,sentence.normalizedEnd,'require',sentence.originalText.toLowerCase()); prerequisite.eventBoundary.composite=true;
      relate('PREREQUISITE_FOR',payment,prerequisite,sentence.originalText,source,sentence.normalizedStart,sentence.normalizedEnd,'phase-5.8.4D.38H');
    }

    for(const redirect of localConcepts.filter((item)=>item.kind==='redirection_marker')){
      let payment=events.find((event)=>event.primitiveType==='payment'&&event.source.field===source.field&&Math.abs(event.source.originalStart-redirect.source.originalStart)<=140);
      if(!payment){const action=localConcepts.find((item)=>item.kind==='payment_action'&&Math.abs(item.source.originalStart-redirect.source.originalStart)<=140);const object=action&&localConcepts.find((item)=>item.kind==='payment_object'&&sameClause(item,action));if(action&&object){const paymentBounds=normalizedBounds([action,object]);payment=emit(source,'payment',paymentBounds.start,paymentBounds.end,action.source.evidenceText.toLowerCase(),object.source.evidenceText.toLowerCase());}}
      if(!payment)continue;
      const modifier=localConcepts.find((item)=>['urgency_marker','secrecy_marker','authority_actor'].includes(item.kind)&&item.source.segmentId===redirect.source.segmentId)||localConcepts.find((item)=>['urgency_marker','secrecy_marker'].includes(item.kind)&&Math.abs(item.source.originalStart-redirect.source.originalStart)<=120); if(!modifier)continue;
      const bounds=normalizedBounds([redirect,modifier]); const contextEvent=emit(source,modifier.kind==='secrecy_marker'?'secrecy':'pressure',bounds.start,bounds.end,modifier.kind==='secrecy_marker'?'suppress_verification':'pressure',modifier.source.evidenceText.toLowerCase());
      relate('COMPOSITE_WITH',payment,contextEvent,source.original.slice(Math.min(payment.source.originalStart,redirect.source.originalStart),Math.max(payment.source.originalEnd,modifier.source.originalEnd)),source,Math.min(payment.source.normalizedStart,bounds.start),Math.max(payment.source.normalizedEnd,bounds.end),'phase-5.8.4D.38H');
    }

    for (const segment of framing.structuralSegments.filter((item) => item.field === source.field && item.kind === 'url' && item.url?.valid)) {
      const sentence = framing.structuralSegments.find((item) => item.field === source.field && item.kind === 'sentence' && item.originalStart <= segment.originalStart && item.originalEnd >= segment.originalEnd)
        ?? framing.structuralSegments.find((item) => item.field === source.field && item.kind === 'paragraph' && item.originalStart <= segment.originalStart && item.originalEnd >= segment.originalEnd);
      const action = sentence?.normalizedText.match(/\b(?:visit|open|click|follow|enter|input|type|paste|submit|send)\b/i);
      const url = segment.url;
      if (!sentence || !url || !action || action.index === undefined) continue;
      const actionStart = sentence.normalizedStart + action.index;
      const actionEnd = actionStart + action[0].length;
      emit(source, 'url_destination', Math.min(actionStart, segment.normalizedStart), Math.max(actionEnd, segment.normalizedEnd), action[0].toLowerCase(), url.raw, { mechanism: 'url' });
    }

    for (const match of text.matchAll(PREREQUISITE)) {
      if (match.index === undefined) continue;
      const outcomeTarget = `${match[4] ?? ''}`.trim() || `${match[3] ?? ''}`.trim() || 'outcome';
      const event = emit(source, 'prerequisite', match.index, match.index + match[0].length, match[1]?.toLowerCase() ?? 'require', outcomeTarget);
      event.eventBoundary.composite = true;
      const linkedAction = events.find((candidate) => candidate !== event && candidate.source.field === source.field && candidate.primitiveType === 'payment' && candidate.action === event.action && candidate.source.normalizedStart >= match.index && candidate.source.normalizedStart < match.index + match[0].length);
      const relationshipId = `relationship:prerequisite:${relationships.length}`;
      const outcomeOffset = match[0].lastIndexOf(match[3] ?? '');
      const outcome = linkedAction ?? emit(source, 'prerequisite', match.index + outcomeOffset, match.index + match[0].length, match[3]?.toLowerCase() ?? 'outcome', outcomeTarget);
      outcome.eventBoundary.composite = true;
      relationships.push({ relationshipId, type: 'PREREQUISITE_FOR', subjectEventId: linkedAction?.extractionId ?? event.extractionId, objectEventId: linkedAction ? event.extractionId : outcome.extractionId, evidenceSpanIds: [event.source.segmentId], causalText: event.source.evidenceText, source: { field: source.field, originalStart: event.source.originalStart, originalEnd: event.source.originalEnd, normalizedStart: event.source.normalizedStart, normalizedEnd: event.source.normalizedEnd }, framing: event.framing, occurrence: relationships.length, origin: 'deterministic_rule', explicitness: 'explicit', extractionConfidence: 1, extractor: { extractorId: 'extraction-v2:prerequisite', version: 'phase-5.2' } });
      event.relationshipCandidateIds.push(relationshipId);
      outcome.relationshipCandidateIds.push(relationshipId);
    }

    const overlapping = (primitiveType: NonNullable<ExtractedEvidenceEvent['primitiveType']>, start: number, end: number): ExtractedEvidenceEvent | undefined => events.find((event) => event.source.field === source.field && event.primitiveType === primitiveType && event.source.normalizedStart < end && event.source.normalizedEnd > start);
    for (const match of text.matchAll(CONTROL_RELATION)) {
      if (match.index === undefined) continue;
      const controllerText = match[1] ?? 'controller'; const controlledText = match[3] ?? 'provider';
      const controllerOffset = match[0].indexOf(controllerText); const controlledOffset = match[0].lastIndexOf(controlledText);
      const controller = emit(source, 'role_claim', match.index + controllerOffset, match.index + controllerOffset + controllerText.length, 'assert_role', controllerText.toLowerCase(), { actorRole: controllerText.toLowerCase() });
      const controlled = overlapping('control', match.index + controlledOffset, match.index + match[0].length) ?? emit(source, 'control', match.index + controlledOffset, match.index + match[0].length, 'state_controlled_entity', controlledText.toLowerCase());
      relate('CONTROLLED_BY', controlled, controller, match[0], source, match.index, match.index + match[0].length);
    }
    for (const match of text.matchAll(REIMBURSEMENT_RELATION)) {
      if (match.index === undefined) continue;
      const costText = match[1] ?? 'cost'; const payerText = match[2] ?? 'employer';
      const costOffset = match[0].indexOf(costText); const payerOffset = match[0].lastIndexOf(payerText);
      const cost = emit(source, 'standard_process', match.index + costOffset, match.index + costOffset + costText.length, 'covered_cost', costText.toLowerCase(), { proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' });
      const payer = emit(source, 'role_claim', match.index + payerOffset, match.index + payerOffset + payerText.length, 'assert_role', payerText.toLowerCase(), { actorRole: payerText.toLowerCase() });
      relate('REIMBURSED_BY', cost, payer, match[0], source, match.index, match.index + match[0].length);
    }
    for (const match of text.matchAll(OPTIONAL_RELATION)) {
      if (match.index === undefined) continue;
      const optionText = match[1] ?? 'option'; const processText = match[2] ?? 'process';
      const optionOffset = match[0].indexOf(optionText); const processOffset = match[0].lastIndexOf(processText);
      const option = overlapping('control', match.index, match.index + match[0].length) ?? emit(source, 'control', match.index + optionOffset, match.index + optionOffset + optionText.length, 'state_optional', optionText.toLowerCase(), { proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' });
      const process = emit(source, 'employment', match.index + processOffset, match.index + processOffset + processText.length, 'state_employment_process', processText.toLowerCase());
      relate('OPTIONAL_FOR', option, process, match[0], source, match.index, match.index + match[0].length);
    }
    for (const match of text.matchAll(INDEPENDENCE_RELATION)) {
      if (match.index === undefined) continue;
      const independentText = match[1] ?? 'provider'; const otherText = match[2] ?? 'employer';
      const independentOffset = match[0].indexOf(independentText); const otherOffset = match[0].lastIndexOf(otherText);
      const independent = emit(source, 'control', match.index + independentOffset, match.index + independentOffset + independentText.length, 'state_independence', independentText.toLowerCase(), { proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' });
      const other = emit(source, 'role_claim', match.index + otherOffset, match.index + otherOffset + otherText.length, 'assert_role', otherText.toLowerCase(), { actorRole: otherText.toLowerCase() });
      relate('INDEPENDENT_OF', independent, other, match[0], source, match.index, match.index + match[0].length);
    }
    for (const match of text.matchAll(PAYMENT_FOR_RELATION)) {
      if (match.index === undefined) continue;
      const payment = overlapping('payment', match.index, match.index + match[0].length); const purposeText = match[3] ?? 'purpose';
      if (!payment) continue;
      const purposeOffset = match[0].lastIndexOf(purposeText);
      const purpose = emit(source, 'standard_process', match.index + purposeOffset, match.index + purposeOffset + purposeText.length, 'state_purpose', purposeText.toLowerCase());
      relate('PAYMENT_FOR', payment, purpose, match[0], source, match.index, match.index + match[0].length);
    }
    for (const match of text.matchAll(RECIPIENT_RELATION)) {
      if (match.index === undefined) continue;
      const payment = overlapping('payment', match.index, match.index + match[0].length); const recipientText = match[3] ?? 'recipient';
      if (!payment) continue;
      const recipientOffset = match[0].lastIndexOf(recipientText);
      const recipient = emit(source, 'role_claim', match.index + recipientOffset, match.index + recipientOffset + recipientText.length, 'identify_recipient', recipientText.toLowerCase(), { actorRole: recipientText.toLowerCase() });
      payment.recipient = recipientText.toLowerCase();
      relate('SENT_TO', payment, recipient, match[0], source, match.index, match.index + match[0].length);
      if (/recruiter|company store|vendor/.test(recipientText)) relate('BENEFITS', recipient, payment, match[0], source, match.index, match.index + match[0].length);
    }
    for (const match of text.matchAll(SAME_SENTENCE_ATTRIBUTION)) {
      if (match.index === undefined) continue;
      const actorText = match[1] ?? 'actor'; const actionWord = match[2] ?? 'action';
      const actorOffset = match[0].indexOf(actorText); const actionOffset = match[0].lastIndexOf(actionWord);
      const actor = emit(source, 'role_claim', match.index + actorOffset, match.index + actorOffset + actorText.length, 'assert_role', actorText.toLowerCase(), { actorRole: actorText.toLowerCase() });
      const action = events.find((event) => event.source.field === source.field && event.source.normalizedStart >= match.index + actionOffset && ['credential', 'payment'].includes(event.primitiveType ?? ''));
      if (action) relate('ATTRIBUTED_TO', action, actor, match[0], source, match.index, match.index + match[0].length);
    }

    for (const prerequisite of relationships.filter((relationship) => relationship.type === 'PREREQUISITE_FOR' && relationship.source?.field === source.field)) {
      const subject = events.find((event) => event.extractionId === prerequisite.subjectEventId); const object = events.find((event) => event.extractionId === prerequisite.objectEventId);
      if (!subject || !object || !prerequisite.source) continue;
      relate('REQUIRED_FOR', subject, object, prerequisite.causalText ?? '', source, prerequisite.source.normalizedStart, prerequisite.source.normalizedEnd, 'phase-5.2');
      if (/\bunlock|activate\b/i.test(prerequisite.causalText ?? '')) relate('UNLOCKS', subject, object, prerequisite.causalText ?? '', source, prerequisite.source.normalizedStart, prerequisite.source.normalizedEnd, 'phase-5.2');
    }

    const sourceEvents = events.filter((event) => event.source.field === source.field);
    for (const role of sourceEvents.filter((event) => event.primitiveType === 'role_claim' && event.action === 'assert_role')) {
      for (const action of sourceEvents.filter((event) => ['credential', 'payment', 'wallet_action', 'remote_access'].includes(event.primitiveType ?? '') && event.source.segmentId === role.source.segmentId)) {
        const start = Math.min(action.source.normalizedStart, role.source.normalizedStart); const end = Math.max(action.source.normalizedEnd, role.source.normalizedEnd);
        relate('ATTRIBUTED_TO', action, role, source.normalized.slice(start, end), source, start, end, 'phase-5.2');
      }
    }
    for (const payment of sourceEvents.filter((event) => event.primitiveType === 'payment')) {
      const benefit = sourceEvents.find((event) => event.primitiveType === 'benefit' && event.source.segmentId === payment.source.segmentId);
      if (benefit && /\b(?:before|to)\s+(?:receiv(?:e|ing)|claim|release)/i.test(payment.eventBoundary.boundaryText)) {
        const start = Math.min(payment.source.normalizedStart, benefit.source.normalizedStart); const end = Math.max(payment.source.normalizedEnd, benefit.source.normalizedEnd);
        relate('PAYMENT_RELEASES', payment, benefit, source.normalized.slice(start, end), source, start, end, 'phase-5.2');
      }
    }
  }

  const contextSource=sources.find(({field})=>field==='context');
  let contentPayment=events.find((event)=>event.source.field==='content'&&event.primitiveType==='payment');
  if(!contentPayment&&contextSource){const contentConcepts=concepts.filter((item)=>item.source.field==='content');const action=contentConcepts.find((item)=>item.kind==='payment_action');const object=action&&contentConcepts.find((item)=>item.kind==='payment_object'&&Math.abs(item.source.originalStart-action.source.originalStart)<=96);const contentSource=sources.find(({field})=>field==='content');if(action&&object&&contentSource){const start=Math.min(action.source.normalizedStart,object.source.normalizedStart);const end=Math.max(action.source.normalizedEnd,object.source.normalizedEnd);contentPayment=emit(contentSource,'payment',start,end,action.source.evidenceText.toLowerCase(),object.source.evidenceText.toLowerCase());}}
  if(contextSource&&contentPayment&&/\b(?:refund|reward|prize|inheritance|award|lottery|funds?|money)\b[\s\S]{0,80}\b(?:release|available|receive|paid)\b|\b(?:release|receive)\b[\s\S]{0,80}\b(?:refund|reward|prize|inheritance|award|lottery|funds?|money)\b/i.test(contextSource.normalized)){
    const match=contextSource.normalized.match(/\b(?:refund|reward|prize|inheritance|award|lottery|funds?|money|release|available|receive|paid)\b/i); if(match?.index!==undefined){const benefit=emit(contextSource,'benefit',match.index,contextSource.normalized.length,'represent_benefit',match[0].toLowerCase(),{representedBenefit:match[0].toLowerCase()}); relate('PAYMENT_RELEASES_BENEFIT',contentPayment,benefit,contextSource.original,undefined,undefined,undefined,'phase-5.8.4D.38H');}
  }
  const urlSegments=framing.structuralSegments.filter((item)=>item.field==='url'&&item.kind==='url'&&item.url?.valid);
  const directedCredential=events.find((event)=>event.source.field==='content'&&event.primitiveType==='credential'&&/\b(?:this|the)\s+(?:link|page|site)|\bpage below\b/i.test(input.content??''));
  if(directedCredential&&urlSegments.length===1){const segment=urlSegments[0];const urlSource=sources.find(({field})=>field==='url');if(segment&&urlSource){const urlEvent=emit(urlSource,'url_destination',segment.normalizedStart,segment.normalizedEnd,'use',segment.url?.raw??segment.originalText,{mechanism:'url'});relate('DIRECTED_TO',directedCredential,urlEvent,input.content??'',undefined,undefined,undefined,'phase-5.8.4D.38H');}}
  return { framing, events, relationships };
}
