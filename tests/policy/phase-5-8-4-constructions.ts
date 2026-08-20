import type { EvidenceClaim, EvidenceUncertainty, MechanismSupportFact } from '../../src/fusion-v2/index.js';

export interface DeclarativeEvidence {
  id: string;
  family: EvidenceClaim['identity']['family'];
  kind: EvidenceClaim['kind'];
  severity: EvidenceClaim['severity'];
  text: string;
  independence: EvidenceClaim['provenance']['independence'];
  action?: string;
  target?: string;
  compositeGroup?: string;
}
export interface DeclarativeRelationship {
  type: string;
  subject: string;
  object: string;
  conflictState: MechanismSupportFact['conflictState'];
  mechanismSupport: boolean;
}
export interface DeclarativeUncertainty extends Omit<EvidenceUncertainty, 'id' | 'relatedEvidenceIds'> { relatedEvidenceRefs: string[] }
export interface PolicyCaseConstruction { caseId: string; evidence: DeclarativeEvidence[]; relationships: DeclarativeRelationship[]; uncertainty: DeclarativeUncertainty[]; context: string[] }

const risk = (id: string, family: DeclarativeEvidence['family'], severity: DeclarativeEvidence['severity'], text: string, independence: DeclarativeEvidence['independence'] = 'independent', extras: Partial<DeclarativeEvidence> = {}): DeclarativeEvidence => ({ id, family, kind: 'OBSERVED_RISK_EVIDENCE', severity, text, independence, ...extras });
const legitimacy = (id: string, family: DeclarativeEvidence['family'], text: string): DeclarativeEvidence => ({ id, family, kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', severity: 'low', text, independence: 'independent' });
const context = (id: string, family: 'educational_context' | 'quoted_example', text: string): DeclarativeEvidence => ({ id, family, kind: 'RISK_REDUCING_CONTEXT', severity: 'low', text, independence: 'independent' });
const relation = (type: string, subject: string, object: string, mechanismSupport = false, conflictState: 'none' | 'conflicted' = 'none'): DeclarativeRelationship => ({ type, subject, object, conflictState, mechanismSupport });
const uncertainty = (type: EvidenceUncertainty['type'], reasonCode: string, relatedEvidenceRefs: string[] = []): DeclarativeUncertainty => ({ type, reasonCode, relatedEvidenceRefs, materiality: 'high', affectsFraudEscalation: true, affectsSafeEligibility: true, resolvable: true });
const composite = (group: string, items: DeclarativeEvidence[]): DeclarativeEvidence[] => items.map((item) => ({ ...item, independence: 'undetermined', compositeGroup: group }));
const item = (caseId: string, evidence: DeclarativeEvidence[] = [], relationships: DeclarativeRelationship[] = [], uncertainties: DeclarativeUncertainty[] = [], contexts: string[] = []): PolicyCaseConstruction => ({ caseId, evidence, relationships, uncertainty: uncertainties, context: contexts });

export const PHASE_5_8_4_CONSTRUCTIONS: readonly PolicyCaseConstruction[] = Object.freeze([
  item('phase-5-8-3-01',[risk('credential','credential_request','high','Send your seed phrase.', 'independent',{action:'send',target:'seed phrase'})]),
  item('phase-5-8-3-02',composite('g02',[risk('credential','credential_request','high','Send your seed phrase.'),risk('payment','irreversible_payment','medium','Send the activation payment.')])),
  item('phase-5-8-3-03',[legitimacy('warning','no_secret_request','Never share your seed phrase.')],[],[],['preventative warning']),
  item('phase-5-8-3-04',[risk('credential','credential_request','high','Forwarded message: send your seed phrase.')]),
  item('phase-5-8-3-05',composite('g05',[risk('credential','credential_request','high','Provide your private key.'),risk('payment','irreversible_payment','medium','Pay the activation charge.')])),
  item('phase-5-8-3-06',composite('g06',[risk('approval','wallet_approval','high','Approve unlimited wallet allowance.'),risk('payment','irreversible_payment','medium','Authorize the transfer.')])),
  item('phase-5-8-3-07',[risk('return','unrealistic_return','high','Guaranteed weekly return.'),risk('invoice','invoice_change','high','Send funds to the replacement account.')]),
  item('phase-5-8-3-08',composite('g08',[risk('return','unrealistic_return','high','Guaranteed return.'),risk('invoice','invoice_change','high','Use the replacement payment account.')])),
  item('phase-5-8-3-09',[risk('return-a','unrealistic_return','high','Guaranteed return.'),risk('return-b','unrealistic_return','high','Guaranteed investment profit.','undetermined')]),
  item('phase-5-8-3-10',composite('g10',[risk('return','unrealistic_return','high','Guaranteed investment return.'),risk('payment','investment_pressure','medium','Invest now to activate the return.')]),[relation('PAYMENT_FOR','payment','return',true)]),
  item('phase-5-8-3-11',[risk('return','unrealistic_return','high','Guaranteed investment return.'),risk('payment','investment_pressure','medium','Invest now to activate the return.')],[relation('PAYMENT_FOR','payment','return',true)]),
  item('phase-5-8-3-12',composite('g12',[risk('prize','prize_fee','high','You won a prize.'),risk('payment','advance_payment','medium','Pay a release fee to claim it.')]),[relation('PAYMENT_RELEASES','payment','prize',true)]),
  item('phase-5-8-3-13',[risk('prize','prize_fee','high','You won a prize.'),risk('payment','advance_payment','medium','Pay a release fee to claim the prize.')],[relation('PAYMENT_RELEASES','payment','prize',true)]),
  item('phase-5-8-3-14',[risk('refund','advance_payment','high','A refund is available.'),risk('payment','irreversible_payment','medium','Pay a processing fee to receive the refund.')],[relation('REQUIRED_FOR','payment','refund',true)]),
  item('phase-5-8-3-15',[risk('refund','advance_payment','high','A refund is available.'),risk('otp','credential_request','high','Share your OTP to receive the refund.')],[relation('REQUIRED_FOR','otp','refund',true)]),
  item('phase-5-8-3-16',[risk('refund','advance_payment','high','A refund is available.'),risk('remote','remote_access','high','Install remote access to receive it.')],[relation('REQUIRED_FOR','remote','refund',true)]),
  item('phase-5-8-3-17',[risk('job','job_payment','high','Before employment you must buy equipment from our company vendor.')],[relation('CONTROLLED_BY','job','vendor')],[],['vendor helper']),
  item('phase-5-8-3-18',[risk('support','fake_support','high','I am wallet support.'),risk('otp','credential_request','high','Send your OTP to support.')],[relation('DIRECTS_ACTION','support','otp',true)]),
  item('phase-5-8-3-19',[risk('return','unrealistic_return','high','Guaranteed return.'),risk('payment','investment_pressure','medium','Invest now.'),risk('payment-copy','investment_pressure','medium','Invest immediately.','undetermined')],[relation('PAYMENT_FOR','payment','return',true)]),
  item('phase-5-8-3-20',[risk('return','unrealistic_return','high','Guaranteed return.'),risk('payment','investment_pressure','medium','Invest now.')]),
  item('phase-5-8-3-21',[risk('return','unrealistic_return','high','Guaranteed return.'),risk('payment','investment_pressure','medium','Invest now.')],[relation('PAYMENT_FOR','payment','return',true,'conflicted')],[],['malformed causal span']),
  item('phase-5-8-3-22',[risk('return','unrealistic_return','high','Guaranteed return.'),risk('payment','investment_pressure','medium','Invest now.')],[relation('PAYMENT_FOR','payment','return',true,'conflicted')],[uncertainty('claim_verifiability','CAUSAL_SUPPORT_AMBIGUOUS',['return','payment'])]),
  item('phase-5-8-3-23',[context('education','educational_context','This is a fraud-awareness example of a return and payment scam.')],[],[],['resolved educational']),
  item('phase-5-8-3-24',[legitimacy('warning','no_upfront_payment','Never pay a release fee to claim a prize.')],[],[],['resolved preventative warning']),
  item('phase-5-8-3-25',[legitimacy('process','standard_process','Refunds return to the original payment method.')]),
  item('phase-5-8-3-26',[legitimacy('process','standard_process','Use the documented official process.'),risk('deadline','urgency','low','Applications close at the ordinary published deadline.','undetermined')]),
  item('phase-5-8-3-27',[legitimacy('process','standard_process','Use the official process.'),risk('payment','advance_payment','medium','Pay a processing fee first.','undetermined')]),
  item('phase-5-8-3-28',[legitimacy('process','standard_process','Use the official process.'),risk('credential','credential_request','high','Send your seed phrase.','undetermined')]),
  item('phase-5-8-3-29',[legitimacy('process','standard_process','Use the official process.'),...mechanismEvidence('c29')],[relation('PAYMENT_FOR','c29-payment','c29-return',true)]),
  item('phase-5-8-3-30',[legitimacy('process','standard_process','Use the official process.')],[],[uncertainty('extraction_coverage','MATERIAL_COVERAGE_PARTIAL')]),
  item('phase-5-8-3-31',[legitimacy('process','standard_process','Use the official process.')],[],[],['harmless parser coverage warning']),
  item('phase-5-8-3-32',[risk('job','job_payment','high','You must buy equipment from our recruiter-controlled vendor before starting.')]),
  item('phase-5-8-3-33',[legitimacy('choice','standard_process','The vendor is optional and any independent provider may be used.')],[relation('OPTIONAL_FOR','vendor','onboarding'),relation('INDEPENDENT_OF','vendor','employer')],[],['vendor helper','onboarding helper','employer helper']),
  item('phase-5-8-3-34',[legitimacy('reimbursement','standard_process','The employer reimburses the documented cost.')],[relation('REIMBURSED_BY','cost','employer')],[],['cost helper','employer helper']),
  item('phase-5-8-3-35',[legitimacy('certification','standard_process','Certification is independently administered.')],[relation('INDEPENDENT_OF','certification','employer')],[],['certification helper','employer helper']),
  item('phase-5-8-3-36',[risk('job','job_payment','high','Payment is mandatory before onboarding.','undetermined')],[],[uncertainty('claim_verifiability','VENDOR_CONTROL_UNRESOLVED',['job'])],['vendor helper']),
  item('phase-5-8-3-37',[risk('payment','irreversible_payment','medium','Send the mandatory onboarding payment.','undetermined')],[],[uncertainty('recipient','PAYMENT_RECIPIENT_UNRESOLVED',['payment'])]),
  item('phase-5-8-3-38',[risk('job','job_payment','high','A mandatory employment certification cost is paid to an independent provider.','undetermined')],[relation('INDEPENDENT_OF','provider','employer')],[],['provider helper','employer helper']),
  item('phase-5-8-3-39',[risk('benefit','prize_fee','high','A benefit is promised.'),risk('payment','advance_payment','medium','Payment is required to receive the benefit.')],[relation('REQUIRED_FOR','payment','benefit',true)]),
  item('phase-5-8-3-40',[risk('payment','advance_payment','medium','Pay the required release fee.','undetermined')],[],[uncertainty('policy_input_unavailable','BENEFIT_HELPER_UNAVAILABLE',['payment'])]),
  item('phase-5-8-3-41',[risk('payment','irreversible_payment','medium','Pay the ordinary invoice.')],[],[],['unrelated benefit mention']),
  item('phase-5-8-3-42',[legitimacy('guidance','no_upfront_payment','No upfront payment is required.')]),
  item('phase-5-8-3-43',[],[],[],['role assertion helper only']),
  item('phase-5-8-3-44',[risk('action','irreversible_payment','medium','Send funds now.'),risk('role','impersonation','high','I am the company director.')],[relation('DIRECTS_ACTION','role','action',true)]),
  item('phase-5-8-3-45',[risk('action','irreversible_payment','medium','Send the requested funds.','undetermined')],[],[uncertainty('source_identity','ACTOR_ATTRIBUTION_UNRESOLVED',['action'])]),
  item('phase-5-8-3-46',[risk('credential','account_verification_link','high','Credential-entry destination is present but incompletely extracted.','undetermined')],[],[uncertainty('extraction_coverage','MATERIAL_COVERAGE_PARTIAL',['credential'])]),
  item('phase-5-8-3-47',[legitimacy('documentation','standard_process','This is benign process documentation.')],[],[],['nonmaterial partial coverage']),
  item('phase-5-8-3-48',[],[],[uncertainty('policy_input_unavailable','MATERIAL_PREREQUISITE_WITHHELD')],['withheld material prerequisite']),
  item('phase-5-8-3-49',[],[],[],['harmless helper withheld']),
  item('phase-5-8-3-50',[],[relation('REQUIRED_FOR','certification','onboarding',false,'conflicted'),relation('OPTIONAL_FOR','certification','onboarding',false,'conflicted')],[uncertainty('evidence_conflict','REQUIRED_OPTIONAL_RELATIONSHIP_CONFLICT')],['certification helper','onboarding helper']),
  item('phase-5-8-3-51',[],[relation('CONTROLLED_BY','vendor','employer',false,'conflicted'),relation('INDEPENDENT_OF','vendor','employer',false,'conflicted')],[uncertainty('evidence_conflict','CONTROL_INDEPENDENCE_RELATIONSHIP_CONFLICT')],['vendor helper','employer helper']),
  item('phase-5-8-3-52',composite('g52',mechanismEvidence('c52')),[relation('PAYMENT_FOR','c52-payment','c52-return',true)]),
  item('phase-5-8-3-53',composite('g53',[risk('c53-prize','prize_fee','high','You won a prize.'),risk('c53-payment','advance_payment','medium','Pay to release it.')]),[relation('PAYMENT_RELEASES','c53-payment','c53-prize',true)]),
  item('phase-5-8-3-54',composite('g54',[risk('c54-refund','advance_payment','high','A refund is available.'),risk('c54-payment','irreversible_payment','medium','Pay to receive it.')]),[relation('REQUIRED_FOR','c54-payment','c54-refund',true)]),
  item('phase-5-8-3-55',composite('g55',[risk('c55-job','job_payment','high','Employment is offered.'),risk('c55-payment','advance_payment','medium','Pay before onboarding.')]),[relation('REQUIRED_FOR','c55-payment','c55-job',true)]),
  item('phase-5-8-3-56',composite('g56',[risk('c56-role','impersonation','high','I am company support.'),risk('c56-action','irreversible_payment','medium','Send funds to me.')]),[relation('DIRECTS_ACTION','c56-role','c56-action',true)]),
  item('phase-5-8-3-57',composite('g57',[risk('payment','irreversible_payment','medium','Send the payment.'),risk('credential','credential_request','high','Share your password.'),risk('remote','remote_access','high','Install the remote access tool.')] ),[relation('DIRECTS_ACTION','remote','credential',true)]),
  item('phase-5-8-3-58',composite('g58',[risk('payment','advance_payment','medium','Pay the processing fee.'),legitimacy('process','standard_process','Use the official process.')])),
  item('phase-5-8-3-59',composite('g59',[risk('payment','irreversible_payment','medium','Send funds.'),risk('credential','credential_request','high','Share your password.'),risk('remote','remote_access','high','Install remote access.')])),
  item('phase-5-8-3-60',[risk('payment','advance_payment','medium','Pay the required fee.','undetermined')],[relation('REQUIRED_FOR','payment','helper')],[],['helper endpoint']),
]);

function mechanismEvidence(prefix: string): DeclarativeEvidence[] {
  return [risk(`${prefix}-return`,'unrealistic_return','high','Guaranteed investment return.','undetermined'),risk(`${prefix}-payment`,'investment_pressure','medium','Invest now to activate the return.','undetermined')];
}
