/**
 * A desk's team (VAN-5108 points 3 and 4): who has the hub open, who is
 * away and who covers, what each person has, how much they got through
 * today, and what needs the manager. What the hub itself knows comes with
 * the page; the calls come after it (team-calls.ts). How much a person did
 * in a day is open to the whole desk. What needs a manager is read for the
 * manager alone.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { dayOf, instantOf, minuteText } from '../day.ts';
import { THERE_SECONDS } from '../notify/on-page.ts';
import { NOT_SOLVED } from '../tracking/hub-questions.ts';
import { ownerLabels } from '../tracking/owner.ts';
import { STARS } from '../tracking/rating-shape.ts';
import { itemHref } from '../web/item-href.ts';
import { nameOf } from '../web/people.ts';
import { awayOn, type Away } from './away.ts';
import { handsOf } from './hand.ts';
import { ticketsOf, type DeskQueue } from './queue.ts';
import { readNeed } from './reads.ts';
import type { MyDesk } from './roster.ts';
import { dayWord, lengthText, type DeskRow } from './rows.ts';
import { wordsOn } from './step.ts';
import { capital, countWord, type Need, type TeamPerson } from './team-shape.ts';

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** How long ago a person of a desk may have been seen and still be there. Their work takes them to a phone and a mailbox, so a few minutes away from the hub says nothing. */
export const HERE_MINUTES = 15;
/** The most tickets one look reads. */
const MOST = 1_000;
/** How long a bad word of a customer stands among what needs the manager. */
const FRESH_MS = 3 * DAY_MS;
/** The most of one kind that needs the manager, before the rest are said as a count. */
const SHOWN = 3;

/** The first instant of the estate's day at a moment. */
export const dayStart = (now: number): number => +instantOf(Date.parse(`${dayOf(now)}T00:00:00Z`));

/** Who of these people has the hub open now, and the ticket of this desk they have in front of them. */
const seen = (db: Db, workspaceId: string, people: readonly string[]): Promise<{ readonly id: string; readonly key: string | null; readonly title: string | null }[]> =>
  db.query(
    `select s.user_id as id, v.key, v.title from desk_seen s
       left join lateral (select i.key, i.title from item_viewers v join items i on i.id = v.item_id join item_kinds k on k.id = i.kind_id
                           where v.user_id = s.user_id and i.workspace_id = $2 and k.root = 'request' and v.seen_at > now() - make_interval(secs => $3) order by v.seen_at desc limit 1) v on true
      where s.user_id = any($1::text[]) and s.at > now() - make_interval(mins => $4)`,
    [[...people], workspaceId, THERE_SECONDS, HERE_MINUTES],
  );

/** A ticket something was said on. */
interface Touched {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly open: boolean;
  readonly asker_id: string | null;
  readonly owner_id: string | null;
  readonly created_at: Date;
  readonly solved: boolean;
}

/** What a customer said of a solved ticket that a manager should read. */
interface Bad {
  readonly item_id: string;
  readonly by: string;
  readonly stars: number | null;
  readonly text: string | null;
}

interface Lately {
  readonly tickets: readonly Touched[];
  /** What each person said to customers since the day began, and what of theirs was solved, by id. */
  readonly messages: ReadonlyMap<string, number>;
  readonly solved: ReadonlyMap<string, number>;
  /** How often each customer wrote in the last week, and on which tickets. */
  readonly wrote: ReadonlyMap<string, readonly string[]>;
  readonly bad: readonly Bad[];
}

const plus = (m: Map<string, number>, id: string): void => void m.set(id, (m.get(id) ?? 0) + 1);

