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
import { bookOf, minutesFor, partState, type Book, type Stand } from '../service-desk/playbook/book.ts';
import { dialled, playShort, stepNote, type Play, type PlayBody } from '../service-desk/playbook/plays.ts';
import { playsIn, timesUsed, typesIn } from '../service-desk/playbook/plays-store.ts';
import { mayDecide, placeOf, type Place } from '../service-desk/playbook/decide.ts';
import { factOf, type Fact } from '../service-desk/playbook/facts.ts';
import type { Answer, Choice, Detail } from '../service-desk/playbook/questions.ts';
import { lengthText } from '../service-desk/playbook/words.ts';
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
  readonly back: string;
}

export interface PlaybookTeam extends Top {
  readonly at: 'team';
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
  readonly usual: readonly string[];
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

const said = (s: Stand, b: Book): string => (s.own?.each ? `Each group has a time of its own. ${s.own.each}.` : s.q.team(s.answer, b.name));
const few = (s: Stand, b: Book): string => (s.own?.each ? 'A time for each group' : s.q.short(s.answer, b.name));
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
  const left = b.parts.flatMap((x) => x.stands).filter((s) => !s.decided && s.q.yours && mayDecide(place, s.q));
  const next = left[0];
  const [fact, plays, used] = await Promise.all([next ? factFor(ctx, p, place, b, next.q.id) : undefined, playsIn(ctx.dbRead, p.orgId, place.id), timesUsed(ctx.dbRead, p.orgId, place.id)]);
  return {
    ...top,
    at: 'parts',
    add: playbookHref(place.slug, 'plays/new'),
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
  const [plays, used, types] = await Promise.all([playsIn(ctx.dbRead, p.orgId, place.id), timesUsed(ctx.dbRead, p.orgId, place.id), typesIn(ctx.dbRead, p.orgId, place.id)]);
  const play = plays.find((x) => x.id === id);
  if (id !== undefined && !play) throw new HttpError(404, `The Playbook of ${place.name} has no such list of steps.`);
  const by = play?.by ? (await people(ctx, [play.by])).get(play.by) : undefined;
  return { ...top, at: 'play', ...(play ? { id: play.id, given: `${by ? nameOf(by) : 'Someone'} wrote this on ${calendarDay(dayOf(play.at))}` } : {}), play: play ? { title: play.title, types: play.types, steps: play.steps } : { title: '', types: [], steps: [] }, types, used: (id && used.get(id)) || 0, back: playbookHref(place.slug, 'plays') };
}

async function teamPage(ctx: AppContext, p: Principal, place: Place, top: Top, b: Book): Promise<PlaybookTeam> {
  return { ...top, at: 'team', plays: (await playsIn(ctx.dbRead, p.orgId, place.id)).map(rowOf), parts: b.parts.flatMap(({ part, stands }) => (stands.length ? [{ name: part.name, says: stands.map((s) => said(s, b)) }] : [])), ...(place.decides ? { back: playbookHref(place.slug) } : {}) };
}

async function askPage(ctx: AppContext, p: Principal, place: Place, top: Top, b: Book, id: string): Promise<PlaybookAsk> {
  const all = b.parts.flatMap((x) => x.stands);
  const s = all.find((x) => x.q.id === id);
  if (!s) throw new HttpError(404, `The Playbook of ${place.name} has no such question.`);
  const { q } = s;
  const { part, stands } = b.parts.find((x) => x.part.n === q.part)!;
  const before = all[all.indexOf(s) - 1];
  const then = stands.slice(stands.indexOf(s) + 1).find((x) => !x.decided);
  const [fact, names, plays] = await Promise.all([factFor(ctx, p, place, b, id), people(ctx, s.by ? [s.by] : []), playsIn(ctx.dbRead, p.orgId, place.id)]);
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
    usual: q.usual,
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
.pb-next{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 18px;border:1px solid var(--accent);border-radius:var(--r-card);background:color-mix(in srgb,var(--accent-soft) 60%,var(--panel))}
.pb-next div{display:flex;flex-direction:column;gap:4px;min-width:0}
.pb-next small,.pb-next p{margin:0;color:var(--ink2);font-size:var(--fs-m)}
.pb-next h2{margin:0;font:400 var(--fs-2xl)/1.15 var(--display);color:var(--ink)}
.pb-count{margin:2px 0 -4px;color:var(--ink2);font-size:var(--fs-m)}
.pb-count b{margin-right:10px;color:var(--ink);font-size:var(--fs-l);font-weight:var(--w-strong)}
.pb-parts{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;margin:0;padding:0;list-style:none}
.pb-parts li{position:relative;display:flex;flex-direction:column;gap:3px;min-width:0;padding:12px 14px 14px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel)}
.pb-parts li:hover{background:var(--hover)}
.pb-top{display:flex;align-items:center;justify-content:space-between;min-height:24px;margin-bottom:5px;color:var(--ink2);font-size:var(--fs-m)}
.pb-parts a{color:var(--ink);font-size:var(--fs-l);font-weight:var(--w-strong);text-decoration:none}
.pb-parts a::after{content:"";position:absolute;inset:0}
.pb-parts li>span:last-child{color:var(--ink2);font-size:var(--fs-m);text-wrap:pretty}
.pb-pill{flex:none;padding:2px 9px;border-radius:var(--r-pill);font:var(--w-medium) var(--fs-s)/18px var(--font);white-space:nowrap}
.pb-pill.decided{background:var(--ok-bg);color:var(--ok-ink)}
.pb-pill.usual{background:var(--accent-soft);color:var(--accent-ink)}
.pb-pill.yours{background:var(--warn-bg);color:var(--warn-ink)}
.pb-card{padding:16px 18px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel)}
.pb-card h2{margin:0 0 4px;font:var(--w-strong) var(--fs-l)/1.3 var(--font);color:var(--ink)}
.pb-card p{margin:0;color:var(--ink2);font-size:var(--fs-m);line-height:1.5}
.pb-big{display:block;margin:2px 0 4px;font:400 var(--fs-3xl)/1.1 var(--display);color:var(--ink)}
.pb-team{padding:4px 18px}
.pb-team section{display:grid;grid-template-columns:minmax(150px,1fr) minmax(0,3fr);gap:4px 20px;padding:14px 0}
.pb-team section+section{border-top:1px solid var(--line)}
.pb-team h2{margin:0;font:var(--w-strong) var(--fs-l)/1.5 var(--font)}
.pb-team p{margin:0 0 4px;max-width:70ch;font-size:var(--fs-l);line-height:1.5;color:var(--ink)}
.pb-ask{display:grid;grid-template-columns:200px minmax(0,1fr) 260px;gap:24px;align-items:start}
.pb-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.pb-list a{display:flex;align-items:center;gap:9px;padding:7px 10px;border-radius:var(--r-m);color:var(--ink);font-size:var(--fs-m);text-decoration:none}
.pb-list a:hover{background:var(--hover)}
.pb-list a[aria-current]{background:var(--accent-soft);color:var(--accent-ink);font-weight:var(--w-strong)}
.pb-tick{flex:none;display:grid;place-items:center;width:16px;height:16px;border-radius:50%;background:var(--ok-fill);color:var(--panel)}
.pb-tick.open{background:none;box-shadow:inset 0 0 0 1.5px var(--line2)}
.pb-mid,.pb-side{display:flex;flex-direction:column;gap:12px;min-width:0}
.pb-of,.pb-why,.pb-own{margin:0;color:var(--ink2);font-size:var(--fs-m);text-wrap:pretty}
.pb-of{display:flex;flex-wrap:wrap;gap:2px 14px}
.pb-mid h1{margin:-6px 0 0;font:400 var(--fs-3xl)/1.12 var(--display);color:var(--ink);text-wrap:balance}
.pb-why{font-size:var(--fs-l);line-height:1.5}
.pb-pick{display:flex;align-items:flex-start;gap:12px;width:100%;padding:13px 16px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel);color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.pb-pick:hover:not(:disabled){border-color:var(--line2)}
.pb-pick:disabled{cursor:default}
.pb-pick[aria-checked=true]{border-color:var(--accent);background:color-mix(in srgb,var(--accent-soft) 60%,var(--panel))}
.pb-pick>i{flex:none;display:grid;place-items:center;width:18px;height:18px;margin-top:2px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--line2);color:var(--panel)}
.pb-pick[role=checkbox]>i{border-radius:var(--r-xs)}
.pb-pick[role=radio][aria-checked=true]>i{box-shadow:inset 0 0 0 5.5px var(--accent)}
.pb-pick[role=checkbox][aria-checked=true]>i{background:var(--accent);box-shadow:none}
.pb-pick>span{display:flex;flex-direction:column;gap:2px;min-width:0}
.pb-pick b{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;font-size:var(--fs-l);font-weight:var(--w-strong)}
.pb-pick small{color:var(--ink2);font-size:var(--fs-m);line-height:1.45}
.pb-picks{display:flex;flex-direction:column;gap:10px}
.pb-rows{display:flex;flex-direction:column;gap:4px;padding:10px 18px}
.pb-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 14px;min-height:34px;font-size:var(--fs-m);color:var(--ink)}
.pb-val{display:inline-flex;align-items:center;min-height:26px;padding:2px 12px;border:0;border-radius:var(--r-pill);background:var(--well);color:var(--ink);font:var(--w-medium) var(--fs-m)/20px var(--font);cursor:pointer}
.pb-val:hover:not(:disabled){background:var(--hover)}
.pb-val[aria-pressed=true]{background:var(--accent-soft);color:var(--accent-ink)}
.pb-set{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.pb-foot{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.pb-foot>.apart{margin-left:auto}
.pb-find{width:100%;max-width:none;min-height:44px;padding-inline:16px;border-radius:var(--r-card);font-size:var(--fs-l)}
.pb-head{margin:4px 0 -6px;font:var(--w-strong) var(--fs-l)/1.3 var(--font);color:var(--ink)}
.pb-plays{margin:0;padding:0;list-style:none;overflow:hidden}
.pb-plays>li+li{border-top:1px solid var(--line)}
.pb-plays>li>a,.pb-plays summary{display:flex;flex-wrap:wrap;align-items:center;gap:2px 16px;min-height:48px;padding:8px 18px;color:var(--ink);font-size:var(--fs-l);text-decoration:none;cursor:pointer;list-style:none}
.pb-plays summary::-webkit-details-marker{display:none}
.pb-plays>li>a:hover,.pb-plays summary:hover{background:var(--hover)}
.pb-plays b{font-weight:var(--w-strong)}
.pb-plays :is(small,span){color:var(--ink2);font-size:var(--fs-m)}
.pb-plays :is(b+span,small+span){margin-left:auto}
.pb-plays>li>a>span:last-child{min-width:100px;text-align:right}
.pb-plays ol{display:flex;flex-direction:column;gap:10px;margin:0;padding:4px 18px 18px 38px;font-size:var(--fs-l);line-height:1.5}
.pb-plays ol small{display:block}
.pb-write{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:20px;align-items:start}
.pb-form{display:flex;flex-direction:column;gap:14px}
.pb-form label,.pb-form>div,.pb-extra label{display:flex;flex-direction:column;gap:6px;color:var(--ink2);font-size:var(--fs-m)}
.pb-form .field,.pb-steps .field{width:100%;max-width:none}
.pb-steps{display:flex;flex-direction:column;gap:10px;margin:0;padding:0;list-style:none}
.pb-steps>li{display:grid;grid-template-columns:20px minmax(0,1fr) auto;align-items:center;gap:10px 12px;padding:12px 14px}
.pb-num{color:var(--ink2);font-size:var(--fs-m);text-align:center}
.pb-tools{display:flex}
.pb-tools .flip{transform:rotate(180deg)}
.pb-extra{grid-column:2/-1;display:flex;flex-wrap:wrap;align-items:end;gap:10px 14px}
.pb-extra label{flex:1 1 180px}
.pb-extra small{flex:1 1 100%;color:var(--ink2);font-size:var(--fs-s)}
@container (max-width:900px){.pb-write{grid-template-columns:minmax(0,1fr)}}
@container (max-width:1000px){.pb-ask{grid-template-columns:minmax(0,1fr) 240px}.pb-ask>.pb-list{display:none}}
@container (max-width:700px){.pb-ask{grid-template-columns:minmax(0,1fr)}.pb-team section{grid-template-columns:minmax(0,1fr)}.pb-next{flex-direction:column;align-items:stretch;gap:12px}.pb-foot>.apart{margin-left:0}}
@media (max-width:640px){.playbook .btn,.pb-val{min-height:44px}.dtabs{display:none}.pb-foot .btn{flex:1}.pb-foot .primary{flex-basis:100%;order:-1}}
`;
