import { z } from 'zod';
import { INPUT_LIMITS } from './config.js';

export const analyzeInputSchema = z.object({
  content: z.string().trim().min(1).max(INPUT_LIMITS.content).optional(),
  url: z.string().trim().url().max(INPUT_LIMITS.url).optional(),
  context: z.string().trim().max(INPUT_LIMITS.context).optional(),
  mode: z.enum(['deterministic', 'llm', 'hybrid']).default('deterministic'),
}).strict().refine((value) => Boolean(value.content || value.url), {
  message: 'At least content or url must be provided',
});
