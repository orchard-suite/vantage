/**
 * The Playbook (VAN-3223): how a service desk works, in its own people's
 * words. Whoever runs the desk sees its parts and what is left to decide;
 * everyone else reads the whole of it as one plain page. A question has a
 * page of its own, with the desk's own facts beside it.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { calendarDay, dayOf } from '../day.ts';
import { HttpError, unauthorized } from '../http.ts';
import { wayOf } from '../service-desk/playbook/answers.ts';
import { bookOf, minutesFor, partState, saysOf, standsOf, type Book, type Stand } from '../service-desk/playbook/book.ts';
import { dialled, playShort, stepNote, type Play, type PlayBody } from '../service-desk/playbook/plays.ts';
import { playsIn, timesUsed, typesIn } from '../service-desk/playbook/plays-store.ts';
import { mayDecide, placeOf, type Place } from '../service-desk/playbook/decide.ts';
import { factOf, type Fact } from '../service-desk/playbook/facts.ts';
import { filledFor, type Filled } from '../service-desk/playbook/phone-hours.ts';
import { recordOf } from '../service-desk/numbers/record.ts';
import { agendaOf, keptOn, talkDay } from '../service-desk/playbook/kept.ts';
import { someoneToTell, unread, whoKnows, type Known, type News } from '../service-desk/playbook/news.ts';
import type { Answer, Choice, Detail } from '../service-desk/playbook/questions.ts';
import { dateText, lengthText } from '../service-desk/playbook/words.ts';
import { openTickets } from '../service-desk/tickets.ts';
import { people } from '../tracking/read.ts';
import { sendPage } from './app-page.ts';
import { deskTabs, type DeskTab } from './desk-tabs.ts';
import type { HubEnv } from './env.ts';
import { nameOf } from './people.ts';

export const playbookHref = (slug: string, question?: string): string => `/playbook/${encodeURIComponent(slug)}${question ? `/${question}` : ''}`;

/** The part of the lists of steps, which answers no question. */
const PLAYS_PART = 8;
const PLAYS = 'What we do when';
/** How far back the page looks at what the desk kept. */
const KEPT_DAYS = 30;

type Crumb = { readonly label: string; readonly href?: string };

interface Top {
  readonly space: { readonly name: string; readonly slug: string };
  readonly desk: boolean;
  /** The Desk's pages, for someone who stands on this desk. */
  readonly tabs: readonly DeskTab[];
  /** The reader's other desks, each with its Playbook. */
  readonly others: readonly { readonly name: string; readonly href: string }[];
}

export interface PartCard {
  readonly n: number;
  readonly name: string;
  readonly state: 'decided' | 'yours' | 'usual';
  readonly line: string;
  readonly href: string;
}

export interface PlaybookParts extends Top {
  readonly at: 'parts';
  readonly add: string;
  readonly next?: { readonly ask: string; readonly line: string; readonly href: string };
  readonly parts: readonly PartCard[];
  /** What was new lately, and who on the desk has read it; none while nobody else works it. */
  readonly know?: readonly Known[];
  /** When the desk talks about how it goes, and what there is to talk about. */
  readonly talk?: { readonly on: string; readonly line: string };
}

/** A list of steps as anyone reads it. */
export interface PlayRow {
  readonly id: string;
  readonly title: string;
  readonly short: string;
  readonly steps: readonly { readonly id: string; readonly text: string; readonly note?: string; readonly href?: string }[];
}

export interface PlaybookPlays extends Top {
  readonly at: 'plays';
  readonly rows: readonly (Pick<PlayRow, 'id' | 'title' | 'short'> & { /** The types of request it is for, in words. */ readonly of: string; readonly used: number; readonly href: string })[];
  readonly add: string;
  readonly back: string;
}

export interface PlaybookPlay extends Top {
  readonly at: 'play';
  /** None for a list nobody wrote yet. */
  readonly id?: string;
  readonly play: PlayBody;
  readonly types: readonly { readonly name: string; readonly title: string }[];
  readonly used: number;
  readonly given?: string;
  /** Others work the desk, so a change says what is new. */
  readonly tell: boolean;
  readonly back: string;
}

/** What changed since its reader last said they got it. */
export interface NewsCard {
  readonly id: string;
  readonly line: string;
  /** What held before, who changed it, and why. */
  readonly says: string;
}

