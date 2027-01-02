/**
 * The notices of a request, each told as its reader reads it (VAN-3155).
 * Whoever follows it is told each public step (request-steps.ts), and its
 * owner and holders each word an asker adds. Beside those, whoever reads
 * the request whole is told what the rules in notices.ts say of the event,
 * and anyone else it names what the same rules say of the event's public
 * form: nothing at all of an event the public view does not show. One
 * event tells a person of a request once: a move that waits on them stands
 * for the step, and the step stands for any other news of it. A
 * stakeholder who watches a roadmap item is told of it by its public form
 * too, and takes no steps: those are a request's.
 */
import { RESTRICTED } from '../authz.ts';
import type { BaseKind } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { noticesOf, type Notice, type NoticeInput } from './notices.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { askingOf, publicLog, shownLabels, type PublicReader } from './public-log.ts';
import { askerCalled, isAsker } from './asker-shape.ts';
import { askersWords, broughtIn, mayStep, stepOf } from './request-steps.ts';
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

/** An event as one public reader is told of it, or none where their view does not show it. A note that turns public is told as the note it opens. */
async function shownTo(db: Db, item: ItemState, data: EventData, r: PublicReader): Promise<EventData | undefined> {
  const events = (await publicLog(db, item, r)).events;
  if (data.type === 'note-audience') {
    const opened = events.find((e) => e.position === data.note)?.data;
    if (opened?.type === 'noted') return opened;
    return opened?.type === 'moved' && opened.note ? { type: 'noted', text: opened.note, audience: 'public' } : undefined;
  }
  // A new item and a move are always on the view, and either may set more in the same act, so the newest one up to here is this one.
  const always = data.type === 'created' || data.type === 'moved';
  const shown = events.findLast((e) => (data.type === 'asked' ? e.data.type === 'asked' && e.data.id === data.id : always ? e.data.type === data.type && e.position <= item.position : e.position === item.position))?.data;
  if (!shown || shown.type !== data.type) return undefined;
  // Whom a question asks is not on the view, and decides who is told they are asked.
  return shown.type === 'asked' && data.type === 'asked' ? { ...shown, to: data.to } : shown;
}

/** The notices one event makes, each reader's as they read the item. */
export async function readersNotices(db: Db, input: NoticeInput): Promise<Notice[]> {
  const all = noticesOf(input);
  const { def, before, after, data, actor } = input;
  const root = rootOf(def);
  if (!PUBLIC.has(root)) return all;
  const request = root === 'request';
  const asking = askingOf(def, after);
  // Nobody is told of what they did, save by an agent of theirs that asks them.
  const self = actor.person || data.type !== 'asked' ? actor.userId : null;
  const followers = request && mayStep(data) ? after.watchers.filter((u) => u !== self) : [];
  const words = request ? only(askersWords(input), (u) => u !== actor.userId) : [];
  const people = [...new Set([...all, ...words].flatMap((n) => n.to).concat(followers))];
  const whole = await wholeAmong(db, def, after, people);
  const teams = new Map<string, string[]>();
  for (const t of people.length ? await db.query<{ team_id: string; user_id: string }>('select team_id, user_id from team_members where user_id = any($1::text[])', [people]) : []) teams.set(t.user_id, [...(teams.get(t.user_id) ?? []), t.team_id]);
  const declined = data.type === 'moved' && def.moves.some((m) => m.from === data.from && m.to === data.to && m.label === 'decline');
  const { mentioned: _mentioned, line, ...rest } = input;
  const cited = line && declined ? { line } : {};
  const news = only(all, (u) => whole.has(u));
  const steps: Notice[] = [];
  for (const user of people.filter((u) => followers.includes(u) || !whole.has(u))) {
    const teamIds = teams.get(user) ?? [];
    const shown = await shownTo(db, after, data, { userId: user, teamIds });
    if (!shown) continue;
    const who = askerCalled(asking, actor.userId) ?? (actor.name ?? actor.label);
    const open = { ...after, labels: shownLabels(def, after.labels) };
    if (!whole.has(user)) news.push(...only(noticesOf({ ...rest, data: shown, after: open, actor: { ...actor, label: who }, ...cited }), (u) => u === user));
    if (!followers.includes(user)) continue;
    const asked = shown.type === 'asked' && shown.to.some((o) => (o.kind === 'user' ? o.id === user : teamIds.includes(o.id)));
    const step = stepOf({ def, before, after: open, data: shown, who, byHub: actor.hub === true, yours: user === asking.askerId, asks: isAsker(asking, user), asked, ...cited, ...(input.shipped ? { shipped: input.shipped } : {}), ...(input.solves?.has(user) ? { solves: input.solves.get(user)! } : {}) });
    if (step) steps.push({ ...step, ...(data.type === 'note-audience' ? { once: `opened:${after.id}:${data.note}` } : {}), kind: 'request', to: [user], follows: after.id });
  }
  const told = (notices: readonly Notice[]): Set<string> => new Set(notices.flatMap((n) => n.to));
  const waits = news.filter((n) => n.kind === 'waiting');
  const stepped = only(steps, (u) => !told(waits).has(u));
  const said = only(words, (u) => !told([...waits, ...stepped]).has(u));
  return [...broughtIn(input), ...waits, ...stepped, ...said, ...only(news.filter((n) => n.kind !== 'waiting'), (u) => !told([...stepped, ...said]).has(u))];
}

/** The spaces among `ids` whose work a request's asker is told of by its state alone: a restricted one, and a person's own. */
export async function quietSpaces(db: Db, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  return new Set((await db.query<{ id: string }>(`select id from workspaces where id = any($1::text[]) and (level = '${RESTRICTED}' or kind = 'personal')`, [[...new Set(ids)]])).map((r) => r.id));
}
