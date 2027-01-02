/**
 * An item made of smaller parts, as its page groups them (VAN-3181): each
 * open part by what can happen to it now (at work, next, ready, starting
 * by itself later, or the reader's own to do), then the ones set aside,
 * shipped, and dropped, each group in the order the parts run. The item's
 * card counts the same groups, block for block, so the card and the list
 * never disagree. An item with no parent is an epic, and says so.
 *
 * It decides from what the hub already answered: the item's own plan
 * (tracking/schedule.ts), the steps in its way (item-start.ts), and the
 * parts its card lists. It reads nothing itself.
 */
import { runOf, startingWords, type ScheduleData } from '@vantage/layout';
import { calendarDay, shortDay } from '../day.ts';
import { runHref } from '../floor/words.ts';
import type { Card } from '../tracking/read.ts';
import { titleOf } from '../tracking/card-box.ts';
import type { PartRow } from '../tracking/related.ts';
import type { OpenPart } from '../tracking/schedule.ts';
import { escapeHtml } from './html.ts';
import type { StartStep } from './item-start.ts';

/** Where a part stands on the page: a group for each kind of open part, and a fold for each kind that is not. */
export type SplitAt = 'working' | 'next' | 'ready' | 'later' | 'yours' | 'aside' | 'shipped' | 'dropped';

/** A thing a part waits on, by its title. */
export interface SplitRef {
  readonly title: string;
  readonly url?: string;
}

/** What a press on a part's row does. */
export type SplitAct =
  /** Starts these items, in this order: the part, after the unstarted parts it waits on. */
  | { readonly kind: 'start'; readonly label: string; readonly goals: readonly string[] }
  | { readonly kind: 'open'; readonly label: string; readonly href: string };

export interface SplitRow {
  readonly key: string;
  readonly url: string;
  readonly title: string;
  /** The space it is in, when that is not the item's own. */
  readonly away?: string;
  /** "High priority", when it is marked high or urgent. */
  readonly chip?: string;
  /** Its size, or that it has none, on work a builder takes. */
  readonly size?: string;
  /** Where it stands, at the row's end: "Building", or the day it ended. */
  readonly stands?: string;
  /** What it starts after. */
  readonly after?: readonly SplitRef[];
  /** One line under it. */
  readonly says?: string;
  readonly act?: SplitAct;
}

export interface SplitGroup {
  readonly at: SplitAt;
  readonly title: string;
  /** What the group means, beside its name. */
  readonly sub?: string;
  readonly n: number;
  readonly rows: readonly SplitRow[];
}

/** One run of blocks on the card's bar, and its word in the legend. */
export interface SplitBlock {
  readonly at: Exclude<SplitAt, 'dropped'>;
  readonly n: number;
  readonly words: string;
}

/** One thing the whole item needs before it can finish, that no start of a part gives it. */
export interface SplitLast {
  readonly id: string;
  /** The item it is, by key, when it is one. */
  readonly key?: string;
  readonly yours: boolean;
  /** What it is, as HTML with its links. */
  readonly html: string;
  readonly open?: { readonly href: string; readonly label: string };
}

export interface Split {
  /** It is an epic: no item is above it, and its Start gives each part a builder of its own. */
  readonly epic: boolean;
  /** Every part the reader may see. */
  readonly total: number;
  /** The parts still open and not set aside. */
  readonly open: number;
  readonly shipped: number;
  readonly groups: readonly SplitGroup[];
  readonly folds: readonly SplitGroup[];
  readonly blocks: readonly SplitBlock[];
  /** The parts that start by themselves once what they wait on ships, when the item is started. */
  readonly follow: number;
  /** Those of them, and any other waiting part a builder takes, that nobody started yet. */
  readonly unstarted: number;
  /** The spend limit, not a free builder, is what its next parts wait for. */
  readonly spend?: true;
  /** How many agents are at work on its parts. */
  readonly agents: number;
  /** A part at work that a person holds, with no agent on it. */
  readonly people: boolean;
  readonly last: readonly SplitLast[];
}

