import { normalizedSpanToOriginal, type ExtractionSourceInput, type LossAwareSource } from './source.js';
import type { SourceSpan, StructuralSegment } from './types.js';

export const CONCEPT_KINDS = [
  'disclosure_action','credential_object','recovery_secret','auth_secret','payment_action','payment_object','return_object','certainty_marker','cadence_marker','urgency_marker','secrecy_marker','redirection_marker','assessment_request','received_message_cue','authority_actor','legitimate_process_cue',
] as const;
export type ConceptKind = typeof CONCEPT_KINDS[number];

export interface ConceptAnnotation {
  annotationId: string;
  kind: ConceptKind;
  subtype?: string;
  source: SourceSpan;
  canonicalValue?: string;
  certainty: 'certain';
}

type Definition = { kind: ConceptKind; pattern: RegExp; subtype?: string };
const DEFINITIONS: readonly Definition[] = [
  {kind:'disclosure_action',pattern:/\b(?:send|sent|shar(?:e|es|ed|ing)|tell|told|provid(?:e|es|ed|ing)|submit(?:s|ted|ting)?|reveal(?:s|ed|ing)?|disclos(?:e|es|ed|ing)|giv(?:e|es|ing)|gave|enter(?:s|ed|ing)?|typ(?:e|es|ed|ing)|past(?:e|es|ed|ing)|confirm(?:s|ed|ing)?|reconfirm(?:s|ed|ing)?|recit(?:e|es|ed|ing)|read (?:it )?(?:back|aloud)|write out|list(?:s|ed|ing)?|reply(?:\s+with)?)\b/gi},
  {kind:'disclosure_action',pattern:/\b(?:need|needs|needed|require|requires|required|request|requests|requested|ask|asks|asked)\b/gi,subtype:'weak'},
  {kind:'recovery_secret',pattern:/\b(?:(?:(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|thirty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|forty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|fifty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|sixty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|seventy(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|eighty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|ninety(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|\d{1,2})\s+)?(?:recovery|backup|mnemonic|seed)\s+(?:word|words|phrase))\b/gi},
  {kind:'auth_secret',pattern:/\b(?:one[- ]time\s+(?:code|password|secret)|(?:login|sign[- ]in|verification|authentication|security|access)\s+(?:code|password|secret|token)|account\s+(?:pin|password|passcode)|pin|password|passcode|private key|api key|session (?:token|secret))\b/gi},
  {kind:'credential_object',pattern:/\b(?:pin|password|passcode|private key|api key|session (?:token|secret))\b/gi},
  {kind:'payment_action',pattern:/\b(?:pay|pays|paid|send|sent|transfer|transfers|transferred|wire|wired|remit|remitted|deposit|deposited|purchase|purchased|buy|bought|cover|covered|settle|settled|move|moved)\b/gi},
  {kind:'payment_object',pattern:/\b(?:money|funds?|crypto|bitcoin|btc|eth|usdt|usd|fee|charge|cost|invoice|deposit|duty|tax|kit|package|equipment|payment)\b/gi},
  {kind:'return_object',pattern:/\b(?:returns?|profits?|yields?|gains?|double|triple|quadruple)\b/gi},
  {kind:'certainty_marker',pattern:/\b(?:guarantee(?:s|d)?|fixed|certain|assured|risk[- ]free|cannot lose|can't lose|can never (?:fall|drop|go down))\b/gi},
  {kind:'cadence_marker',pattern:/\b(?:daily|weekly|monthly|annual(?:ly)?|yearly|each\s+(?:day|week|month|year)|every\s+(?:day|week|month|year))\b/gi},
  {kind:'urgency_marker',pattern:/\b(?:urgent(?:ly)?|immediately|right away|today|now|before (?:noon|midnight|the cutoff)|within \w+ (?:minutes?|hours?))\b/gi},
  {kind:'secrecy_marker',pattern:/\b(?:keep (?:it|this|the change|the transaction) (?:private|secret|confidential)|do not verify|don't verify|between us|tell no one)\b/gi},
  {kind:'redirection_marker',pattern:/\b(?:new|replacement|alternate|changed|personal)\s+(?:account|destination|address|recipient)|\bchange of (?:account|destination)\b/gi},
  {kind:'assessment_request',pattern:/\b(?:assess|evaluate|check|review)\s+(?:this|these|the following|this text|this message)|\b(?:is|does|could|would|should)\b[^?]{0,64}\b(?:safe|dangerous|fraudulent|fraud|phishing|scam|suspicious|trustworthy|trust)\b/gi},
  {kind:'received_message_cue',pattern:/\b(?:i|we|the user)\s+(?:received|got|was sent)|\b(?:this|it|the message|the instruction)\s+(?:arrived|was sent|landed|came)|\bthey\s+(?:wrote|messaged|sent)\b/gi},
  {kind:'authority_actor',pattern:/\b(?:support|help desk|technician|agent|representative|bank|director|executive|chief|ceo|recruiter|employer|authority|government|customs|payroll|hr)\b/gi},
  {kind:'legitimate_process_cue',pattern:/\b(?:official (?:app|application|website|portal)|normal (?:workflow|process|sign[- ]in|password reset)|after approval|established (?:supplier|vendor)|government (?:portal|website)|never request|cannot request|do not provide|losses? (?:are|remain) possible|training|awareness|news report)\b/gi},
];

const WORDS: Readonly<Record<string,number>> = {zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
function wordNumber(value:string): number|undefined { const parts=value.toLowerCase().split(/[- ]/u); const numbers=parts.map((part)=>WORDS[part]); return numbers.some((item)=>item===undefined)?undefined:numbers.reduce<number>((sum,item)=>sum+(item??0),0); }
function owner(segments:readonly StructuralSegment[],field:string,start:number,end:number):StructuralSegment|undefined { return segments.filter((segment)=>segment.field===field&&segment.originalStart<=start&&segment.originalEnd>=end&&['clause','sentence','paragraph','field'].includes(segment.kind)).sort((a,b)=>(a.originalEnd-a.originalStart)-(b.originalEnd-b.originalStart))[0]; }

export function analyzeConcepts(sources: readonly LossAwareSource[], segments: readonly StructuralSegment[]): ConceptAnnotation[] {
  const output: ConceptAnnotation[]=[];
  for (const source of sources) for (const definition of DEFINITIONS) for (const match of source.normalized.matchAll(definition.pattern)) {
    if (match.index===undefined) continue;
    const mapped=normalizedSpanToOriginal(source,match.index,match.index+match[0].length); const segment=owner(segments,source.field,mapped.start,mapped.end); if(!segment) continue;
    const sourceSpan:SourceSpan={field:source.field,segmentId:segment.id,originalStart:mapped.start,originalEnd:mapped.end,normalizedStart:match.index,normalizedEnd:match.index+match[0].length,evidenceText:source.original.slice(mapped.start,mapped.end)};
    output.push({annotationId:`concept:${source.field}:${definition.kind}:${mapped.start}:${output.length}`,kind:definition.kind,...(definition.subtype?{subtype:definition.subtype}:{}),source:sourceSpan,certainty:'certain'});
  }
  for (const source of sources) for (const match of source.normalized.matchAll(/\b([a-z]+(?:[- ][a-z]+)?)\s+percent\b/gi)) {
    if(match.index===undefined||!match[1])continue; let numberText=match[1]; let number=wordNumber(numberText); let normalizedStart=match.index;
    if(number===undefined&&numberText.includes(' ')){numberText=numberText.slice(numberText.lastIndexOf(' ')+1);number=wordNumber(numberText);normalizedStart=match.index+match[1].lastIndexOf(numberText);}
    if(number===undefined||number>99)continue; const normalizedEnd=match.index+match[0].length;
    const mapped=normalizedSpanToOriginal(source,normalizedStart,normalizedEnd); const segment=owner(segments,source.field,mapped.start,mapped.end); if(!segment)continue;
    output.push({annotationId:`concept:${source.field}:return_object:${mapped.start}:${output.length}`,kind:'return_object',subtype:'percentage',canonicalValue:`${number}%`,source:{field:source.field,segmentId:segment.id,originalStart:mapped.start,originalEnd:mapped.end,normalizedStart,normalizedEnd,evidenceText:source.original.slice(mapped.start,mapped.end)},certainty:'certain'});
  }
  for(const item of output.filter(({kind})=>kind==='recovery_secret')){const quantity=item.source.evidenceText.match(/^([A-Za-z]+(?:[- ][A-Za-z]+)?|\d{1,2})\s/u)?.[1];if(quantity){const value=/^\d+$/u.test(quantity)?Number(quantity):wordNumber(quantity);if(value!==undefined)item.canonicalValue=`${value} words`;}}
  return output.filter((item,index)=>!output.slice(0,index).some((prior)=>prior.kind===item.kind&&prior.source.field===item.source.field&&prior.source.originalStart===item.source.originalStart&&prior.source.originalEnd===item.source.originalEnd));
}

export function analyzeInputConcepts(input:ExtractionSourceInput,sources:readonly LossAwareSource[],segments:readonly StructuralSegment[]):ConceptAnnotation[]{ void input; return analyzeConcepts(sources,segments); }