export interface PlaybookTeam extends Top {
  readonly at: 'team';
  readonly news: readonly NewsCard[];
  /** The day of the oldest of them, as a heading says it. */
  readonly since?: string;
  readonly plays: readonly PlayRow[];
  readonly parts: readonly { readonly name: string; readonly says: readonly string[] }[];
  /** Back to the parts, for whoever decides them. */
  readonly back?: string;
}

export interface PlaybookAsk extends Top {
  readonly at: 'ask';
  readonly parts: readonly { readonly name: string; readonly href: string; readonly decided: boolean; readonly on: boolean }[];
  readonly id: string;
  /** Its part, and where it stands in it. */
  readonly of: string;
  readonly ask: string;
  readonly why: string;
  readonly many: boolean;
  readonly choices: readonly (Omit<Choice, 'desk'> & { readonly usual: boolean })[];
  readonly details: readonly Detail[];
  /** Who works the desk, for a question that names some of them. */
  readonly people: readonly { readonly id: string; readonly name: string }[];
  readonly answer: Answer;
  /** The answer the page opens on where the desk's phones say more than it does, and what they say. */
  readonly filled?: Filled;
  readonly usual: readonly string[];
  /** Others work the desk, so a change says what is new. */
  readonly tell: boolean;
  /** What the settings say now, where no choice says it. */
  readonly own?: string;
  /** Who decided it, and when. */
  readonly given?: string;
  readonly fact?: Fact;
  readonly kept: string;
  /** Who decides it, when the reader does not. */
  readonly closed?: string;
  /** Where it is one of the space's settings. */
  readonly settings?: string;
  readonly back: string;
  /** What opens once it is decided. */
  readonly then: string;
}

export type PlaybookPage = PlaybookParts | PlaybookTeam | PlaybookAsk | PlaybookPlays | PlaybookPlay;

/** The questions that are settings of the space, and where each is set. */
const SETTINGS: Readonly<Record<string, string>> = { 'who-asks': '#sp-members', answer: '#sp-lanes', solve: '#sp-lanes' };

const few = (s: Stand, b: Book): string => (s.own?.each ? 'A time for each group' : s.q.short(s.answer, b.name));
/** A day as a heading says it: today, the day of the week, or its date. */
const sinceDay = (day: string, today: string): string => (day === today ? 'today' : Date.parse(today) - Date.parse(day) < 7 * 86_400_000 ? new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)) : dateText(day));
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const firstLeft = (stands: readonly Stand[]): Stand | undefined => stands.find((s) => !s.decided && s.q.yours) ?? stands.find((s) => !s.decided);

/** What an open desk says beside a question; none for a space with no desk. */
async function factFor(ctx: AppContext, p: Principal, place: Place, b: Book, question: string): Promise<Fact | undefined> {
  if (!place.desk) return undefined;
  const now = Date.now();
  const [tickets, way] = await Promise.all([openTickets(ctx.dbRead, p.orgId, [place.id], now), wayOf(ctx.dbRead, p.orgId, place.id)]);
  return factOf(ctx.dbRead, p.orgId, { id: place.id, people: b.people.length }, question, tickets, way, now);
}

async function partsPage(ctx: AppContext, p: Principal, place: Place, top: Top, b: Book): Promise<PlaybookParts> {
  const left = standsOf(b).filter((s) => !s.decided && s.q.yours && mayDecide(place, s.q));
  const next = left[0];
  const now = Date.now();
  const talk = standsOf(b).find((s) => s.q.id === 'talk');
  const day = place.desk && talk ? talkDay(talk.answer, talk.at, now) : undefined;
  const others = place.desk && b.people.some((h) => h.id !== p.userId);
  const [fact, plays, used, know, kept] = await Promise.all([next ? factFor(ctx, p, place, b, next.q.id) : undefined, playsIn(ctx.dbRead, p.orgId, place.id), timesUsed(ctx.dbRead, p.orgId, place.id), others ? whoKnows(ctx.dbRead, place.id, now) : undefined, day ? recordOf(ctx.dbRead, p.orgId, [place.id], now - KEPT_DAYS * 86_400_000, now) : undefined]);
  return {
    ...top,
    at: 'parts',
    add: playbookHref(place.slug, 'plays/new'),
    ...(know ? { know } : {}),
    ...(day ? { talk: { on: dateText(day), line: agendaOf(kept && keptOn(kept, place.id)) } } : {}),
    ...(next ? { next: { ask: next.q.ask, line: fact?.says ?? next.q.why, href: playbookHref(place.slug, next.q.id) } } : {}),
    parts: b.parts.flatMap(({ part, stands }): PartCard[] => {
      if (part.n === PLAYS_PART) return [{ n: part.n, name: part.name, ...playsCard(plays, used), href: playbookHref(place.slug, 'plays') }];
      if (!stands.length) return [];
      const state = partState(stands);
      const open = stands.filter((s) => !s.decided);
      return [{ n: part.n, name: part.name, state, line: state === 'yours' ? `${open.length} question${open.length === 1 ? '' : 's'}, ${minutesFor(open.map((s) => s.q))} min` : stands.map((s, i) => (i ? lower(few(s, b)) : few(s, b))).join(', '), href: playbookHref(place.slug, (firstLeft(stands) ?? stands[0]!).q.id) }];
    }),
  };
}

