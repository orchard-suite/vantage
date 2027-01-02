/**
 * The mail a request holds (VAN-3155 point 15): each one it was filed from
 * or answered by, known by its Message-ID, so a mail that answers one of
 * them joins that request in place of filing a second.
 *
 * A Message-ID is no secret: anyone who holds a mail can name it. So a match
 * says which request a person's own words go on, and lets them read nothing.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { sha256 } from '../crypto.ts';
import { maybe, type Db } from '../db/db.ts';
import { membersOf, namedBy } from './gate.ts';
import { TITLE_MAX } from './item-limits.ts';
import { kindById } from './kinds.ts';
import { commit, type WriteAnswer } from './write.ts';

/** A mail's subject with no Re: or Fwd: before it. */
export const bareSubject = (subject: string): string => subject.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '').replace(/\s+/g, ' ').trim();

/** A mail's subject as a request's title; where it has none, how its words start. */
export function mailTitle(subject: string, text: string): string {
  const title = bareSubject(subject) || (text.split('\n').find((l) => l.trim()) ?? '').trim();
  return title.length <= TITLE_MAX ? title : `${title.slice(0, TITLE_MAX - 1).trimEnd()}…`;
}

/** Keeps a mail as one of an item's; one already kept stays where it is. */
export async function keepMail(db: Db, orgId: string, itemId: string, messageId: string): Promise<void> {
  await db.query('insert into item_mails (org_id, mail, item_id) values ($1, $2, $3) on conflict (org_id, mail) do nothing', [orgId, await sha256(messageId), itemId]);
}

/** The item that holds the nearest of these mails, by id; the one that stays where it was closed as a duplicate. Undefined when none is held, or its item was discarded or is in a space out of service. */
export async function itemOfMail(db: Db, orgId: string, messageIds: readonly string[]): Promise<string | undefined> {
  if (!messageIds.length) return undefined;
  const hashes = await Promise.all(messageIds.map((id) => sha256(id)));
  const row = await maybe<{ id: string }>(
    db,
    `select i.id from item_mails m
       join items f on f.id = m.item_id
       left join item_links l on l.item_id = f.id and l.rel = 'duplicates' and f.class in ('done', 'parked')
       join items i on i.id = coalesce(l.target, f.id)
       join workspaces w on w.id = i.workspace_id and w.disabled_at is null
      where m.org_id = $1 and m.mail = any($2::text[])
      order by array_position($2::text[], m.mail) limit 1`,
    [orgId, hashes],
  );
  return row?.id;
}

/** The words of someone on the thread who does not read the request: a public note of theirs. Its answer says nothing of the request. */
export async function noteFromThread(ctx: AppContext, sender: Principal, itemId: string, text: string, key: string): Promise<WriteAnswer> {
  const row = await maybe<{ kind_id: string }>(ctx.db, 'select kind_id from item_rows where id = $1', [itemId]);
  const kind = (row && (await kindById(ctx.db, row.kind_id)))!;
  const members = await membersOf(ctx.db, sender.orgId, kind.definition);
  return commit({ ctx, p: sender, key, plain: true, byMail: true }, itemId, (_tx, before) => Promise.resolve({ events: [{ id: itemId, data: { type: 'noted', text, audience: 'public', mailed: true } }], line: `noted on ${before!.key}`, key: before!.key, named: (x) => namedBy(kind.definition, x, members) }));
}
