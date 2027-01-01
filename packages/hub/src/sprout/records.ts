/**
 * How an organization keeps Sprout's conversations (VAN-5029): private, the
 * default, where nobody else reads one and a delete is final; or records,
 * which adds a floor on the time a conversation is kept, holds that stop a
 * delete, and compliance readers whose every look is logged. An admin sets
 * it at `sprout`, under `records`. A conversation is kept when the hub was
 * in records mode as it began (the database marks it so), and only a kept
 * one is ever kept past a delete or open to a reader.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { orgSetting } from '../org-settings.ts';
import { badRequest } from '../http.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const RecordsSchema = z
  .object({
    mode: z.enum(['private', 'records']).default('private').describe('private: nobody else reads a conversation and a delete is final. records: the floor, holds, and readers below hold, for conversations that begin from now on'),
    floor_days: z.number().int().min(0).max(36_500).default(0).describe('In records mode, the fewest days a conversation is kept after it was last touched, whatever its person deletes'),
    readers: z.array(z.string().email()).max(50).default([]).describe('People who may search and read kept conversations, each look logged with why; being an admin is not enough'),
    holds: z
      .array(
        z
          .object({
            person: z.string().email().optional().describe('Hold this person’s kept conversations; none holds everyone’s'),
            from: z.string().regex(DAY, 'YYYY-MM-DD').optional().describe('Hold conversations touched on or after this day'),
            to: z.string().regex(DAY, 'YYYY-MM-DD').optional().describe('Hold conversations begun on or before this day'),
            why: z.string().min(1).max(300).describe('The matter the hold is for'),
          })
          .strict(),
      )
      .max(200)
      .default([])
      .describe('Nothing kept that a hold covers is deleted until the hold is taken out'),
  })
  .strict();
export type RecordsText = z.output<typeof RecordsSchema>;

/** A hold as kept: the person by id. */
export interface Hold {
  readonly user_id?: string;
  readonly from?: string;
  readonly to?: string;
  readonly why: string;
}

/** The records settings as kept: people by id, so a changed address keeps them. */
export interface Records {
  readonly mode: 'private' | 'records';
  readonly floor_days: number;
  readonly readers: readonly string[];
  readonly holds: readonly Hold[];
}

export const PRIVATE: Records = { mode: 'private', floor_days: 0, readers: [], holds: [] };

/** The organization's records settings; private when it set none. */
export async function recordsSettings(db: Db, orgId: string): Promise<Records> {
  const s = (await orgSetting(db, orgId, 'sprout')) as { records?: Records } | undefined;
  return s?.records ?? PRIVATE;
}

/** The settings as their text: people by address. */
export async function recordsText(db: Db, orgId: string, r: Records): Promise<RecordsText> {
  const ids = [...new Set([...r.readers, ...r.holds.flatMap((h) => (h.user_id ? [h.user_id] : []))])];
  const rows = ids.length ? await db.query<{ id: string; email: string | null; subject: string }>('select id, email, subject from users where org_id = $1 and id = any($2::text[])', [orgId, ids]) : [];
  const address = new Map(rows.map((u) => [u.id, u.email ?? u.subject]));
  return {
    mode: r.mode,
    floor_days: r.floor_days,
    readers: r.readers.flatMap((id) => (address.has(id) ? [address.get(id)!] : [])),
    holds: r.holds.map((h) => ({ ...(h.user_id ? { person: address.get(h.user_id) ?? h.user_id } : {}), ...(h.from ? { from: h.from } : {}), ...(h.to ? { to: h.to } : {}), why: h.why })),
  };
}

/** The text's people by id, refusing an address that is nobody in the organization. */
export async function recordsFromText(db: Db, orgId: string, t: RecordsText): Promise<Records> {
  const emails = [...new Set([...t.readers, ...t.holds.flatMap((h) => (h.person ? [h.person] : []))].map((e) => e.toLowerCase()))];
  const rows = emails.length ? await db.query<{ id: string; email: string }>('select id, lower(email) as email from users where org_id = $1 and lower(email) = any($2::text[])', [orgId, emails]) : [];
  const id = new Map(rows.map((u) => [u.email, u.id]));
  const of = (email: string): string => {
    const found = id.get(email.toLowerCase());
    if (!found) throw badRequest(`records: ${email} is nobody in this organization`);
    return found;
  };
  for (const h of t.holds) if (h.from && h.to && h.from > h.to) throw badRequest(`records: the hold "${h.why}" ends before it starts`);
  return {
    mode: t.mode,
    floor_days: t.floor_days,
    readers: [...new Set(t.readers.map(of))],
    holds: t.holds.map((h) => ({ ...(h.person ? { user_id: of(h.person) } : {}), ...(h.from ? { from: h.from } : {}), ...(h.to ? { to: h.to } : {}), why: h.why })),
  };
}

/**
 * The condition, on a conversation row `c`, that no hold covers it, for
 * holds passed as JSON in the parameter numbered `param`. A hold covers a
 * kept conversation of its person (or anyone's, with none) touched on or
 * after its first day and begun on or before its last.
 */
export const NOT_HELD = (param: number): string =>
  `not exists (select 1 from jsonb_to_recordset($${param}::jsonb) as h(user_id text, "from" date, "to" date)
     where (h.user_id is null or h.user_id = c.user_id) and (h."from" is null or c.updated_at >= h."from") and (h."to" is null or c.created_at < h."to" + 1))`;

/**
 * How a person's conversations are kept, for their agent to answer from when
 * they ask (`chats/keeping`). No page shows it (VAN-5029).
 */
export function keepingFacts(r: Records, keepDays: number, here?: { readonly kept: boolean }): string {
  const kept = [
    'The organization names readers who may search and read it, each time with a reason.',
    'When its person deletes it, it leaves their list at once, and the hub still keeps it. While a hold covers it, it is not deleted at all.',
    `The hub deletes one that is deleted by its person, or untouched for ${keepDays} days${r.floor_days ? `, but not before ${r.floor_days} days after it was last touched` : ', at its next daily clean-up'}.`,
  ];
  const open = ['Nobody else reads it in Vantage.', `When its person deletes it, the hub deletes it. The hub also deletes one untouched for ${keepDays} days.`];
  const part = (title: string, lines: readonly string[]): string[] => [`## ${title}`, '', ...lines.map((l) => `- ${l}`), ''];
  return [
    '# How your person\'s chats are kept',
    '',
    'For when they ask. Answer what they ask from these facts, and never deny one. Do not bring it up yourself.',
    '',
    ...(here ? [`This chat is ${here.kept ? 'kept as a record' : 'not kept as a record'}.`] : []),
    `A chat begun now is ${r.mode === 'records' ? 'kept as a record' : 'not kept as a record'}. Each chat stays as it was when it began, so an older one may differ.`,
    '',
    ...part('A chat kept as a record', kept),
    ...part('A chat not kept as a record', open),
    ...part('In both', [
      'When a person tells Sprout an answer was wrong, the hub may keep one sentence of its own about what was wrong, with no name and no quote.',
      'When a person has Sprout study how they write, the hub keeps what it found about their style, and not their messages.',
      'An agent that runs on a person\'s own computer, and the apps its tools reach, keep what they keep by their own rules.',
    ]),
  ].join('\n');
}
