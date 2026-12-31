/**
 * The notices of a request, each told as its reader reads it (VAN-3155).
 * Whoever reads the request whole is told what the rules in notices.ts say
 * of the event. Anyone else it names (its asker, a person it asks, a
 * watcher) is told what the same rules say of the event's public form, and
 * nothing at all of an event the public view does not show. A stakeholder
 * who watches a roadmap item is told of it the same way.
 */
import { RESTRICTED } from '../authz.ts';
import type { BaseKind } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { noticesOf, type Notice, type NoticeInput } from './notices.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { askerOf, publicLog, shownLabels, type PublicReader } from './public-log.ts';
import { stakeholderSql } from './sql-rules.ts';
import type { EventData, ItemState } from './state.ts';

/** The kinds whose readers may read a public view alone. */
const PUBLIC: ReadonlySet<BaseKind | undefined> = new Set(['request', 'roadmap-item']);

/** The people among `people` who read an item whole: its space's own, and those it names for more than its public view. On a roadmap item everyone but the space's stakeholders, who read it in public; on any other item, everyone. */
export async function wholeAmong(db: Db, def: KindDef, item: Pick<ItemState, 'id' | 'workspaceId'>, people: readonly string[]): Promise<Set<string>> {
  const root = rootOf(def);
  if (!PUBLIC.has(root) || !people.length) return new Set(people);
  const rows = await db.query<{ id: string }>(
    `select u.id from users u join workspaces w on w.id = $2
      where u.id = any($3::text[]) and (
        (u.system_role = 'platform' and w.level is distinct from '${RESTRICTED}')
        or w.owner_user_id = u.id
        or exists (select 1 from grants g where g.workspace_id = w.id and (
             (g.subject_kind = 'org' and g.subject_id = u.org_id)
          or (g.subject_kind = 'user' and g.subject_id = u.id)
          or (g.subject_kind = 'team' and exists (select 1 from team_members m where m.team_id = g.subject_id and m.user_id = u.id))))
        or exists (select 1 from item_named n where n.item_id = $1 and n.reads = 'whole' and (
             (n.subject_kind = 'user' and n.subject_id = u.id)
          or (n.subject_kind = 'team' and exists (select 1 from team_members m where m.team_id = n.subject_id and m.user_id = u.id))))${root === 'request' ? '' : ` or not ${stakeholderSql('$2', 'u.id')}`})`,
    [item.id, item.workspaceId, [...new Set(people)]],
  );
  return new Set(rows.map((r) => r.id));
}

/** Notices with only the people `keep` holds; one left with nobody goes. */
const only = (notices: readonly Notice[], keep: (user: string) => boolean): Notice[] => notices.map((n) => ({ ...n, to: n.to.filter(keep) })).filter((n) => n.to.length > 0);

/** An event as one public reader is told of it, or none where their view does not show it. */
async function shownTo(db: Db, item: ItemState, data: EventData, r: PublicReader): Promise<EventData | undefined> {
  const events = (await publicLog(db, item, r)).events;
  const shown = events.find((e) => (data.type === 'asked' ? e.data.type === 'asked' && e.data.id === data.id : e.position === item.position))?.data;
  if (!shown || shown.type !== data.type) return undefined;
  // Whom a question asks is not on the view, and decides who is told they are asked.
  return shown.type === 'asked' && data.type === 'asked' ? { ...shown, to: data.to } : shown;
}

/** The notices one event makes, each reader's as they read the item. */
export async function readersNotices(db: Db, input: NoticeInput): Promise<Notice[]> {
  const all = noticesOf(input);
  const { def, after, data, actor } = input;
  if (!PUBLIC.has(rootOf(def))) return all;
  const people = [...new Set(all.flatMap((n) => n.to))];
  const whole = await wholeAmong(db, def, after, people);
  const out = only(all, (u) => whole.has(u));
  const others = people.filter((u) => !whole.has(u));
  if (!others.length) return out;
  const teams = new Map<string, string[]>();
  for (const t of await db.query<{ team_id: string; user_id: string }>('select team_id, user_id from team_members where user_id = any($1::text[])', [others])) teams.set(t.user_id, [...(teams.get(t.user_id) ?? []), t.team_id]);
  const declined = data.type === 'moved' && def.moves.some((m) => m.from === data.from && m.to === data.to && m.label === 'decline');
  for (const user of others) {
    const shown = await shownTo(db, after, data, { userId: user, teamIds: teams.get(user) ?? [] });
    if (!shown) continue;
    const { mentioned: _mentioned, line, ...rest } = input;
    const asker = askerOf(def, after);
    const label = actor.userId !== null && actor.userId === asker && user !== asker ? 'The asker' : actor.label;
    out.push(...only(noticesOf({ ...rest, data: shown, after: { ...after, labels: shownLabels(def, after.labels) }, actor: { ...actor, label }, ...(line && declined ? { line } : {}) }), (u) => u === user));
  }
  return out;
}

/** The spaces among `ids` whose work a request's asker is told of by its state alone: a restricted one, and a person's own. */
export async function quietSpaces(db: Db, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  return new Set((await db.query<{ id: string }>(`select id from workspaces where id = any($1::text[]) and (level = '${RESTRICTED}' or kind = 'personal')`, [[...new Set(ids)]])).map((r) => r.id));
}