/** What was said and solved on a desk since a moment, the day's own counted apart. */
async function lately(db: Db, orgId: string, workspaceId: string, now: number, since: number): Promise<Lately> {
  const today = dayStart(now);
  const tickets = await db.query<Touched>(
    `select i.id, i.key, i.title, i.class not in ('done', 'parked') as open, i.asker_id, case when i.owner_kind = 'user' then i.owner_id end as owner_id, i.created_at,
            i.class = 'done' and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'moved' and e.at >= $4 and e.data ->> 'class' = 'done' and not (e.data ? 'quiet')) as solved
       from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and i.workspace_id = $2 and k.root = 'request' and i.updated_at >= $3 order by i.updated_at desc limit ${MOST}`,
    [orgId, workspaceId, new Date(since), new Date(today)],
  );
  const ids = tickets.map((t) => t.id);
  const [words, bad] = await Promise.all([
    wordsOn(db, ids),
    db.query<Bad>(
      `select e.item_id, e.actor_id as by, (e.data ->> 'stars')::int as stars, e.data ->> 'text' as text from item_events e
        where e.item_id = any($1::text[]) and e.at >= $2 and (e.type = 'rated' and (e.data ->> 'stars')::int <= 2 or e.type = 'answered' and e.data ->> 'answer' = $3) order by e.position desc`,
      [ids, new Date(now - FRESH_MS), NOT_SOLVED],
    ),
  ]);
  const [messages, solved, wrote] = [new Map<string, number>(), new Map<string, number>(), new Map<string, string[]>()];
  const askerOf = new Map(tickets.map((t) => [t.id, t.asker_id] as const));
  const said = (item: string): void => {
    const who = askerOf.get(item);
    if (who) wrote.set(who, [...(wrote.get(who) ?? []), item]);
  };
  for (const t of tickets) {
    if (t.solved && t.owner_id) plus(solved, t.owner_id);
    if (+t.created_at >= now - WEEK_MS) said(t.id);
  }
  for (const w of words) {
    if (!w.theirs && w.actor_id && +w.at >= today) plus(messages, w.actor_id);
    if (w.theirs && +w.at >= now - WEEK_MS) said(w.item_id);
  }
  return { tickets, messages, solved, wrote, bad };
}

const first = (who: string | undefined, none: string, name: (raw: string) => string = nameOf): string => (who ? name(who).split(' ')[0]! : none);

/** Tickets past the desk's own time, the longest first, or close to it where the Playbook says to tell the manager that early. */
function lateNeeds({ rows, tickets, dayHours }: DeskQueue, now: number): Need[] {
  const tells = (r: DeskRow): boolean => {
    const when = tickets.get(r.id)!.way.rules.tells;
    return !r.waits && r.owed !== undefined && r.owed.what !== 'chase' && when !== 'never' && (r.owed.late !== undefined || (when === 'soon' && Date.parse(r.owed.at) - now <= 3_600_000));
  };
  const all = rows.filter(tells);
  const needs = all.slice(0, SHOWN).map((r): Need => {
    const late = r.owed!.late;
    const who = first(r.who, 'Someone');
    const title = late === undefined ? `${who} is to hear from us by ${minuteText(r.owed!.at)}` : r.owed!.what === 'answer' ? `${who} has waited past our first reply` : r.owed!.what === 'resolve' ? `${who} has waited past our time to solve it` : `${who} has waited past our word`;
    return { id: `late:${r.id}`, title, line: `${r.title}. ${r.owner ? first(r.owner, 'Someone') : 'Nobody has it'}${late === undefined ? '' : `, ${lengthText(late, r.dayHours ?? dayHours)} late`}`, act: { label: 'Open', href: r.href! } };
  });
  return all.length > SHOWN ? [...needs, { id: 'late', title: `${capital(countWord(all.length - SHOWN))} more ${all.length - SHOWN === 1 ? 'ticket is' : 'tickets are'} close to our time or past it`, line: 'The queue has them in order', act: { label: 'See them', href: '/desk' } }] : needs;
}

/** What they have while they are away, and nobody covers. */
export const coverNeed = (p: Pick<TeamPerson, 'id' | 'who'>, back: string | undefined, rows: readonly DeskRow[], now: number, name: (raw: string) => string = nameOf): Need[] => {
  const held = rows.filter((r) => r.of === p.id);
  if (!held.length) return [];
  const waiting = held.filter((r) => r.waits).length;
  return [{ id: `cover:${p.id}`, title: `${first(p.who, 'Someone', name)} is off${back && back > dayOf(now) ? ` until ${dayWord(back, now)}` : ''}, and nobody covers`, line: [held.length - waiting ? `${held.length - waiting} to do` : '', waiting ? `${waiting} waiting on others` : ''].filter(Boolean).join(', '), act: { label: 'Fix cover', cover: p.id } }];
};

