/**
 * The form an organization asks its people (VAN-5096): the cards turned
 * off, the questions an admin added, and the ways of talking the
 * organization already sets for everyone, which each person's page shows as
 * set. A person's answers are theirs and never pass through here.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden } from '../http.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import { can } from '../roles.ts';
import { enqueue } from '../worker/jobs.ts';
import { CARDS, FORM_START, TALK_IDS, type Form } from './fields.ts';

const KEY = 'sprout-form';
/** The card a person writes their voice on is turned on and off here too, though its words are kept apart (voice/). */
export const VOICE_CARD = 'voice';
const CARD_IDS = [...CARDS.map((c) => c.id), VOICE_CARD];

const QuestionSchema = z
  .object({
    id: z.string().regex(/^q-[a-z0-9-]{1,36}$/, 'q- and a short name in lower case'),
    card: z.enum(['about', 'mail', 'work', 'week']),
    kind: z.enum(['switch', 'text']),
    label: z.string().trim().min(3).max(120),
    writes: z.string().trim().min(3).max(300),
    off: z.boolean().optional(),
  })
  .strict();

export const FormSchema = z
  .object({
    off: z.array(z.string().refine((c) => CARD_IDS.includes(c), 'a card by its name')).max(CARD_IDS.length).default([]),
    questions: z.array(QuestionSchema).max(60).default([]),
    everyone: z.array(z.string().refine((t) => TALK_IDS.includes(t), 'a way of talking by its name')).max(TALK_IDS.length).default([]),
  })
  .strict();

/** The organization's form; one it never set, or that no longer reads, asks what Vantage ships. */
export async function sproutForm(db: Db, orgId: string): Promise<Form> {
  const r = FormSchema.safeParse((await orgSetting(db, orgId, KEY)) ?? {});
  return r.success ? r.data : FORM_START;
}

/** Keeps the form an admin sends, whole. */
export async function writeSproutForm(ctx: AppContext, p: Principal, input: unknown): Promise<Form> {
  if (!can(p, 'sprout', 'act')) throw forbidden("only an admin changes your organization's Sprout form");
  const r = FormSchema.safeParse(input);
  if (!r.success) throw badRequest(`the form does not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'form'}: ${i.message}`).join('; ')}`);
  const ids = r.data.questions.map((q) => q.id);
  if (new Set(ids).size !== ids.length) throw badRequest('each question has a name of its own');
  const before = await sproutForm(ctx.db, p.orgId);
  await setOrgSetting(ctx.db, p.orgId, KEY, r.data);
  await enqueue(ctx.db, { orgId: p.orgId, kind: 'own-words', payload: {}, dedupeKey: `own-words:org:${p.orgId}` });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.form.set', surface: p.surface, target: KEY, details: { before, after: r.data } });
  return r.data;
}