export interface SplitFrom {
  readonly card: Card;
  readonly parts: readonly OpenPart[];
  readonly schedule: ScheduleData;
  readonly steps: readonly StartStep[];
  readonly me?: string | undefined;
  /** The reader may start builders here, or ask for a start; the label of a press that asks. */
  readonly starts: boolean;
  readonly asks: boolean;
  /** One builder took the item whole, so its parts are that builder's, in order. */
  readonly whole: boolean;
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const low = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
export const list = (parts: readonly string[]): string => (parts.length < 3 ? parts.join(', and ') : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`);

/** The priorities a row says. */
const LOUD = new Set(['high', 'urgent']);

const TITLES: Readonly<Record<SplitAt, string>> = { working: 'Working now', next: 'Next', ready: 'Ready to start', later: 'Starts by itself later', yours: 'Yours to do', aside: 'Set aside', shipped: 'Shipped', dropped: 'Dropped' };

/** A row before its group is drawn: where it stands, and its place in the order parts run. */
interface Placed {
  readonly at: SplitAt;
  readonly order: number;
  readonly row: SplitRow;
}

/** What the reader owes on a part, from the steps in the item's way. */
function owed(steps: readonly StartStep[], keys: ReadonlySet<string>): StartStep | undefined {
  return steps.find((s) => s.yours && !!s.about && keys.has(s.about) && /^[qg]:/.test(s.id));
}

/** The few words of a step or a question: its header, or its first sentence where nobody gave it one. */
export function headerOf(s: { readonly card?: { readonly header: string; readonly text: string } | undefined }): string {
  const c = s.card;
  if (!c) return '';
  const title = titleOf(c);
  if (title) return title;
  const line = c.text.trim().split('\n')[0]!.replace(/\*\*/g, '').replace(/^(?:[-*]|\d+[.)])\s+/, '');
  return low(/^(.+?)[.!?](?:\s|$)/.exec(line)?.[1] ?? line);
}

/** The parts of an item, grouped; none for an item with no parts, or one that is over. */
export function splitOf(f: SplitFrom): Split | undefined {
  const { card } = f;
  const rel = card.related;
  if (!rel.partsTotal || card.goal || card.class === 'done' || card.class === 'parked') return undefined;
  const open = new Map(f.parts.map((p) => [p.key, p]));
  const program = f.schedule.programs.find((p) => p.streams.some((s) => s.key === card.key));
  const run = program ? runOf(program, card.key).map((c) => c.key) : [];
  const place = new Map(run.map((k, i) => [k, i]));
  const orderOf = (p: OpenPart): number => Math.min(...[p.key, ...p.under].map((k) => place.get(k) ?? run.length));
  /** The part a key is, or is under. */
  const home = new Map(f.parts.flatMap((p) => [p.key, ...p.under].map((k) => [k, p] as const)));
  const listed = new Map(rel.parts.map((p) => [p.key, p]));
  const outside = new Map(f.schedule.programs.flatMap((p) => [...Object.values(p.cards).map((c): [string, SplitRef] => [c.key, c]), ...Object.entries(p.names ?? {})]));
  const ref = (k: string): SplitRef => {
    const x = open.get(k) ?? listed.get(k) ?? outside.get(k);
    return { title: x?.title ?? k, ...(x?.url ? { url: x.url } : {}) };
  };

  const standsAt = (p: OpenPart): SplitAt => {
    if (p.run || p.held || p.starting?.step === 'opening') return 'working';
    if (owed(f.steps, new Set([p.key, ...p.under]))) return 'yours';
    if (listed.get(p.key)?.aside || p.ready === 'aside') return 'aside';
    if (f.whole && !p.asked) return 'next';
    if (p.asked || p.waits.length || p.starts || p.ready === 'blocked' || p.ready === 'incoming' || p.starting?.step === 'asked') return 'later';
    return p.stands && p.starting?.step !== 'failed' ? 'next' : 'ready';
  };
  const at = new Map(f.parts.map((p) => [p.key, standsAt(p)]));

  /** Every unstarted part a start of this one takes with it, each after what it waits on; none where something it waits on is no part a builder starts. */
  const chain = (p: OpenPart): string[] | undefined => {
    const out: string[] = [];
    const seen = new Set<string>();
    const take = (x: OpenPart): boolean => {
      if (seen.has(x.key)) return true;
      seen.add(x.key);
      if (x.asked || x.starts || !x.builds) return false;
      for (const w of x.waits) {
        const y = home.get(w);
        if (y === x) continue;
        const stands = y && at.get(y.key);
        if (!y || (stands !== 'working' && stands !== 'next' && stands !== 'ready' && stands !== 'later')) return false;
        if (stands !== 'working' && !y.stands && !take(y)) return false;
      }
      out.push(x.key);
      return true;
    };
    return take(p) ? out : undefined;
  };

  const owner = (p: PartRow | undefined): string | undefined => {
    const who = p?.holder ?? p?.owner ?? undefined;
    return who && who !== f.me ? who : undefined;
  };
  const start = (label: string, goals: readonly string[]): { act?: SplitAct } => (f.starts ? { act: { kind: 'start', label: f.asks ? 'Ask to start' : label, goals } } : {});

  const rowOf = (p: OpenPart): Placed => {
    const where = at.get(p.key)!;
    const seen = listed.get(p.key);
    const base = {
      key: p.key,
      url: p.url,
      title: p.title,
      ...(seen && seen.workspace !== rel.workspace ? { away: seen.workspace } : {}),
      ...(p.priority && LOUD.has(p.priority.toLowerCase()) ? { chip: `${cap(p.priority)} priority` } : {}),
    };
    const size = p.builds ? { size: p.size ? p.size.toUpperCase() : 'No size' } : {};
    const row = ((): SplitRow => {
      switch (where) {
        case 'working': {
          const who = p.run ? undefined : owner(seen);
          return { ...base, stands: p.starting?.step === 'opening' && !p.run ? 'Starting' : 'Building', ...(who ? { says: `${who} is on it` } : {}), act: p.run ? { kind: 'open', label: 'Watch', href: runHref(p.run) } : { kind: 'open', label: 'Open', href: p.url } };
        }
        case 'yours': {
          const s = owed(f.steps, new Set([p.key, ...p.under]))!;
          const words = headerOf(s);
          const step = !!s.card?.step;
          return { ...base, says: s.card ? `${step ? 'Your step' : 'Your answer'}: ${words}` : 'It waits on your approval', act: { kind: 'open', label: step ? 'Open step' : s.card ? 'Answer' : 'Open', href: s.open?.href ?? p.url } };
        }
        case 'later': {
          const waits = p.waits.filter((w) => home.get(w) !== p);
          const after = waits.length ? { after: waits.map(ref) } : {};
          const why = p.asked ? (p.step ? 'waits for a person to do its step' : 'waits for an answer to its question') : p.starting?.step === 'asked' ? low(startingWords(p.starting)) : p.starts && !waits.length ? `starts on ${calendarDay(p.starts)}` : p.ready === 'incoming' ? 'a request nobody has answered yet' : !waits.length ? 'waits for its approval' : undefined;
          const goals = p.stands || why ? undefined : chain(p);
          return { ...base, ...after, ...(why ? { says: why } : {}), ...(goals ? start(goals.length === 1 ? `Start after ${waits.length === 1 ? 'it' : 'them'}` : goals.length === 2 ? 'Start both' : `Start all ${goals.length}`, goals) : {}) };
        }
        case 'next':
          return { ...base, ...size, ...(p.starting && !(p.starting.step === 'line' && p.starting.why === 'builders') ? { says: startingWords(p.starting) } : {}) };
        case 'ready':
          return { ...base, ...size, ...(p.starting?.step === 'failed' ? { says: startingWords(p.starting) } : {}), ...(p.builds ? start(p.starting?.step === 'failed' ? 'Start again' : 'Start', [p.key]) : { act: { kind: 'open', label: 'Open', href: p.url } }) };
        default:
          return { ...base, ...(seen ? { stands: seen.stateText } : {}) };
      }
    })();
    return { at: where, order: orderOf(p), row };
  };

  /** A part that is no builder's work, such as a person's task, or one that ended: what its card's list says of it. */
  const listedRow = (p: PartRow): Placed => {
    const base = { key: p.key, url: p.url, title: p.title, ...(p.workspace !== rel.workspace ? { away: p.workspace } : {}) };
    if (p.class === 'done' || p.class === 'parked') return { at: p.class === 'done' ? 'shipped' : 'dropped', order: 0, row: { ...base, stands: shortDay(p.since) } };
    if (p.aside) return { at: 'aside', order: run.length, row: { ...base, stands: p.stateText } };
    const who = p.holder ?? p.owner;
    const mine = !!f.me && who === f.me;
    return { at: mine ? 'yours' : p.class === 'in-progress' ? 'working' : 'later', order: run.length, row: { ...base, says: mine ? `Your task: ${low(p.stateText)}` : who ? `${who} does this` : 'nobody has taken this yet', act: { kind: 'open', label: 'Open', href: p.url } } };
  };

  const builders = f.parts.filter((p) => p.builds || !listed.has(p.key));
  const taken = new Set(builders.map((p) => p.key));
  const placed = [...builders.map(rowOf), ...rel.parts.filter((p) => !taken.has(p.key)).map(listedRow)];
  const since = (k: string): string => listed.get(k)?.since ?? '';
  const of = (where: SplitAt): SplitRow[] => {
    const rows = placed.filter((x) => x.at === where).sort((a, b) => a.order - b.order).map((x) => x.row);
    return where === 'shipped' || where === 'dropped' ? rows.sort((a, b) => since(b.key).localeCompare(since(a.key))) : rows;
  };
  const rows: Readonly<Record<SplitAt, SplitRow[]>> = { working: of('working'), next: of('next'), ready: of('ready'), later: of('later'), yours: of('yours'), aside: of('aside'), shipped: of('shipped'), dropped: of('dropped') };

  // What waits for a part of the reader's own, so the group never says that nothing does when something does.
  const yours = new Set(rows.yours.map((r) => r.key));
  const held = f.parts.filter((p) => !yours.has(p.key) && p.waits.some((w) => yours.has(home.get(w)?.key ?? w))).length;
  const named = rows.later.every((r) => r.after?.length && !r.says);
  const spend = f.parts.some((p) => at.get(p.key) === 'next' && p.starting?.step === 'line' && p.starting.why === 'spend');
  const SUBS: Readonly<Partial<Record<SplitAt, string>>> = {
    next: f.whole ? 'Started. One builder takes them, in this order.' : `Started. Each waits only for ${spend ? 'spend to allow it' : 'a free builder'}.`,
    ready: rows.ready.length === 1 ? 'Nothing is in its way.' : 'Nothing holds these. They can all run at once.',
    later: named ? `Each one waits for the ${rows.later.every((r) => r.after!.every((a) => f.parts.some((p) => p.title === a.title))) ? 'part' : 'work'} named on it.` : 'Each one waits for what its line says.',
    yours: `Only you can do ${rows.yours.length === 1 ? 'this' : 'these'}. ${held ? `${held === 1 ? '1 other part waits' : `${held} other parts wait`}` : 'No other part waits'} for ${rows.yours.length === 1 ? 'it' : 'them'}.`,
    shipped: 'newest first, with dates',
  };
  // Parts past the page's own limit are counted, never listed.
  const shipped = Math.max(rel.partsDone, rows.shipped.length);
  const count = (where: SplitAt): number => (where === 'shipped' ? shipped : rows[where].length);
  const group = (where: SplitAt): SplitGroup[] => (count(where) ? [{ at: where, title: TITLES[where], ...(SUBS[where] ? { sub: SUBS[where]! } : {}), n: count(where), rows: rows[where] }] : []);
  const gone = rows.aside.length + rows.dropped.length;
  const block = (where: SplitBlock['at'], n: number, words: string): SplitBlock[] => (n ? [{ at: where, n, words: `${n} ${words}` }] : []);
  const waiting = rows.later.filter((r) => r.after?.length && !r.says);
  return {
    epic: !rel.chain.length,
    total: rel.partsTotal,
    open: rows.working.length + rows.next.length + rows.ready.length + rows.later.length + rows.yours.length,
    shipped,
    groups: (['working', 'next', 'ready', 'later', 'yours'] as const).flatMap(group),
    folds: (['aside', 'shipped', 'dropped'] as const).flatMap(group),
    blocks: [
      ...block('shipped', shipped, 'shipped'),
      ...block('working', rows.working.length, 'working'),
      ...block('next', rows.next.length, 'next'),
      ...block('ready', rows.ready.length, 'ready'),
      ...block('later', rows.later.length, 'later'),
      ...block('yours', rows.yours.length, 'yours'),
      ...block('aside', gone, rows.aside.length && rows.dropped.length ? 'set aside or dropped' : rows.aside.length ? 'set aside' : 'dropped'),
    ],
    follow: waiting.length,
    unstarted: waiting.filter((r) => !open.get(r.key)?.stands).length,
    ...(spend ? { spend: true as const } : {}),
    agents: f.parts.filter((p) => p.run).length,
    people: f.parts.some((p) => at.get(p.key) === 'working' && !p.run && p.starting?.step !== 'opening'),
    last: lastOf(f, rows.yours, home),
  };
}

/** What the whole item needs before it can finish that no start of a part gives it: the reader's own steps in one row, then each thing outside it. */
function lastOf(f: SplitFrom, yours: readonly SplitRow[], home: ReadonlyMap<string, OpenPart>): SplitLast[] {
  const names = yours.map((r) => /^Your (?:step|answer): (.+)$/.exec(r.says ?? '')?.[1] ?? r.title);
  const steps = names.length < 4 ? `: ${list(names)}` : '';
  const mine: SplitLast[] = yours.length ? [{ id: 'yours', yours: true, html: escapeHtml(`${yours.length === 1 ? '1 step is' : `${yours.length} steps are`} yours${steps}`), open: { href: '#yours', label: yours.length === 1 ? 'See it' : 'See them' } }] : [];
  const rest = f.steps.filter((s) => {
    const about = s.about ?? s.key;
    return about === undefined || (about !== f.card.key && !home.has(about) && !f.card.related.parts.some((p) => p.key === about));
  });
  // What the item itself waits on holds no part of it, only its finish, so no step above names it.
  const said = new Set(rest.map((s) => s.key));
  const own = (f.card.related.links.find((g) => g.label === 'Waits on')?.targets ?? []).filter((t) => t.state && t.state.cls !== 'done' && t.state.cls !== 'parked' && !said.has(t.text) && !home.has(t.text));
  const work = rest.filter((s) => s.id.startsWith('w:')).length + own.length;
  const ships = (id: string, key: string | undefined, html: string, href: string | undefined): SplitLast => ({ id, ...(key ? { key } : {}), yours: false, html: `${work === 1 ? '1 item' : 'An item'} outside this ${f.card.related.chain.length ? 'item' : 'epic'} must ship: ${html}`, ...(href ? { open: { href, label: 'Open' } } : {}) });
  return [
    ...mine,
    ...rest.map((s): SplitLast => {
      const href = s.open?.href;
      if (!s.id.startsWith('w:')) return { id: s.id, yours: !!s.yours, html: s.html, ...(s.open ? { open: s.open } : {}) };
      return ships(s.id, s.key, s.html, href);
    }),
    ...own.map((t) => ships(`l:${t.text}`, t.text, t.url ? `<a href="${escapeHtml(t.url)}">${escapeHtml(t.title ?? t.text)}</a>` : escapeHtml(t.title ?? t.text), t.url)),
  ];
}

/** Whether some of it moves, or can: a part works, is next, or can start now. */
export const goesOn = (s: Split): boolean => s.groups.some((g) => g.at === 'working' || g.at === 'next' || g.at === 'ready');

/** What an epic's card says and offers, from its groups. */
export interface SplitSays {
  readonly pill: readonly [string, 'work' | 'plain' | 'ready' | 'blocked' | 'ask'];
  readonly say: string;
  readonly say2?: string;
  readonly note?: string;
  /** How many parts its Start starts: the ones that can start now, or, with none, the ones that then start by themselves. */
  readonly starts: number;
}

/** An epic's card in words: what moves, what can start, and what a start brings with it. */
export function splitSays(s: Split, o: { readonly begun: boolean; readonly queue?: string | undefined; readonly asks: boolean }): SplitSays {
  const n = (at: SplitAt): number => s.groups.find((g) => g.at === at)?.n ?? 0;
  const [working, next, ready, later, yours] = [n('working'), n('next'), n('ready'), n('later'), n('yours')];
  const is = (k: number): string => (k === 1 ? 'is' : 'are');
  const moving = working > 0 || next > 0;
  const more = [next ? `${next} more ${is(next)} next.` : '', ready ? `${ready} more ${is(ready)} ready to start.` : ''].filter(Boolean).join(' ');
  const say = working
    ? `${s.people ? `Work is under way on ${plural(working, 'part')}.` : working === 1 ? 'An agent is on 1 part.' : `Agents are on ${working} parts.`}${more ? ` ${more}` : ''}`
    : next
      ? `${plural(next, 'part')} ${is(next)} next.${ready ? ` ${ready} more ${is(ready)} ready to start.` : ' Nobody is on it yet.'}`
      : ready
        ? `${plural(ready, 'part')} ${is(ready)} ready to start. Nobody is on it now.`
        : yours
          ? `Nothing else can start now. ${yours === 1 ? '1 step is' : `${yours} steps are`} yours.`
          : `Nothing can start now. ${plural(later, 'part')} ${later === 1 ? 'waits' : 'wait'}.`;
  const follow = s.follow;
  const starts = ready || s.unstarted;
  const note = !ready && starts
    ? `${starts === 1 ? 'It starts' : 'They start'} when what ${starts === 1 ? 'it waits' : 'they wait'} for ships.`
    : ready
    ? [o.queue, follow && !o.asks ? `${follow} more ${follow === 1 ? 'starts by itself' : 'start by themselves'} after ${ready === 1 ? 'it' : 'these'}.` : ''].filter(Boolean).join(' ')
    : moving
      ? `Nothing to press. ${next ? `The next part starts when ${s.spend ? 'spend allows' : 'a builder is free'}.` : follow ? 'The next part starts by itself when what it waits on ships.' : ''}`.trim()
      : '';
  return {
    pill: moving ? ['Epic moving', 'work'] : ready ? (o.begun ? ['Epic paused', 'plain'] : ['Epic ready', 'ready']) : yours ? ['Epic needs you', 'ask'] : ['Epic blocked', 'blocked'],
    say,
    ...(working && !s.people ? { say2: 'Each part has a builder of its own.' } : {}),
    ...(note ? { note } : {}),
    starts,
  };
}
