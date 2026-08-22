import { z } from 'zod';
import { telegraphHttpResponseSchema } from './http.js';
import { telegraphTransportRequestEnvelopeSchema } from './transport-contracts.js';

const jobIdSchema = z.string().regex(/^job-[1-9]\d{0,15}$/);

export const telegraphWorkerRequestSchema = z.object({
  kind: z.literal('ANALYZE'),
  jobId: jobIdSchema,
  request: telegraphTransportRequestEnvelopeSchema,
}).strict();
export type TelegraphWorkerRequest = z.infer<typeof telegraphWorkerRequestSchema>;

export const telegraphWorkerResponseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('RESULT'), jobId: jobIdSchema, response: telegraphHttpResponseSchema }).strict(),
  z.object({ kind: z.literal('FAILURE'), jobId: jobIdSchema }).strict(),
]).pipe(z.union([
  z.object({ kind: z.literal('RESULT'), jobId: jobIdSchema, response: telegraphHttpResponseSchema }).strict(),
  z.object({ kind: z.literal('FAILURE'), jobId: jobIdSchema }).strict(),
]));
export type TelegraphWorkerResponse = z.infer<typeof telegraphWorkerResponseSchema>;