function needsOf(queue: DeskQueue, people: readonly TeamPerson[], l: Lately, labels: ReadonlyMap<string, string>, slug: string, now: number): Need[] {
  const at = new Map(l.tickets.map((t) => [t.id, t]));
  const who = (id: string): string => first(labels.get(`user:${id}`), 'A customer');
  const open = new Set(queue.rows.map((r) => r.id));
  return [
    ...lateNeeds(queue, now),
    ...people.flatMap((p) => (p.off && !p.off.cover ? coverNeed(p, p.off.back, queue.rows, now) : [])),
    ...l.bad.slice(0, SHOWN).map((b, i): Need => {
      const t = at.get(b.item_id)!;
      const title = b.stars === null ? `${who(b.by)} said it is not solved` : `${who(b.by)} rated it ${b.stars} of ${STARS.length}, ${STARS[b.stars - 1]!.toLowerCase()}`;
      return { id: `bad:${i}:${t.id}`, title, line: b.text ? `${t.title}. "${b.text.slice(0, 120)}"` : t.title, act: { label: 'Open', href: itemHref(slug, t.key) } };
    }),
    ...[...l.wrote]
      .map(([id, items]) => ({ id, n: items.length, on: [...new Set(items)].filter((x) => open.has(x)) }))
      .filter((x) => x.n >= 3 && x.on.length > 1)
      .sort((a, b) => b.n - a.n)
      .slice(0, SHOWN)
      .map((x): Need => ({ id: `often:${x.id}`, title: `${who(x.id)} wrote ${countWord(x.n)} times this week`, line: `${capital(countWord(x.on.length))} tickets are open`, act: { label: x.on.length === 2 ? 'See both' : 'See them', rows: x.on } })),
  ];
}

export interface DeskTeam {
  readonly people: readonly TeamPerson[];
  readonly queue: DeskQueue;
  /** For the one who runs the desk. */
  readonly needs: readonly Need[];
  /** When the desk next works, while it is closed. */
  readonly opens?: string;
}

/** Where a desk is closed now, when it works again. */
export function opensAt(calendar: { between(from: number, to: number): number; after(from: number, ms: number): number | undefined }, now: number): string | undefined {
  if (calendar.between(now, now + 1) > 0) return undefined;
  const at = calendar.after(now, 1);
  return at === undefined ? undefined : new Date(at - 1).toISOString();
}

/** The people of a desk as they stand now, by name, whoever is off last. */
export async function teamOf(ctx: AppContext, p: Principal, desk: MyDesk, calendar: Parameters<typeof opensAt>[0], now = Date.now()): Promise<DeskTeam> {
  const db = ctx.dbRead;
  const runs = desk.standing === 'manager';
  const [queue, hands, away, did] = await Promise.all([ticketsOf(ctx, p, [desk], now), handsOf(db, desk.id), awayOn(db, [desk.id], dayOf(now)), lately(db, p.orgId, desk.id, now, runs ? now - WEEK_MS : dayStart(now))]);
  // Someone who left the desk may still have its tickets, and they need someone who works it.
  const gone = [...new Set(queue.rows.flatMap((r) => (r.of && !hands.some((h) => h.id === r.of) ? [r.of] : [])))];
  const all = [...hands.map((h) => h.id), ...gone];
  const user = (id: string) => ({ kind: 'user' as const, id });
  const [here, labels, reads] = await Promise.all([seen(db, desk.id, all), ownerLabels(db, [...all, ...(runs ? [...did.wrote.keys(), ...did.bad.map((b) => b.by)] : [])].map(user)), runs ? readNeed(db, p, desk, now) : []]);
  const off = new Map<string, Away>(away.map((a) => [a.userId, a]));
  const on = new Map(here.map((h) => [h.id, h]));
  const people = all
    .map((id): TeamPerson => {
      const hand = hands.find((h) => h.id === id);
      const [out, now_] = [off.get(id), on.get(id)];
      const cover = out?.cover ? labels.get(`user:${out.cover}`) : undefined;
      return {
        id,
        who: labels.get(`user:${id}`) ?? hand?.name ?? 'Someone',
        ...(hand ? { email: hand.email } : {}),
        ...(id === p.userId ? { me: true as const } : {}),
        ...(out ? { off: { back: out.back, ...(cover ? { cover } : {}) } } : {}),
        ...(now_ || id === p.userId ? { here: true as const } : {}),
        ...(now_?.key && now_.title ? { open: { title: now_.title, href: itemHref(desk.slug, now_.key) } } : {}),
        messages: did.messages.get(id) ?? 0,
        solved: did.solved.get(id) ?? 0,
      };
    })
    .sort((a, b) => Number(a.off !== undefined) - Number(b.off !== undefined) || nameOf(a.who).localeCompare(nameOf(b.who)));
  const opens = opensAt(calendar, now);
  return { people, queue, needs: runs ? [...needsOf(queue, people, did, labels, desk.slug, now), ...reads] : [], ...(opens ? { opens } : {}) };
}
