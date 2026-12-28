/**
 * A picture a person pasted, as a write names it: it is in the person's own
 * store already, by its bytes' hash (VAN-5068). A comment holds it there;
 * an answer takes it onto its item (`tracking/answer-pictures.ts`).
 */
import { z } from 'zod';
import type { CommentPicture } from './contract.ts';

export const Picture = z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(200), mimeType: z.string().min(1).max(100), size: z.number().int().positive() }).strict() satisfies z.ZodType<CommentPicture>;