const times = (n: number): string => (n === 0 ? 'not used yet' : n === 1 ? 'used once' : `used ${n} times`);

/** The card of the lists: how many there are and how often a ticket followed one. */
function playsCard(plays: readonly Play[], used: ReadonlyMap<string, number>): Pick<PartCard, 'state' | 'line'> {
  if (!plays.length) return { state: 'yours', line: 'Write the first one' };
  return { state: 'decided', line: `${plays.length} play${plays.length === 1 ? '' : 's'}, ${times(plays.reduce((n, x) => n + (used.get(x.id) ?? 0), 0))}` };
}

const rowOf = (x: Play): PlayRow => ({
  id: x.id,
  title: x.title,
  short: playShort(x),
  steps: x.steps.map((s) => {
    const note = stepNote(s);
    // A page whose blanks are filled from a ticket opens from the ticket.
    const href = s.link && !/\{\w+\}/.test(s.link) ? s.link : s.phone ? dialled(s.phone) : undefined;
    return { id: s.id, text: s.text, ...(note ? { note } : {}), ...(href ? { href } : {}) };
  }),
});

async function playsPage(ctx: AppContext, p: Principal, place: Place, top: Top): Promise<PlaybookPlays> {
  const [plays, used, types] = await Promise.all([playsIn(ctx.dbRead, p.orgId, place.id), timesUsed(ctx.dbRead, p.orgId, place.id), typesIn(ctx.dbRead, p.orgId, place.id)]);
  const titles = new Map(types.map((t) => [t.name, t.title]));
  return { ...top, at: 'plays', rows: plays.map((x) => ({ id: x.id, title: x.title, short: playShort(x), of: x.types.length ? x.types.map((t) => titles.get(t) ?? t).join(', ') : 'Any request', used: used.get(x.id) ?? 0, href: playbookHref(place.slug, `plays/${x.id}`) })), add: playbookHref(place.slug, 'plays/new'), back: playbookHref(place.slug) };
}

async function playPage(ctx: AppContext, p: Principal, place: Place, top: Top, id: string | undefined): Promise<PlaybookPlay> {
  const [plays, used, types, tell] = await Promise.all([playsIn(ctx.dbRead, p.orgId, place.id), timesUsed(ctx.dbRead, p.orgId, place.id), typesIn(ctx.dbRead, p.orgId, place.id), someoneToTell(ctx.dbRead, place, p.userId)]);
  const play = plays.find((x) => x.id === id);
  if (id !== undefined && !play) throw new HttpError(404, `The Playbook of ${place.name} has no such list of steps.`);
  const by = play?.by ? (await people(ctx, [play.by])).get(play.by) : undefined;
  return { ...top, at: 'play', ...(play ? { id: play.id, given: `${by ? nameOf(by) : 'Someone'} wrote this on ${calendarDay(dayOf(play.at))}` } : {}), play: play ? { title: play.title, types: play.types, steps: play.steps } : { title: '', types: [], steps: [] }, types, used: (id && used.get(id)) || 0, tell, back: playbookHref(place.slug, 'plays') };
}

/** What held before a change, and who made it, in whole sentences. */
function changeSays(n: News, who: string): string {
  const was = n.was && `Before: ${n.was}`;
  return [was, `${who} changed it${n.why ? ` because ${n.why}` : ''}.`].filter(Boolean).join(' ');
}

