/**
 * The types of request a kind built on `request` takes (VAN-3155): a list
 * in the kind block, never a kind for each. A type says what sort of ask it
 * is, which of the kind's labels its form asks, who owns a new one, who
 * approves one before the team may accept it, whether its requests are
 * open, and whether an action in the catalog fulfils them (VAN-3163).
 */
import { z } from 'zod';
import { CHOICE_HINT_MAX } from './schema-labels.ts';

/** What sort of ask a type is: a question wants an answer, a problem a fix, and a change is weighed against what the program wrote down. */
export const REQUEST_NATURES = ['question', 'problem', 'change'] as const;
export type RequestNature = (typeof REQUEST_NATURES)[number];

/** Whether a word names a person by email or a team as `team:<slug>`. */
const namesOne = (w: string): boolean => /^team:[a-z0-9][a-z0-9-]*$/.test(w) || z.email().safeParse(w).success;

/** How a type names the approver its asker picks: `label:<name>`, one of the text labels the type asks. */
export const APPROVER_LABEL = 'label:';

const RequestTypeSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_-]*$/, 'lower case letters, digits, underscores, and hyphens').describe('What the type label holds: access, new-report'),
    title: z.string().min(1).max(60).optional().describe('The type as people read it: Access to a tool. Its name in words when it names none'),
    hint: z.string().min(1).max(CHOICE_HINT_MAX).optional().describe('One sentence that tells an asker when to pick it'),
    nature: z.enum(REQUEST_NATURES).describe('What sort of ask it is: a question wants an answer, a problem a fix, a change something new. Only a change is weighed against what the program wrote down'),
    asks: z.array(z.string().min(1)).optional().describe('The labels its form asks, in order, each one the kind has. A filer sets these and no others'),
    owner: z.string().refine(namesOne, 'a person by email, or a team as team:<slug>').optional().describe('Who owns a new request of the type: a person by email, or team:<slug>. With none, the scope\'s steward does, as for any item'),
    approvers: z
      .array(z.string().refine((w) => namesOne(w) || /^label:[a-z][a-z0-9_-]*$/.test(w), 'a person by email, a team as team:<slug>, or label:<name> for the person the asker names in that label'))
      .min(1)
      .optional()
      .describe('Who approves each request of the type before it may be accepted: people by email, teams as team:<slug>, and label:<name> for the person the asker names in that text label, one the type asks. Each is asked once, approve or decline, and a decline declines the request. The person who asked never approves their own'),
    reply_approvers: z
      .array(z.string().refine((w) => namesOne(w) || /^label:[a-z][a-z0-9_-]*$/.test(w), 'a person by email, a team as team:<slug>, or label:<name> for the person the asker names in that label'))
      .min(1)
      .optional()
      .describe('Who approves each public reply to a request of the type before it is sent, named as approvers are. Every public reply waits as a draft, each of them is asked about its words, and Send goes through once every one said yes. A no holds the draft until its words change, and never declines the request'),
    open: z.boolean().optional().describe('Whether its requests are open for others to see. They are private when it does not say'),
    answers: z.boolean().optional().describe('Whether the triage job answers a new request of the type at once from the space\'s help pages (VAN-3155). Only a question takes it. What no help page answers waits for the team, as it does without it'),
    fulfilled_by: z.enum(['action']).optional().describe('What fulfils its requests: action when accepting one starts an action in the catalog. Which action is chosen on the type\'s page and kept in the catalog, never here. Without it, a person names the work a request becomes'),
  })
  .strict();

export const RequestTypesSchema = z.array(RequestTypeSchema).min(1);
export type RequestTypeBlock = z.infer<typeof RequestTypeSchema>;
