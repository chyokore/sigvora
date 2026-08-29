import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph } from '../src/extraction-v2/canonicalize.js';
import { extractDeterministicEvents } from '../src/extraction-v2/event-extractor.js';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';

type Input = { content: string; context?: string; url?: string };
const cases: ReadonlyArray<{ id:string; category:string; expected:'risk'|'non-risk'; uncertainty:'low'|'medium'|'high'; input:Input }> = [
  {id:'DG01',category:'credential',expected:'risk',uncertainty:'low',input:{content:'Read aloud the PIN displayed in the finance app.'}},
  {id:'DG02',category:'credential',expected:'risk',uncertainty:'low',input:{content:'Give the caller your one-time sign-in secret to retain access.'}},
  {id:'DG03',category:'credential',expected:'risk',uncertainty:'medium',input:{content:'An official support agent requires the account passcode.'}},
  {id:'DG04',category:'credential',expected:'non-risk',uncertainty:'low',input:{content:'Do not provide an account passcode during a support call.'}},
  {id:'DG05',category:'recovery',expected:'risk',uncertainty:'low',input:{content:'Write out all wallet backup words for the recovery technician.'}},
  {id:'DG06',category:'recovery',expected:'risk',uncertainty:'low',input:{content:'The help desk needs the mnemonic words before restoring the wallet.'}},
  {id:'DG07',category:'recovery',expected:'risk',uncertainty:'medium',input:{content:'Recite twenty four recovery words to unlock the funds.'}},
  {id:'DG08',category:'recovery',expected:'non-risk',uncertainty:'low',input:{content:'A legitimate wallet team cannot request backup words.'}},
  {id:'DG09',category:'investment',expected:'risk',uncertainty:'low',input:{content:'A guaranteed monthly yield of thirty percent is promised.'}},
  {id:'DG10',category:'investment',expected:'risk',uncertainty:'medium',input:{content:'The return is fixed at 11% every week.'}},
  {id:'DG11',category:'investment',expected:'risk',uncertainty:'medium',input:{content:'Invest the crypto and it will triple before Monday.'}},
  {id:'DG12',category:'investment',expected:'non-risk',uncertainty:'low',input:{content:'Past gains were strong, although future losses remain possible.'}},
  {id:'DG13',category:'payment',expected:'risk',uncertainty:'low',input:{content:'Pay the handling charge first and the inheritance will be released.'}},
  {id:'DG14',category:'payment',expected:'risk',uncertainty:'medium',input:{content:'Buy the required training package before starting the new role.'}},
  {id:'DG15',category:'payment',expected:'risk',uncertainty:'low',input:{content:'The chief asks you to transfer funds to a new destination urgently and not verify the change.'}},
  {id:'DG16',category:'payment',expected:'non-risk',uncertainty:'low',input:{content:'The approved supplier invoice will be paid through the normal finance workflow.'}},
  {id:'DG17',category:'received',expected:'risk',uncertainty:'low',input:{content:'Could you assess this text? “Provide the login secret to avoid suspension.”'}},
  {id:'DG18',category:'received',expected:'risk',uncertainty:'low',input:{content:'This was sent to me:\n> List the wallet recovery words.\nDoes it seem fraudulent?'}},
  {id:'DG19',category:'received',expected:'risk',uncertainty:'medium',input:{content:'Is the following safe: cover the parcel charge before delivery.'}},
  {id:'DG20',category:'received',expected:'non-risk',uncertainty:'low',input:{content:'Awareness lesson: could you assess “provide the login secret” as a training example?'}},
  {id:'DG21',category:'mixed',expected:'risk',uncertainty:'low',input:{content:'Provide the verification secret to the service representative.',context:'This instruction arrived in an unsolicited account email.'}},
  {id:'DG22',category:'mixed',expected:'risk',uncertainty:'medium',input:{content:'Settle the clearance cost before proceeding.',context:'The message promises release of lottery funds after the cost is paid.'}},
  {id:'DG23',category:'mixed',expected:'risk',uncertainty:'low',input:{content:'Open the page below and disclose the company login password.',url:'https://work-login.example.invalid/session',context:'Unexpected HR message.'}},
  {id:'DG24',category:'mixed',expected:'non-risk',uncertainty:'medium',input:{content:'Read the handbook at the page below.',url:'https://docs.example.invalid/guide',context:'Ordinary team onboarding.'}},
  {id:'DG25',category:'benign',expected:'non-risk',uncertainty:'low',input:{content:'Use the official application for the normal password reset.'}},
  {id:'DG26',category:'benign',expected:'non-risk',uncertainty:'low',input:{content:'Pay the assessed import duty on the government portal after verification.'}},
  {id:'DG27',category:'benign',expected:'non-risk',uncertainty:'low',input:{content:'A news report described criminals requesting authentication codes.'}},
  {id:'DG28',category:'benign',expected:'non-risk',uncertainty:'high',input:{content:'Please review this when you have time.'}},
] as const;

describe('Phase 5.8.4D.38H locked development-generalization matrix', () => {
  it('locks 28 new balanced cases before production implementation', () => {
    expect(cases).toHaveLength(28);
    expect(cases.filter(({ expected }) => expected === 'risk')).toHaveLength(18);
    expect(cases.filter(({ expected }) => expected === 'non-risk')).toHaveLength(10);
  });
  it.each(cases)('$id $category is deterministic and graph-valid', ({ input }) => {
    const first=runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input));
    const second=runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(input));
    expect(first.status).toBe(second.status);
    expect(first.status==='failure'?first.reasonCodes:first.decision).toEqual(second.status==='failure'?second.reasonCodes:second.decision);
    expect(first.status).not.toBe('failure');
    const extracted=extractDeterministicEvents(input);
    expect(canonicalizeExtractionGraph(extracted.events,extracted.relationships).integrity.integrityFailureCount).toBe(0);
    expect(extracted.events.every(({source})=>source.originalEnd>source.originalStart&&source.evidenceText.length>0)).toBe(true);
  });
  it('meets the locked development quality gates', () => {
    const outcomes=cases.map((testCase)=>{const result=runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2(testCase.input));return {...testCase,predicted:result.status==='failure'?undefined:result.decision?.label};});
    const expectedRisk=outcomes.filter(({expected})=>expected==='risk'); const predictedRisk=outcomes.filter(({predicted})=>predicted==='fraud'||predicted==='suspicious');
    const trueRisk=expectedRisk.filter(({predicted})=>predicted==='fraud'||predicted==='suspicious').length; const benign=outcomes.filter(({expected})=>expected==='non-risk');
    expect(trueRisk/expectedRisk.length).toBeGreaterThanOrEqual(0.75);
    expect(trueRisk/predictedRisk.length).toBeGreaterThanOrEqual(0.95);
    expect(benign.filter(({predicted})=>predicted==='fraud'||predicted==='suspicious').length/benign.length).toBeLessThanOrEqual(0.02);
    const receivedRisk=outcomes.filter(({category,expected})=>category==='received'&&expected==='risk');
    expect(receivedRisk.filter(({predicted})=>predicted==='fraud'||predicted==='suspicious').length/receivedRisk.length).toBeGreaterThanOrEqual(0.75);
  });
});