async function teamPage(ctx: AppContext, p: Principal, place: Place, top: Top, b: Book): Promise<PlaybookTeam> {
  const [plays, news] = await Promise.all([playsIn(ctx.dbRead, p.orgId, place.id), place.standing && place.standing !== 'reader' ? unread(ctx.dbRead, p.userId, [place.id]) : []]);
  const names = news.length ? await people(ctx, news.map((n) => n.by)) : undefined;
  const first = (id: string): string => (names?.get(id) ? nameOf(names.get(id)!).split(' ')[0]! : 'Someone');
  return { ...top, at: 'team', news: news.map((n) => ({ id: n.id, line: n.line, says: changeSays(n, first(n.by)) })), ...(news[0] ? { since: sinceDay(dayOf(news[0].at), dayOf()) } : {}), plays: plays.map(rowOf), parts: b.parts.flatMap(({ part, stands }) => (stands.length ? [{ name: part.name, says: stands.map((s) => saysOf(s, b)) }] : [])), ...(place.decides ? { back: playbookHref(place.slug) } : {}) };
}

async function askPage(ctx: AppContext, p: Principal, place: Place, top: Top, b: Book, id: string): Promise<PlaybookAsk> {
  const all = standsOf(b);
  const s = all.find((x) => x.q.id === id);
  if (!s) throw new HttpError(404, `The Playbook of ${place.name} has no such question.`);
  const { q } = s;
  const { part, stands } = b.parts.find((x) => x.part.n === q.part)!;
  const before = all[all.indexOf(s) - 1];
  const then = stands.slice(stands.indexOf(s) + 1).find((x) => !x.decided);
  const [fact, names, plays, filled] = await Promise.all([factFor(ctx, p, place, b, id), people(ctx, s.by ? [s.by] : []), playsIn(ctx.dbRead, p.orgId, place.id), place.desk && id === 'hours' ? filledFor(ctx, p, place.id, s) : undefined]);
  const by = s.by ? names.get(s.by) : undefined;
  return {
    ...top,
    at: 'ask',
    parts: b.parts.flatMap((x) => (x.part.n === PLAYS_PART ? [{ name: x.part.name, href: playbookHref(place.slug, 'plays'), decided: plays.length > 0, on: false }] : x.stands.length ? [{ name: x.part.name, href: playbookHref(place.slug, (firstLeft(x.stands) ?? x.stands[0]!).q.id), decided: x.stands.every((y) => y.decided), on: x.part === part }] : [])),
    id,
    of: stands.length > 1 ? `${part.name}, ${stands.indexOf(s) + 1} of ${stands.length}` : part.name,
    ask: q.ask,
    why: q.why,
    many: q.many === true,
    choices: q.choices.filter((c) => place.desk || !c.desk).map(({ desk: _, ...c }) => ({ ...c, usual: q.usual.includes(c.id) })),
    details: q.details,
    people: q.details.some((d) => d.kind === 'people') ? b.people.map((h) => ({ id: h.id, name: h.name })) : [],
    answer: s.answer,
    ...(filled ? { filled } : {}),
    usual: q.usual,
    tell: place.desk && b.people.some((h) => h.id !== p.userId),
    ...(s.own ? { own: s.own.each ? `Now each group has a time of its own. ${s.own.each}. An answer here gives every group the same time.` : `Now it is ${lengthText(s.answer.pick[0]!)}, as somebody set it in the space's settings.` } : {}),
    ...(s.at ? { given: `${by ? nameOf(by) : 'Someone'} decided this on ${calendarDay(dayOf(s.at))}` } : {}),
    ...(fact ? { fact } : {}),
    kept: q.kept,
    ...(mayDecide(place, q) ? {} : { closed: `Only the owner of ${place.name} decides this.` }),
    ...(SETTINGS[id] && place.owns ? { settings: `/settings/spaces/${encodeURIComponent(place.slug)}${SETTINGS[id]}` } : {}),
    back: before ? playbookHref(place.slug, before.q.id) : playbookHref(place.slug),
    then: then ? playbookHref(place.slug, then.q.id) : playbookHref(place.slug),
  };
}

