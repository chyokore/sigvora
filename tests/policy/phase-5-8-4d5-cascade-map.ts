export interface D5CascadeAssertion { caseId:string; mismatchField:'reviewRecommended'|'confidenceLimited'; dependsOn:readonly string[] }
export const PHASE_5_8_4D5_CASCADE_MAP: readonly D5CascadeAssertion[] = Object.freeze([
  {caseId:'phase-5-8-3-09',mismatchField:'confidenceLimited',dependsOn:['duplicate construction correction']},
  {caseId:'phase-5-8-3-20',mismatchField:'reviewRecommended',dependsOn:['missing uncertainty','mechanism runtime defect']},
  {caseId:'phase-5-8-3-20',mismatchField:'confidenceLimited',dependsOn:['missing uncertainty']},
  {caseId:'phase-5-8-3-21',mismatchField:'reviewRecommended',dependsOn:['missing uncertainty','mechanism runtime defect']},
  {caseId:'phase-5-8-3-21',mismatchField:'confidenceLimited',dependsOn:['missing uncertainty']},
  {caseId:'phase-5-8-3-26',mismatchField:'confidenceLimited',dependsOn:['compatibility-policy defect']},
  {caseId:'phase-5-8-3-32',mismatchField:'reviewRecommended',dependsOn:['construction/protection correction']},
]);

