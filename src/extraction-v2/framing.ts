import { createExtractionSources } from './normalization.js';
import { segmentSources } from './segmentation.js';
import { analyzeConcepts, type ConceptAnnotation } from './concepts.js';
import type { ExtractionSourceInput } from './source.js';
import type {
  DeterministicFramingResult,
  ExtractorUncertainty,
  FramingContextFinding,
  FramingEdge,
  FramingGraph,
  FramingNode,
  NegationMarkerFinding,
  NegationMarkerType,
  ModalityFinding,
  PolarityFinding,
  SpeakerFinding,
  StructuralSegment,
} from './types.js';

const NEGATIONS: ReadonlyArray<{ type: NegationMarkerType; pattern: RegExp }> = [
  { type: 'do_not', pattern: /\b(?:do not|don't)\b/gi }, { type: 'cannot', pattern: /\b(?:cannot|can't)\b/gi },
  { type: 'should_not', pattern: /\b(?:should not|shouldn't)\b/gi }, { type: 'must_not', pattern: /\bmust not\b/gi },
  { type: 'will_not', pattern: /\b(?:will not|won't)\b/gi }, { type: 'never', pattern: /\bnever\b/gi },
  { type: 'without', pattern: /\bwithout\b/gi }, { type: 'avoid', pattern: /\bavoid\s+(?:sharing|giving|providing|sending|entering|connecting|paying|transferring|disclosing|revealing|submitting|using)\b/gi },
  { type: 'refuse', pattern: /\brefus(?:e|ed|es|ing)\b/gi }, { type: 'prohibited', pattern: /\bprohibited\b/gi },
  { type: 'forbidden', pattern: /\bforbidden\b/gi }, { type: 'not', pattern: /\bnot\b/gi }, { type: 'no', pattern: /\bno\b/gi },
];
const WARNING = /\b(?:beware of|scammers? may ask|never share|never give|do not send|don't send|we will never ask|will never ask|avoid giving|report anyone asking|legitimate support will not request|should never send|refuse)\b/i;
const EDUCATIONAL = /\b(?:for example|for training|example(?: of a scam| scam message| phishing message)?|phishing example|this tutorial demonstrates|documentation example|training (?:example|exercise)|security (?:training|lesson)|educational purposes|sample message|historical fraud|(?:(?:the )?(?:news report|article|researcher|analyst|report))\s+(?:reports?|describes?|documents?|explains?|discusses?)\b[\s\S]{0,80}\b(?:scams?|scammers?|fraud|phishing|credential theft|attackers?|criminals?))\b/i;
const FICTIONAL = /\b(?:imagine (?:that )?a scammer says|fictional example|fictional support agent|hypothetical (?:example|scenario|attacker)|suppose someone asks|in this story|if this were a scam)\b/i;
const FORWARDED = /\b(?:i (?:just )?(?:received|got) this(?: message|email)?|i was sent|forwarded message|support sent me|they (?:sent|messaged) me|this is what (?:the )?recruiter wrote|this (?:came|is) from support|this (?:message|email) says)\b/i;
const ASSESSMENT_REQUEST = /\b(?:can you check this (?:message|email)|can i trust this (?:message|email)|check this [a-z][a-z -]{0,48} for fraud|is (?:this|it) (?:phishing|a scam|legitimate|fake support)|does this look (?:suspicious|like phishing|like a scam))\b/i;
const SAFETY_INQUIRY = /\b(?:is it safe to|should i|can i safely|would it be safe to)\b/i;
const ATTRIBUTION = /\b([A-Za-z][A-Za-z0-9 _-]{0,32}?)\s+(?:said|wrote|messaged|told me|sent me)\s*[:,]?\s*$/i;
const DOUBLE_NEGATION = /\b(?:never|not|nobody|don't|doesn't|didn't|can't|cannot)\b[\s\S]{0,80}\b(?:not|never|can't|cannot|refuse|without)\b/i;
const MODALITIES: ReadonlyArray<{ type: ModalityFinding['type']; pattern: RegExp }> = [
  { type: 'hypothetical', pattern: /\b(?:if .{0,40} were|might|hypothetical|suppose|imagine)\b/i },
  { type: 'conditional', pattern: /\b(?:if|unless|provided that|when)\b/i },
  { type: 'recommendation', pattern: /\b(?:should|ought to|recommend(?:ed)?)\b/i },
  { type: 'prohibition', pattern: /\b(?:do not|don't|never|must not|prohibited|forbidden|avoid)\b/i },
  { type: 'reported', pattern: /\b(?:said|wrote|told me|sent me|messaged|received this|forwarded message)\b/i },
  { type: 'assessment_request', pattern: ASSESSMENT_REQUEST },
  { type: 'safety_inquiry', pattern: SAFETY_INQUIRY },
];

const nodeId = (segmentId: string): string => `node:${segmentId}`;
const containingSentence = (segments: readonly StructuralSegment[], start: number, end: number, field: string): StructuralSegment | undefined => segments.find((segment) => segment.field === field && segment.kind === 'sentence' && segment.originalStart <= start && segment.originalEnd >= end);
const localTargets = (segments: readonly StructuralSegment[], cue: StructuralSegment): StructuralSegment[] => {
  const same = segments.filter((segment) => segment.field === cue.field && (segment.kind === 'quoted_region' || segment.kind === 'markdown_blockquote') && segment.originalStart >= cue.originalStart && segment.originalStart <= cue.originalEnd + 4);
  if (same.length) return [...new Map(same.flatMap((segment) => [segment, ...(segment.quotationDepth > 1 ? [containingSentence(segments, segment.originalStart, segment.originalEnd, segment.field)] : [])]).filter((segment): segment is StructuralSegment => segment !== undefined).map((segment) => [segment.id, segment])).values()];
  const next = segments.filter((segment) => segment.field === cue.field && (segment.kind === 'quoted_region' || segment.kind === 'markdown_blockquote') && segment.originalStart >= cue.originalEnd && segment.originalStart - cue.originalEnd <= 8);
  if (next.length) {
    const target = next[0] as StructuralSegment;
    const sentence = target.quotationDepth > 1 ? containingSentence(segments, target.originalStart, target.originalEnd, target.field) : undefined;
    return sentence ? [target, sentence] : [target];
  }
  if (/[:：]\s*$/u.test(cue.originalText.trim())) {
    const following = segments.filter((segment) => segment.field === cue.field && segment.kind === 'sentence' && segment.originalStart >= cue.originalEnd && segment.originalStart - cue.originalEnd <= 240).slice(0, 3);
    if (following.length) return following;
  }
  return [cue];
};
const assessmentTargets = (segments: readonly StructuralSegment[], cue: StructuralSegment): StructuralSegment[] => {
  const candidates = segments.filter((segment) => segment.field === cue.field
    && (segment.kind === 'quoted_region' || segment.kind === 'markdown_blockquote')
    && Math.min(Math.abs(segment.originalStart - cue.originalEnd), Math.abs(cue.originalStart - segment.originalEnd)) <= 240);
  if (!candidates.length && /:\s*$/u.test(cue.originalText.trim())) return segments.filter((segment) => segment.field === cue.field && segment.kind === 'clause' && segment.originalStart >= cue.originalEnd && segment.originalStart - cue.originalEnd <= 240).slice(0, 1);
  const target = candidates.sort((left, right) => Math.abs(left.originalStart - cue.originalEnd) - Math.abs(right.originalStart - cue.originalEnd))[0];
  return target ? [target] : [];
};
const conceptIn = (annotations:readonly ConceptAnnotation[],segment:StructuralSegment,kind:ConceptAnnotation['kind']):boolean => annotations.some((item)=>item.kind===kind&&item.source.field===segment.field&&item.source.originalStart>=segment.originalStart&&item.source.originalEnd<=segment.originalEnd);

export function buildStructuralFramingGraph(segments: readonly StructuralSegment[]): FramingGraph {
  const nodes: FramingNode[] = segments.map((segment) => ({ id: nodeId(segment.id), type: segment.quoted ? 'quoted_region' : 'segment', segmentId: segment.id }));
  const edges: FramingEdge[] = segments.filter((segment) => segment.quoted && segment.parentId).map((segment, index) => ({
    id: `edge:quotes:${index}`, type: 'quotes', fromNodeId: nodeId(segment.parentId as string), toNodeId: nodeId(segment.id), mechanicallyObserved: true, provenanceSegmentIds: [segment.id],
  }));
  return { nodes, edges };
}

function addContext(kind: FramingContextFinding['kind'], cue: StructuralSegment, targets: StructuralSegment[], index: number): FramingContextFinding {
  return { id: `framing:${kind}:${index}`, kind, cueSegmentId: cue.id, targetSegmentIds: targets.map((target) => target.id), originalStart: cue.originalStart, originalEnd: cue.originalEnd, certainty: 'certain' };
}

export function analyzeDeterministicFraming(input: ExtractionSourceInput): DeterministicFramingResult {
  const sources = createExtractionSources(input);
  const structuralSegments = segmentSources(sources);
  const concepts = analyzeConcepts(sources, structuralSegments);
  const graph = buildStructuralFramingGraph(structuralSegments);
  const sentences = structuralSegments.filter((segment) => segment.kind === 'sentence');
  const negationMarkers: NegationMarkerFinding[] = [];
  const polarityFindings: PolarityFinding[] = [];
  const framingUncertainties: ExtractorUncertainty[] = [];

  for (const sentence of sentences) {
    const found: NegationMarkerFinding[] = [];
    for (const definition of NEGATIONS) {
      for (const match of sentence.normalizedText.matchAll(definition.pattern)) {
        if (match.index === undefined) continue;
        if (definition.type === 'no' && /^no\s+(?:downside|matter)\b/i.test(sentence.normalizedText.slice(match.index))) continue;
        const source = sources.find((candidate) => candidate.field === sentence.field);
        const normalizedStart = sentence.normalizedStart + match.index;
        const normalizedEnd = normalizedStart + match[0].length;
        const mappedStart = source?.normalizedToOriginal[normalizedStart];
        const mappedEnd = source?.normalizedToOriginal[normalizedEnd - 1];
        const originalStart = mappedStart?.start ?? sentence.originalStart;
        const originalEnd = mappedEnd?.end ?? originalStart;
        const marker: NegationMarkerFinding = { id: `negation:${sentence.field}:${negationMarkers.length + found.length}`, markerType: definition.type, text: source?.original.slice(originalStart, originalEnd) ?? match[0], segmentId: sentence.id, originalStart, originalEnd, normalizedStart, normalizedEnd, candidateScopeSegmentIds: [sentence.id], certainty: 'certain' };
        found.push(marker);
      }
    }
    found.sort((left, right) => left.originalStart - right.originalStart || right.originalEnd - left.originalEnd);
    const deduplicated = found.filter((marker, index) => !found.slice(0, index).some((earlier) => earlier.originalStart <= marker.originalStart && earlier.originalEnd >= marker.originalEnd));
    negationMarkers.push(...deduplicated);
    const ambiguous = deduplicated.length > 1 || DOUBLE_NEGATION.test(sentence.originalText);
    const marker = deduplicated[0];
    if (ambiguous) {
      polarityFindings.push({ segmentId: sentence.id, polarity: 'undetermined', negationMarkerIds: deduplicated.map((item) => item.id), scopeOriginalStart: sentence.originalStart, scopeOriginalEnd: sentence.originalEnd, certainty: 'uncertain' });
      framingUncertainties.push({ type: 'framing_scope', segmentIds: [sentence.id], materiality: 'high', reasonCode: 'COMPOSITIONAL_NEGATION_UNRESOLVED' });
    } else if (marker) {
      const contrast = sentence.normalizedText.match(/\b(?:but|however|instead)\b/i);
      if (contrast?.index !== undefined) {
        const source = sources.find((candidate) => candidate.field === sentence.field);
        const contrastNormalizedStart = sentence.normalizedStart + contrast.index;
        const contrastNormalizedEnd = contrastNormalizedStart + contrast[0].length;
        const contrastOriginalStart = source?.normalizedToOriginal[contrastNormalizedStart]?.start ?? sentence.originalEnd;
        const contrastOriginalEnd = source?.normalizedToOriginal[contrastNormalizedEnd - 1]?.end ?? contrastOriginalStart;
        polarityFindings.push({ segmentId: sentence.id, polarity: 'negated', negationMarkerIds: [marker.id], scopeOriginalStart: marker.markerType==='avoid'?marker.originalStart:marker.originalEnd, scopeOriginalEnd: contrastOriginalStart, certainty: 'certain' });
        polarityFindings.push({ segmentId: sentence.id, polarity: 'affirmed', negationMarkerIds: [], scopeOriginalStart: contrastOriginalEnd, scopeOriginalEnd: sentence.originalEnd, certainty: 'certain' });
      } else {
        const protectedObject=concepts.find((item)=>['credential_object','recovery_secret','auth_secret','payment_object'].includes(item.kind)&&item.source.field===sentence.field&&item.source.originalStart>=marker.originalEnd&&item.source.originalStart-marker.originalEnd<=32&&item.source.originalEnd<=sentence.originalEnd);
        const governingAction=protectedObject?[...concepts].filter((item)=>['disclosure_action','payment_action'].includes(item.kind)&&item.source.field===sentence.field&&item.source.originalEnd<=marker.originalStart&&marker.originalStart-item.source.originalEnd<=24).sort((left,right)=>right.source.originalEnd-left.source.originalEnd)[0]:undefined;
        const scopeStart=marker.markerType==='avoid'?marker.originalStart:governingAction?.source.originalStart??marker.originalEnd;
        const tail=sentence.originalText.slice(marker.originalEnd-sentence.originalStart); const punctuation=tail.match(/[;.!?]/u); const scopeEnd=punctuation?.index===undefined?sentence.originalEnd:marker.originalEnd+punctuation.index;
        if (scopeStart > sentence.originalStart) polarityFindings.push({ segmentId: sentence.id, polarity: 'affirmed', negationMarkerIds: [], scopeOriginalStart: sentence.originalStart, scopeOriginalEnd: scopeStart, certainty: 'certain' });
        polarityFindings.push({ segmentId: sentence.id, polarity: 'negated', negationMarkerIds: [marker.id], scopeOriginalStart: scopeStart, scopeOriginalEnd: scopeEnd, certainty: 'certain' });
        if(scopeEnd<sentence.originalEnd)polarityFindings.push({segmentId:sentence.id,polarity:'affirmed',negationMarkerIds:[],scopeOriginalStart:scopeEnd+1,scopeOriginalEnd:sentence.originalEnd,certainty:'certain'});
      }
    } else polarityFindings.push({ segmentId: sentence.id, polarity: 'affirmed', negationMarkerIds: [], scopeOriginalStart: sentence.originalStart, scopeOriginalEnd: sentence.originalEnd, certainty: 'certain' });
  }

  const contextCandidates = sentences.filter((segment) => WARNING.test(segment.originalText) || EDUCATIONAL.test(segment.originalText) || FICTIONAL.test(segment.originalText) || FORWARDED.test(segment.originalText) || ASSESSMENT_REQUEST.test(segment.originalText) || conceptIn(concepts,segment,'assessment_request') || conceptIn(concepts,segment,'received_message_cue'));
  const warningFindings: FramingContextFinding[] = [];
  const educationalFindings: FramingContextFinding[] = [];
  const fictionalFindings: FramingContextFinding[] = [];
  const forwardedMessageFindings: FramingContextFinding[] = [];
  const assessmentFindings: FramingContextFinding[] = [];
  for (const cue of contextCandidates) {
    const targets = localTargets(structuralSegments, cue);
    if (WARNING.test(cue.originalText)) warningFindings.push(addContext('warning', cue, targets, warningFindings.length));
    if (EDUCATIONAL.test(cue.originalText)) educationalFindings.push(addContext('educational', cue, targets, educationalFindings.length));
    if (FICTIONAL.test(cue.originalText)) fictionalFindings.push(addContext('fictional', cue, targets, fictionalFindings.length));
    if (FORWARDED.test(cue.originalText) || conceptIn(concepts,cue,'received_message_cue')) forwardedMessageFindings.push(addContext('forwarded', cue, targets, forwardedMessageFindings.length));
    if (ASSESSMENT_REQUEST.test(cue.originalText) || conceptIn(concepts,cue,'assessment_request')) {
      const annotation=concepts.find((item)=>item.kind==='assessment_request'&&item.source.field===cue.field&&item.source.originalStart>=cue.originalStart&&item.source.originalEnd<=cue.originalEnd);
      const structuralCue=annotation?structuralSegments.find((item)=>item.id===annotation.source.segmentId)??cue:cue;
      const assessed = assessmentTargets(structuralSegments, structuralCue);
      const plausible = structuralSegments.filter((segment)=>segment.field===cue.field&&(segment.kind==='quoted_region'||segment.kind==='markdown_blockquote')&&Math.min(Math.abs(segment.originalStart-cue.originalEnd),Math.abs(cue.originalStart-segment.originalEnd))<=240);
      if(plausible.length>1) framingUncertainties.push({type:'framing_scope',segmentIds:[cue.id,...plausible.map(({id})=>id)],materiality:'high',reasonCode:'MULTIPLE_ASSESSMENT_TARGETS'});
      else if (assessed.length) assessmentFindings.push(addContext('assessment', structuralCue, assessed, assessmentFindings.length));
    }
    const cueKinds = [WARNING.test(cue.originalText) ? 'warning' : null, EDUCATIONAL.test(cue.originalText) ? 'educational' : null, FICTIONAL.test(cue.originalText) ? 'fictional' : null, FORWARDED.test(cue.originalText) ? 'forwarded' : null].filter(Boolean);
    if (cueKinds.includes('forwarded') && (cueKinds.includes('educational') || cueKinds.includes('fictional'))) framingUncertainties.push({ type: 'framing_scope', segmentIds: [cue.id, ...targets.map((target) => target.id)], materiality: 'high', reasonCode: 'CONFLICTING_FORWARDING_AND_EXAMPLE_CUES' });
  }
  const contextReceipt=concepts.find((item)=>item.kind==='received_message_cue'&&item.source.field==='context');
  const contentPayloads=structuralSegments.filter((item)=>item.field==='content'&&(item.kind==='quoted_region'||item.kind==='markdown_blockquote'));
  if(contextReceipt&&contentPayloads.length===1){const cue=structuralSegments.find((item)=>item.id===contextReceipt.source.segmentId);if(cue){forwardedMessageFindings.push(addContext('forwarded',cue,[contentPayloads[0] as StructuralSegment],forwardedMessageFindings.length));assessmentFindings.push(addContext('assessment',cue,[contentPayloads[0] as StructuralSegment],assessmentFindings.length));}}
  else if(contextReceipt&&contentPayloads.length>1)framingUncertainties.push({type:'framing_scope',segmentIds:contentPayloads.map(({id})=>id),materiality:'high',reasonCode:'MULTIPLE_ASSESSMENT_TARGETS'});

  const speakerFindings: SpeakerFinding[] = [];
  const modalityFindings: ModalityFinding[] = [];
  for (const sentence of sentences) for (const definition of MODALITIES) {
    const match = sentence.originalText.match(definition.pattern);
    if (!match || match.index === undefined) continue;
    modalityFindings.push({ segmentId: sentence.id, type: definition.type, cueText: match[0], originalStart: sentence.originalStart + match.index, originalEnd: sentence.originalStart + match.index + match[0].length, certainty: 'certain' });
  }
  const quotes = structuralSegments.filter((segment) => segment.kind === 'quoted_region' || segment.kind === 'markdown_blockquote');
  for (const quote of quotes) {
    const source = sources.find((candidate) => candidate.field === quote.field);
    if (!source) continue;
    const prefixStart = Math.max(0, quote.originalStart - 80);
    const prefix = source.original.slice(prefixStart, quote.originalStart).replace(/\s+$/u, ' ');
    const match = prefix.match(ATTRIBUTION);
    if (!match?.[1]) {
      if (quote.quotationDepth > 1) framingUncertainties.push({ type: 'actor_resolution', segmentIds: [quote.id], materiality: 'medium', reasonCode: 'NESTED_QUOTE_SPEAKER_UNRESOLVED' });
      continue;
    }
    const speaker = match[1].trim().replace(/^(?:this is what|what)\s+/i, '').toLowerCase();
    const attributionStart = prefixStart + (match.index ?? 0);
    const attributionSegment = containingSentence(structuralSegments, attributionStart, quote.originalStart, quote.field) ?? quote;
    speakerFindings.push({ quoteSegmentId: quote.id, speaker, attributionSegmentId: attributionSegment.id, originalStart: attributionStart, originalEnd: quote.originalStart, certainty: 'certain' });
  }

  const contextTargetIds = new Set([...warningFindings, ...educationalFindings, ...fictionalFindings, ...forwardedMessageFindings, ...assessmentFindings].flatMap((finding) => finding.targetSegmentIds));
  const attributedQuoteIds = new Set(speakerFindings.map((finding) => finding.quoteSegmentId));
  for (const quote of quotes) if (!contextTargetIds.has(quote.id) && !attributedQuoteIds.has(quote.id) && quote.quotationDepth <= 1) {
    framingUncertainties.push({ type: 'framing_scope', segmentIds: [quote.id], materiality: 'medium', reasonCode: 'QUOTED_CONTENT_INTERPRETATION_UNRESOLVED' });
  }

  const contextGroups: Array<[FramingContextFinding[], FramingEdge['type']]> = [[warningFindings, 'warns_against'], [educationalFindings, 'educationally_frames'], [fictionalFindings, 'fictionally_frames'], [forwardedMessageFindings, 'forwards_as_real_message']];
  for (const [findings, edgeType] of contextGroups) for (const finding of findings) for (const targetId of finding.targetSegmentIds) graph.edges.push({ id: `edge:${edgeType}:${graph.edges.length}`, type: edgeType, fromNodeId: nodeId(finding.cueSegmentId), toNodeId: nodeId(targetId), mechanicallyObserved: true, provenanceSegmentIds: [finding.cueSegmentId, targetId] });
  for (const finding of assessmentFindings) {
    const assessmentNodeId = `node:assessment:${graph.nodes.filter((node) => node.type === 'assessment_request').length}`;
    graph.nodes.push({ id: assessmentNodeId, type: 'assessment_request', segmentId: finding.cueSegmentId, label: 'assessment_request' });
    for (const targetId of finding.targetSegmentIds) graph.edges.push({ id: `edge:assesses_payload:${graph.edges.length}`, type: 'assesses_payload', fromNodeId: assessmentNodeId, toNodeId: nodeId(targetId), mechanicallyObserved: true, provenanceSegmentIds: [finding.cueSegmentId, targetId] });
  }
  for (const finding of speakerFindings) {
    const speakerNodeId = `node:speaker:${graph.nodes.filter((node) => node.type === 'speaker').length}`;
    graph.nodes.push({ id: speakerNodeId, type: 'speaker', label: finding.speaker });
    graph.edges.push({ id: `edge:attributes_to:${graph.edges.length}`, type: 'attributes_to', fromNodeId: nodeId(finding.quoteSegmentId), toNodeId: speakerNodeId, mechanicallyObserved: true, provenanceSegmentIds: [finding.attributionSegmentId, finding.quoteSegmentId] });
  }
  for (const finding of polarityFindings.filter((item) => item.polarity === 'negated')) for (const markerId of finding.negationMarkerIds) {
    graph.nodes.push({ id: `node:${markerId}`, type: 'negation_marker', segmentId: finding.segmentId });
    graph.edges.push({ id: `edge:negates:${graph.edges.length}`, type: 'negates', fromNodeId: `node:${markerId}`, toNodeId: nodeId(finding.segmentId), mechanicallyObserved: true, provenanceSegmentIds: [finding.segmentId] });
  }

  const unresolvedSegmentIds = [...new Set(framingUncertainties.flatMap((item) => item.segmentIds))];
  return {
    structuralSegments, framingGraph: graph, polarityFindings, negationMarkers, speakerFindings, modalityFindings,
    warningFindings, educationalFindings, fictionalFindings, forwardedMessageFindings, assessmentFindings, framingUncertainties,
    observability: {
      extractionCoverage: framingUncertainties.length ? 'partial' : 'complete', parsingConfidence: framingUncertainties.length ? 0.6 : 1,
      unresolvedSpanCount: unresolvedSegmentIds.length, unresolvedSegmentIds, semanticExtractionAttempted: false, semanticExtractionOutcome: 'not_needed',
      unsupportedPatternDetected: false, unsupportedPatternClasses: [], extractorUncertainty: framingUncertainties,
    },
  };
}