export function playbookRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const open = async (c: Context<HubEnv>, slug: string, build: (p: Principal, place: Place, top: Top) => Promise<PlaybookPage>) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const place = await placeOf(ctx, p, slug);
    const { tabs, desks } = await deskTabs(ctx, p, 'playbook', place);
    const view = await build(p, place, { space: { name: place.name, slug: place.slug }, desk: place.desk, tabs, others: desks.filter((d) => d.slug !== place.slug).map((d) => ({ name: d.name, href: playbookHref(d.slug) })) });
    const on = place.standing !== undefined;
    const under: Crumb[] = view.at === 'ask' ? [{ label: view.parts.find((x) => x.on)!.name }] : view.at === 'plays' ? [{ label: PLAYS }] : view.at === 'play' ? [{ label: PLAYS, href: playbookHref(slug, 'plays') }, { label: view.play.title || 'Add a play' }] : [];
    const ask: Crumb[] = [{ label: 'Playbook', ...(under.length ? { href: playbookHref(slug) } : {}) }, ...under];
    return sendPage(ctx, c, { title: view.at === 'ask' ? view.ask : view.at === 'plays' ? PLAYS : view.at === 'play' ? view.play.title || 'Add a play' : `Playbook of ${place.name}`, place: on ? { kind: 'service-desk' } : { kind: 'workspace', slug }, crumbs: [on ? { label: 'Desk', href: '/desk' } : { label: place.name, href: `/w/${encodeURIComponent(slug)}` }, ...ask], view: { kind: 'playbook', ...view } });
  };
  app.get('/playbook/:space', (c) =>
    open(c, c.req.param('space'), async (p, place, top) => {
      const b = await bookOf(ctx.dbRead, p.orgId, place);
      return place.decides && c.req.query('as') !== 'team' ? partsPage(ctx, p, place, top, b) : teamPage(ctx, p, place, top, b);
    }),
  );
  /** A page only whoever decides opens. */
  const deciding = (c: Context<HubEnv>, build: (p: Principal, place: Place, top: Top) => Promise<PlaybookPage>) =>
    open(c, c.req.param('space')!, async (p, place, top) => {
      if (!place.decides) throw new HttpError(403, `The people who run this desk and the owner of ${place.name} decide how it works. You read what they decided in its Playbook.`);
      return build(p, place, top);
    });
  app.get('/playbook/:space/plays', (c) => deciding(c, (p, place, top) => playsPage(ctx, p, place, top)));
  app.get('/playbook/:space/plays/:play', (c) => deciding(c, (p, place, top) => playPage(ctx, p, place, top, c.req.param('play') === 'new' ? undefined : c.req.param('play'))));
  app.get('/playbook/:space/:question', (c) =>
    deciding(c, async (p, place, top) => askPage(ctx, p, place, top, await bookOf(ctx.dbRead, p.orgId, place), c.req.param('question'))),
  );
  return app;
}

