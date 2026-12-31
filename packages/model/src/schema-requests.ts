/**
 * The types of request a kind built on `request` takes (VAN-3155): a list
 * in the kind block, never a kind for each. A type says what sort of ask it
 * is, which of the kind's labels its form asks, who owns a new one,
 * whether its requests are open, and whether an action in the catalog
 * fulfils them (VAN-3163).
 */
import { z } from 'zod';
import { CHOICE_HINT_MAX } from './schema-labels.ts';

/** What sort of ask a type is: a question wants an answer, a problem a fix, and a change is weighed against what the program wrote down. */
export const REQUEST_NATURES = ['question', 'problem', 'change'] as const;
export type RequestNature = (typeof REQUEST_NATURES)[number];

const RequestTypeSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_-]*$/, 'lower case letters, digits, underscores, and hyphens').describe('What the type label holds: access, new-report'),
    title: z.string().min(1).max(60).optional().describe('The type as people read it: Access to a tool. Its name in words when it names none'),
    hint: z.string().min(1).max(CHOICE_HINT_MAX).optional().describe('One sentence that tells an asker when to pick it'),
    nature: z.enum(REQUEST_NATURES).describe('What sort of ask it is: a question wants an answer, a problem a fix, a change something new. Only a change is weighed against what the program wrote down'),
    asks: z.array(z.string().min(1)).optional().describe('The labels its form asks, in order, each one the kind has. A filer sets these and no others'),
    owner: z.string().refine((w) => /^team:[a-z0-9][a-z0-9-]*$/.test(w) || z.email().safeParse(w).success, 'a person by email, or a team as team:<slug>').optional().describe('Who owns a new request of the type: a person by email, or team:<slug>. With none, the scope\'s steward does, as for any item'),
    open: z.boolean().optional().describe('Whether its requests are open for others to see. They are private when it does not say'),
    fulfilled_by: z.enum(['action']).optional().describe('What fulfils its requests: action when accepting one starts an action in the catalog. Which action is chosen on the type\'s page and kept in the catalog, never here. Without it, a person names the work a request becomes'),
  })
  .strict();

export const RequestTypesSchema = z.array(RequestTypeSchema).min(1);
export type RequestTypeBlock = z.infer<typeof RequestTypeSchema>;