export const PLAYBOOK_CSS = `
.playbook{display:flex;flex-direction:column;gap:16px;min-width:0}
.playbook .pmode{margin:0}
.dtabs{display:flex;gap:20px;overflow-x:auto;scrollbar-width:none;border-bottom:1px solid var(--line)}
.dtabs a{flex:none;padding:0 0 9px;border-bottom:2px solid transparent;color:var(--ink2);font-size:var(--fs-l);text-decoration:none}
.dtabs a:hover{color:var(--ink)}
.dtabs a[aria-current]{border-color:var(--accent);color:var(--ink);font-weight:var(--w-strong)}
.phead:has(+.dtabs){padding-bottom:0;border:0}
.pbk-next{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 18px;border:1px solid var(--accent);border-radius:var(--r-card);background:color-mix(in srgb,var(--accent-soft) 60%,var(--panel))}
.pbk-next div{display:flex;flex-direction:column;gap:4px;min-width:0}
.pbk-next small,.pbk-next p{margin:0;color:var(--ink2);font-size:var(--fs-m)}
.pbk-next h2{margin:0;font:400 var(--fs-2xl)/1.15 var(--display);color:var(--ink)}
.pbk-count{margin:2px 0 -4px;color:var(--ink2);font-size:var(--fs-m)}
.pbk-count b{margin-right:10px;color:var(--ink);font-size:var(--fs-l);font-weight:var(--w-strong)}
.pbk-parts{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;margin:0;padding:0;list-style:none}
.pbk-parts li{position:relative;display:flex;flex-direction:column;gap:3px;min-width:0;padding:12px 14px 14px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel)}
.pbk-parts li:hover{background:var(--hover)}
.pbk-top{display:flex;align-items:center;justify-content:space-between;min-height:24px;margin-bottom:5px;color:var(--ink2);font-size:var(--fs-m)}
.pbk-parts a{color:var(--ink);font-size:var(--fs-l);font-weight:var(--w-strong);text-decoration:none}
.pbk-parts a::after{content:"";position:absolute;inset:0}
.pbk-parts li>span:last-child{color:var(--ink2);font-size:var(--fs-m);text-wrap:pretty}
.pbk-pill{flex:none;padding:2px 9px;border-radius:var(--r-pill);font:var(--w-medium) var(--fs-s)/18px var(--font);white-space:nowrap}
.pbk-pill.decided{background:var(--ok-bg);color:var(--ok-ink)}
.pbk-pill.usual{background:var(--accent-soft);color:var(--accent-ink)}
.pbk-pill.yours{background:var(--warn-bg);color:var(--warn-ink)}
.pbk-card{padding:16px 18px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel)}
.pbk-card h2{margin:0 0 4px;font:var(--w-strong) var(--fs-l)/1.3 var(--font);color:var(--ink)}
.pbk-card p{margin:0;color:var(--ink2);font-size:var(--fs-m);line-height:1.5}
.pbk-big{display:block;margin:2px 0 4px;font:400 var(--fs-3xl)/1.1 var(--display);color:var(--ink)}
.pbk-team{padding:4px 18px}
.pbk-team section{display:grid;grid-template-columns:minmax(150px,1fr) minmax(0,3fr);gap:4px 20px;padding:14px 0}
.pbk-team section+section{border-top:1px solid var(--line)}
.pbk-team h2{margin:0;font:var(--w-strong) var(--fs-l)/1.5 var(--font)}
.pbk-team p{margin:0 0 4px;max-width:70ch;font-size:var(--fs-l);line-height:1.5;color:var(--ink)}
.pbk-ask{display:grid;grid-template-columns:200px minmax(0,1fr) 260px;gap:24px;align-items:start}
.pbk-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.pbk-list a{display:flex;align-items:center;gap:9px;padding:7px 10px;border-radius:var(--r-m);color:var(--ink);font-size:var(--fs-m);text-decoration:none}
.pbk-list a:hover{background:var(--hover)}
.pbk-list a[aria-current]{background:var(--accent-soft);color:var(--accent-ink);font-weight:var(--w-strong)}
.pbk-tick{flex:none;display:grid;place-items:center;width:16px;height:16px;border-radius:50%;background:var(--ok-fill);color:var(--panel)}
.pbk-tick.open{background:none;box-shadow:inset 0 0 0 1.5px var(--line2)}
.pbk-mid,.pbk-side{display:flex;flex-direction:column;gap:12px;min-width:0}
.pbk-of,.pbk-why,.pbk-own{margin:0;color:var(--ink2);font-size:var(--fs-m);text-wrap:pretty}
.pbk-of{display:flex;flex-wrap:wrap;gap:2px 14px}
.pbk-mid h1{margin:-6px 0 0;font:400 var(--fs-3xl)/1.12 var(--display);color:var(--ink);text-wrap:balance}
.pbk-why{font-size:var(--fs-l);line-height:1.5}
.pbk-pick{display:flex;align-items:flex-start;gap:12px;width:100%;padding:13px 16px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel);color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.pbk-pick:hover:not(:disabled){border-color:var(--line2)}
.pbk-pick:disabled{cursor:default}
.pbk-pick[aria-checked=true]{border-color:var(--accent);background:color-mix(in srgb,var(--accent-soft) 60%,var(--panel))}
.pbk-pick>i{flex:none;display:grid;place-items:center;width:18px;height:18px;margin-top:2px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--line2);color:var(--panel)}
.pbk-pick[role=checkbox]>i{border-radius:var(--r-xs)}
.pbk-pick[role=radio][aria-checked=true]>i{box-shadow:inset 0 0 0 5.5px var(--accent)}
.pbk-pick[role=checkbox][aria-checked=true]>i{background:var(--accent);box-shadow:none}
.pbk-pick>span{display:flex;flex-direction:column;gap:2px;min-width:0}
.pbk-pick b{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;font-size:var(--fs-l);font-weight:var(--w-strong)}
.pbk-pick small{color:var(--ink2);font-size:var(--fs-m);line-height:1.45}
.pbk-picks{display:flex;flex-direction:column;gap:10px}
.pbk-rows{display:flex;flex-direction:column;gap:4px;padding:10px 18px}
.pbk-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 14px;min-height:34px;font-size:var(--fs-m);color:var(--ink)}
.pbk-val{display:inline-flex;align-items:center;min-height:26px;padding:2px 12px;border:0;border-radius:var(--r-pill);background:var(--well);color:var(--ink);font:var(--w-medium) var(--fs-m)/20px var(--font);cursor:pointer}
.pbk-val:hover:not(:disabled){background:var(--hover)}
.pbk-val[aria-pressed=true]{background:var(--accent-soft);color:var(--accent-ink)}
.pbk-set{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.pbk-foot{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.pbk-foot>.apart{margin-left:auto}
.pbk-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:12px}
.pbk-two h2{margin-bottom:8px}
.pbk-know{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none;font-size:var(--fs-m);color:var(--ink)}
.pbk-know li{display:flex;align-items:center;justify-content:space-between;gap:12px}
.pbk-news h3{margin:0 0 4px;font:var(--w-strong) var(--fs-l)/1.3 var(--font);color:var(--ink)}
.pbk-news .btn{margin-top:10px}
.pbk-tell{border-color:var(--accent)}
.pbk-find{width:100%;max-width:none;min-height:44px;padding-inline:16px;border-radius:var(--r-card);font-size:var(--fs-l)}
.pbk-head{margin:4px 0 -6px;font:var(--w-strong) var(--fs-l)/1.3 var(--font);color:var(--ink)}
.pbk-plays{margin:0;padding:0;list-style:none;overflow:hidden}
.pbk-plays>li+li{border-top:1px solid var(--line)}
.pbk-plays>li>a,.pbk-plays summary{display:flex;flex-wrap:wrap;align-items:center;gap:2px 16px;min-height:48px;padding:8px 18px;color:var(--ink);font-size:var(--fs-l);text-decoration:none;cursor:pointer;list-style:none}
.pbk-plays summary::-webkit-details-marker{display:none}
.pbk-plays>li>a:hover,.pbk-plays summary:hover{background:var(--hover)}
.pbk-plays b{font-weight:var(--w-strong)}
.pbk-plays :is(small,span){color:var(--ink2);font-size:var(--fs-m)}
.pbk-plays :is(b+span,small+span){margin-left:auto}
.pbk-plays>li>a>span:last-child{min-width:100px;text-align:right}
.pbk-plays ol{display:flex;flex-direction:column;gap:10px;margin:0;padding:4px 18px 18px 38px;font-size:var(--fs-l);line-height:1.5}
.pbk-plays ol small{display:block}
.pbk-write{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:20px;align-items:start}
.pbk-form{display:flex;flex-direction:column;gap:14px}
.pbk-form label,.pbk-form>div:not(.pbk-foot),.pbk-extra label{display:flex;flex-direction:column;gap:6px;color:var(--ink2);font-size:var(--fs-m)}
.pbk-form .field,.pbk-steps .field{width:100%;max-width:none}
.pbk-steps{display:flex;flex-direction:column;gap:10px;margin:0;padding:0;list-style:none}
.pbk-steps>li{display:grid;grid-template-columns:20px minmax(0,1fr) auto;align-items:center;gap:10px 12px;padding:12px 14px}
.pbk-num{color:var(--ink2);font-size:var(--fs-m);text-align:center}
.pbk-tools{display:flex}
.pbk-tools .flip{transform:rotate(180deg)}
.pbk-extra{grid-column:2/-1;display:flex;flex-wrap:wrap;align-items:end;gap:10px 14px}
.pbk-extra label{flex:1 1 180px}
.pbk-extra small{flex:1 1 100%;color:var(--ink2);font-size:var(--fs-s)}
@container (max-width:900px){.pbk-write{grid-template-columns:minmax(0,1fr)}}
@container (max-width:1000px){.pbk-ask{grid-template-columns:minmax(0,1fr) 240px}.pbk-ask>.pbk-list{display:none}}
@container (max-width:700px){.pbk-ask{grid-template-columns:minmax(0,1fr)}.pbk-team section{grid-template-columns:minmax(0,1fr)}.pbk-next{flex-direction:column;align-items:stretch;gap:12px}.pbk-foot>.apart{margin-left:0}}
@media (max-width:640px){.playbook .btn,.pbk-val{min-height:44px}.dtabs{display:none}.pbk-foot .btn{flex:1}.pbk-foot .primary{flex-basis:100%;order:-1}}
`;
