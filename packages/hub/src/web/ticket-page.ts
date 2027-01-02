/**
 * A desk's ticket as the people who work it open it (VAN-3094 point 9): the
 * talk first, the reply under it, and beside it what the desk does when the
 * customer goes quiet. A reply ends with what happens next, so no ticket is
 * left with no next step. Anyone else, and a closed ticket, has the item's
 * own page, which also holds everything this one leaves out (`?all=1`).
 */
import { bodyHtml, keysOf } from './decisions-page.ts';
import { dayStartOf, dayOf } from '../day.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { WorkspaceRow } from '../authz.ts';
import { handsOf, otherDesks } from '../service-desk/hand.ts';
import { ticketsOf } from '../service-desk/queue.ts';
import { keepRead } from '../service-desk/reads.ts';
import { desksOf, works } from '../service-desk/roster.ts';
import { timeAhead, type DeskRow } from '../service-desk/rows.ts';
import { isHigh, spanOf, type DeskRules } from '../service-desk/rules.ts';
import { draftFor, type DraftFor } from '../service-desk/draft.ts';
import { dialled, filledLink, playShort, stepNote, type Filled, type Play, type StepKind } from '../service-desk/playbook/plays.ts';
import { laterAt, stepsOf, waitsFor, type Steps, type StepStand } from '../service-desk/steps.ts';
import { talkedOn, wordsOf } from '../service-desk/talked.ts';
import type { Ticket } from '../service-desk/tickets.ts';
import { HIGH_WORDS } from '../service-desk/playbook/questions.ts';
import { HOUR_MS, type WorkCalendar } from '../time/working.ts';
import { linksFor } from '../text/links.ts';
import type { Found } from '../tracking/access.ts';
import type { Audience } from '../tracking/audience.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { filesOf } from '../tracking/item-pages.ts';
import { classOf, type KindDef } from '../tracking/kinds.ts';
import { asks } from '../tracking/questions.ts';
import { bodyOf, people } from '../tracking/read.ts';
import { isRequest } from '../tracking/risk.ts';
import { thingHref, thingOf } from '../tracking/thing-ref.ts';
import { embedsFrom } from './item-files.ts';
import { itemHref } from './item-href.ts';
import { itemTalk } from './item-notes.ts';
import { timelineOf } from './item-timeline.ts';
import { noteRow, type DraftReply, type NoteWriter } from './notes-model.ts';
import { nameOf } from './people.ts';
import { normalAddress } from '../auth/address.ts';

/** How many of the one who asked's other tickets the page names. */
const OTHERS = 5;

/** One thing said on a ticket, whoever said it. */
export interface TicketSaid {
  readonly id: string;
  readonly at: string;
  readonly writer: NoteWriter;
  readonly mine: boolean;
  /** Its words as HTML. */
  readonly html: string;
  /** A reply that waits for a person's Send, and what they may do with it. */
  readonly draft?: DraftReply;
  /** Who sent it, when it waited as a draft. */
  readonly sentBy?: string;
  /** Who reads it, when the team wrote it; none for what came from outside the team. */
  readonly to?: Audience;
  readonly files: readonly { readonly id: string; readonly name: string; readonly href?: string }[];
}

/** One step of the list a ticket follows. */
export interface TicketStep {
  readonly id: string;
  readonly kind: StepKind;
  readonly text: string;
  /** The small line under it, while nobody did it. */
  readonly note?: string;
  /** What that line opens. */
  readonly href?: string;
  readonly done?: { readonly at: string; /** Who did it, when the reader did not. */ readonly by?: string; readonly said?: string };
  /** The list no longer has it, so it cannot be opened again. */
  readonly gone?: true;
}

export interface TicketPlayCard {
  readonly on?: { readonly id: string; readonly title: string; readonly steps: readonly TicketStep[]; /** The next one to do, by its place. */ readonly next?: number };
  /** The lists it could follow, the closest first. */
  readonly fit: readonly { readonly id: string; readonly title: string; readonly short: string }[];
}

export interface TicketPage {
  readonly key: string;
  readonly title: string;
  readonly api: string;
  /** The ticket as the queue says it: its next step, and who has it. */
  readonly row: DeskRow;
  readonly dayHours: number;
  /** It came by mail. */
  readonly byMail?: true;
  /** When the hub read it, so the page counts from the hub's clock. */
  readonly at: string;
  /** Everything said, the oldest first. */
  readonly said: readonly TicketSaid[];
  /** When the desk writes again: the time a reply takes unless its writer picks another, and the others it offers. */
  readonly write: { readonly usual: string; readonly times: readonly string[] };
  /** The same for when the desk asks the customer again. */
  readonly chase: { readonly usual: string; readonly times: readonly string[]; /** What the desk does when they say nothing, in whole sentences. */ readonly says: string; /** The desk calls them now, since they answered nothing in writing. */ readonly call?: true };
  /** What makes a ticket High on this desk, and the priority that marks it so, or takes the mark off. */
  readonly high?: { readonly on: boolean; readonly to: string; readonly reasons: readonly string[] };
  /** What the desk does when this comes in, step by step; none while its Playbook has no list for it. */
  readonly play?: TicketPlayCard;
  /** Sprout has a reply ready to ask for. */
  readonly draft?: DraftFor;
  /** The state that closes it as solved; none when the reader may not close it now. */
  readonly solve?: string;
  /** The questions that wait on the reader, which the item's own page answers. */
  readonly asks: readonly string[];
  /** The things of the catalog it is about, such as what its asker is a contact of; the page asks for each one's name. */
  readonly about: readonly { readonly href: string; readonly key: string }[];
  /** What else the one who asked has open here. */
  readonly others: readonly DeskRow[];
  readonly people: readonly { readonly email: string; readonly name: string; /** The Playbook names them for when someone is stuck. */ readonly first?: true }[];
  readonly desks: readonly { readonly slug: string; readonly name: string }[];
  /** The item's own page. */
  readonly all: string;
}

const HALF_HOUR = HOUR_MS / 2;

/** The times a person may pick for a next step, the soonest first: later today, the next morning, and some days on, each on the half hour. */
function timesFrom(cal: WorkCalendar, now: number, usual: number, at?: number): { readonly usual: string; readonly times: readonly string[] } {
  const day = cal.dayHours * HOUR_MS;
  const round = (at: number | undefined): number[] => (at === undefined ? [] : [Math.ceil(at / HALF_HOUR) * HALF_HOUR]);
  const mornings = (from: number): number[] => round(cal.after(+dayStartOf(dayOf(from + 86_400_000)), 0));
  const [morning] = mornings(now);
  const own = at !== undefined && at > now ? at : (round(cal.after(now, usual))[0] ?? now + 86_400_000);
  const all = [own, ...round(cal.after(now, 2 * HOUR_MS)), ...round(cal.after(now, 4 * HOUR_MS)), ...(morning ? [morning, ...mornings(morning)] : []), ...round(cal.after(now, 5 * day))];
  return { usual: new Date(own).toISOString(), times: [...new Set(all)].sort((a, b) => a - b).map((t) => new Date(t).toISOString()) };
}

/** A length of working time in words: 4 working hours, 2 working days. */
function spanText(ms: number, dayHours: number): string {
  const hours = ms / HOUR_MS;
  const [n, unit] = hours < dayHours ? [hours, 'hour'] : [Math.round(hours / dayHours), 'day'];
  return `${n} working ${unit}${n === 1 ? '' : 's'}`;
}

const TIMES: Readonly<Record<number, string>> = { 1: 'once', 2: 'twice' };

/** What a desk does when whoever asked says nothing. */
function quietWords(rules: DeskRules, after: string): string {
  if (rules.closes === 'never') return `We ask again every ${after.replace(/^1 /, '')}, until they answer.`;
  if (rules.closes === 'owner') return `We write a follow-up after ${after}, ${TIMES[rules.tries] ?? `${rules.tries} times`}, and you send it. Then you say what becomes of it.`;
  return `We ask again after ${after}, ${TIMES[rules.tries] ?? `${rules.tries} times`}. ${rules.closes === 'called' ? 'Then you call. If nobody answers that either, the ticket closes.' : 'Then the ticket closes.'} It opens again when they write in the next ${rules.opens} days.`;
}

const chaseOf = ({ way: { rules, calendar }, high, step }: Ticket, now: number): TicketPage['chase'] => {
  const ms = spanOf(rules.chase, high);
  return { ...timesFrom(calendar, now, ms), says: quietWords(rules, spanText(ms, calendar.dayHours)), ...(step.what === 'chase' && step.then === 'call' ? { call: true as const } : {}) };
};

/** The steps of a ticket as its card shows them. */
function playCard(on: Steps | undefined, fit: readonly Play[], t: Ticket, by: { readonly fill: Filled; readonly name: (id: string | null) => string | undefined }, now: number): TicketPlayCard {
  const back = waitsFor(on) && t.step.said && t.step.what === 'write' ? t.step.at : undefined;
  const step = (s: StepStand, i: number): TicketStep => {
    const who = s.done && by.name(s.done.by);
    const note = back !== undefined && i === on!.next ? `Comes back to you ${timeAhead(back, now)}` : stepNote(s);
    const href = s.link ? filledLink(s.link, by.fill) : s.phone ? dialled(s.phone) : undefined;
    return { id: s.id, kind: s.kind, text: s.text, ...(s.done ? { done: { at: s.done.at, ...(who ? { by: who } : {}), ...(s.done.said ? { said: s.done.said } : {}) } } : note ? { note, ...(href ? { href } : {}) } : {}), ...(s.gone ? { gone: true as const } : {}) };
  };
  return { ...(on ? { on: { ...on.play, steps: on.steps.map(step), ...(on.next !== undefined ? { next: on.next } : {}) } } : {}), fit: fit.map((p) => ({ id: p.id, title: p.title, short: playShort(p) })) };
}

/** The mark a ticket's menu offers: High, or back from it; none on a kind with no such priority. */
function highOf(def: KindDef, t: Ticket): TicketPage['high'] {
  const choices = def.labels.find((l) => l.name === 'priority')?.choices ?? [];
  const to = t.high ? choices.find((c) => /^(medium|normal)$/i.test(c)) : (choices.find((c) => /^high$/i.test(c)) ?? choices.find(isHigh));
  return to ? { on: t.high, to, reasons: t.way.rules.high.flatMap((id) => HIGH_WORDS[id] ?? []) } : undefined;
}

/** An open ticket of a desk the reader works, as its page; none for anything else, which the item's own page shows. */
export async function ticketPage(ctx: AppContext, p: Principal, f: Found, ws: Pick<WorkspaceRow, 'id' | 'slug'>): Promise<TicketPage | undefined> {
  const { item } = f;
  if (isRequest(f.kind.definition) && item.class === 'done') await keepRead(ctx, p, item);
  if (!isRequest(f.kind.definition) || item.class === 'done' || item.class === 'parked' || f.locked || f.managed || f.bundled) return undefined;
  const mine = (await desksOf(ctx.dbRead, p)).filter(works);
  if (!mine.some((d) => d.id === ws.id)) return undefined;
  const now = Date.now();
  const beside = item.askerId ? ctx.dbRead.query<{ id: string }>("select id from items where asker_id = $1 and workspace_id = any($2::text[]) and id <> $3 and class not in ('done', 'parked') order by created_at desc limit $4", [item.askerId, mine.map((d) => d.id), item.id, OTHERS]) : Promise.resolve([]);
  const [others, mails, tl, body, files, members, staff, desks, names] = await Promise.all([beside, ctx.dbRead.query('select 1 from item_mails where item_id = $1 limit 1', [item.id]), timelineOf(ctx, f), bodyOf(ctx, item), filesOf(ctx, f), membersOf(ctx.dbRead, p.orgId, f.kind.definition), handsOf(ctx.dbRead, ws.id), otherDesks(ctx, p, mine, ws.id), people(ctx, item.askerId ? [item.askerId] : [])]);
  const [queue, talk] = await Promise.all([ticketsOf(ctx, p, mine, now, [item.id, ...others.map((o) => o.id)]), itemTalk(ctx, p, f, tl)]);
  const row = queue.rows.find((r) => r.id === item.id);
  const t = queue.tickets.get(item.id);
  if (!row || !t) return undefined;
  const { rules, calendar } = t.way;
  const { on, fit } = await stepsOf(ctx.dbRead, item, body ?? '');
  const later = waitsFor(on);
  const doers = new Map(staff.map((h) => [h.id, h.name]));
  const draft = draftFor(ctx, p, t, on);
  const high = highOf(f.kind.definition, t);
  const keys = await linksFor(ctx, p, [...new Set([...keysOf(body ?? ''), ...talk.keys])]);
  const attached = embedsFrom(item.key, files);
  const asker = item.askerId ? (names.get(item.askerId) ?? 'a person') : undefined;
  const said = talkedOn(item, talk, tl).map(({ word: w, thread, n, theirs, to }): TicketSaid => ({
    id: w.id,
    at: w.at,
    writer: w.writer,
    mine: w.mine && !theirs,
    html: bodyHtml(`said-${w.id}`, wordsOf(w), keys, attached),
    ...(theirs ? {} : { to }),
    ...(w.draft ? { draft: w.draft } : {}),
    ...(w.sentBy ? { sentBy: w.sentBy.name.replace(/^You$/, 'you') } : {}),
    files: noteRow(thread, keys, attached).said[n]!.files ?? [],
  }));
  const first: TicketSaid = {
    id: 'asked',
    at: row.since,
    writer: asker ? { by: 'person', who: asker, name: item.askerId === p.userId ? 'You' : (row.who ?? asker) } : { by: 'proof', who: 'Vantage', name: 'Vantage' },
    mine: false,
    html: bodyHtml('said-asked', body?.trim() || item.title, keys, attached),
    files: [],
  };
  const solve = openMoves(f.kind.definition, item, f.caller, members).find((m) => classOf(f.kind.definition, m.to) === 'done')?.to;
  return {
    key: item.key,
    title: item.title,
    api: `/api/v1/items/${encodeURIComponent(item.key)}`,
    row,
    dayHours: calendar.dayHours,
    ...(mails.length ? { byMail: true as const } : {}),
    at: new Date(now).toISOString(),
    said: [first, ...said],
    write: timesFrom(calendar, now, spanOf(item.class === 'in-progress' ? rules.underWay : rules.word, t.high), later && (t.step.said && t.step.what === 'write' ? t.step.at : laterAt(later, calendar, now))),
    chase: chaseOf(t, now),
    ...(high ? { high } : {}),
    ...(on || fit.length ? { play: playCard(on, fit, t, { fill: { ticket: item.key, title: item.title, name: asker ? nameOf(asker) : '', email: normalAddress(asker) ?? '' }, name: (id) => (id === p.userId ? undefined : ((id && doers.get(id)) ?? 'Someone')) }, now) } : {}),
    // A reply that waits for a Send is the one to read: Sprout writes no second one beside it.
    ...(draft && !said.some((x) => x.draft) ? { draft } : {}),
    ...(solve ? { solve } : {}),
    asks: item.questions.filter((q) => asks(q, p)).map((q) => q.header || q.text),
    about: item.links.flatMap((l) => {
      const thing = l.rel === 'about' ? thingOf(l.target) : undefined;
      return thing ? [{ href: thingHref(thing), key: thing.key }] : [];
    }),
    others: queue.rows.filter((r) => r.id !== item.id),
    people: staff.filter((h) => !(item.owner?.kind === 'user' && item.owner.id === h.id)).map(({ id, email, name }) => ({ email, name, ...(rules.help.includes(id) ? { first: true as const } : {}) })),
    desks,
    all: `${itemHref(ws.slug, item.key)}?all=1`,
  };
}

export const TICKET_CSS = `
.ticket{display:flex;flex-direction:column;gap:14px;min-width:0}
.ticket .pmode{margin:0}
.tk-pills{display:flex;flex-wrap:wrap;gap:8px}
.tk-more{padding-inline:8px}
.tk-cols{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:16px;align-items:start}
.tk-main,.tk-side,.tk-talk{display:flex;flex-direction:column;gap:12px;min-width:0}
.tk-talk{margin:0;padding:0;list-style:none}
.tk-said,.tk-card,.tk-box,.tk-hand{padding:16px 18px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel)}
.tk-said.mine{border-color:color-mix(in srgb,var(--accent) 25%,var(--line));background:color-mix(in srgb,var(--accent-soft) 55%,var(--panel))}
.tk-said.team{border-style:dashed}
.tk-by{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;color:var(--ink2);font-size:var(--fs-m)}
.tk-by b{color:var(--ink);font-size:var(--fs-l);font-weight:var(--w-strong)}
.tk-w{margin-top:8px;color:var(--ink);font-size:var(--fs-l);line-height:1.5;overflow-wrap:anywhere}
.tk-w>*{margin:0;text-wrap:pretty}
.tk-w>*+*{margin-top:8px}
.tk-w>:is(pre,table){max-width:100%;overflow-x:auto}
.tk-files{display:flex;flex-wrap:wrap;gap:4px 14px;margin:8px 0 0;font-size:var(--fs-m)}
.tk-said .dr{margin-top:12px}
.tk-box{display:flex;flex-direction:column;gap:10px;border-color:var(--accent)}
.tk-to,.tk-next,.tk-time,.tk-acts{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.tk-to>.btn{margin-left:auto}
.tk-chip,.tk-time .selbtn{min-height:26px;padding:3px 10px;border:0;border-radius:var(--r-pill);background:var(--well);color:var(--ink2);font:var(--w-medium) var(--fs-s)/18px var(--font);cursor:pointer}
.tk-to .tk-chip{background:none}
.tk-chip:hover{color:var(--ink)}
.tk-to .tk-chip[aria-pressed=true],.tk-chip[aria-pressed=true],.tk-time .selbtn{background:var(--accent-soft);color:var(--accent-ink)}
.tk-time .field{width:auto}
.tk-time small{color:var(--bad-ink)}
.tk-box .nt-field .field{padding:0;border:0;background:none;box-shadow:none;outline:0;font-size:var(--fs-l);line-height:1.5;min-height:63px}
.tk-box .nt-files{margin:0;padding:0;list-style:none}
.tk-then{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding-top:12px;border-top:1px solid var(--line);color:var(--ink2);font-size:var(--fs-m)}
.tk-then>.btn{margin-left:auto}
.tk-card h2{margin:0 0 6px;font:var(--w-strong) var(--fs-l)/1.3 var(--font);color:var(--ink)}
.tk-card p{margin:0;color:var(--ink2);font-size:var(--fs-m);line-height:1.5}
.tk-card p+p{margin-top:8px}
.tk-card p>:is(a,span){display:block}
.tk-hand{display:flex;flex-wrap:wrap;align-items:end;gap:10px 14px}
.tk-hand label{display:flex;flex-direction:column;gap:4px;flex:1 1 220px;color:var(--ink2);font-size:var(--fs-s)}
.tk-hand .field{width:100%;max-width:none}
.tk-high{flex:1 1 320px;color:var(--ink2);font-size:var(--fs-m)}
.tk-high b{color:var(--ink)}
.tk-high ul{margin:6px 0 0;padding-left:18px}
.tk-card .tk-acts{margin-top:10px}
.tk-from{margin-left:auto;color:var(--ink2);font-size:var(--fs-m)}
.tk-to>.tk-from+.btn{margin-left:0}
.tk-card .ps-title{display:flex;flex-direction:column;gap:4px;margin-bottom:14px;font:400 var(--fs-2xl)/1.15 var(--display)}
.ps-title small{color:var(--ink2);font:400 var(--fs-m)/1.4 var(--font)}
.ps-list{display:flex;flex-direction:column;gap:16px;margin:0;padding:0;list-style:none}
.ps-list>li{display:grid;grid-template-columns:20px minmax(0,1fr);gap:12px;color:var(--ink);font-size:var(--fs-l);line-height:20px}
.ps-list>li.next>div>span{font-weight:var(--w-strong)}
.ps-list>li>div{display:flex;flex-direction:column;gap:2px;min-width:0;overflow-wrap:anywhere}
.ps-list small{color:var(--ink2);font-size:var(--fs-m)}
.ps-list small a{color:inherit;text-decoration:underline;text-underline-offset:2px}
.ps-press{position:relative;display:block;width:20px;height:20px;padding:0;border:0;background:none;cursor:pointer}
.ps-press::after{content:"";position:absolute;inset:-12px}
.ps-ring{display:grid;place-items:center;width:20px;height:20px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--ink2);color:var(--panel)}
.ps-press:hover .ps-ring:not(.done){box-shadow:inset 0 0 0 1.5px var(--accent)}
.ps-ring.done{background:var(--ok-fill);box-shadow:none}
.ps-said{display:flex;gap:8px;margin-top:6px}
.ps-said .field{min-width:0;flex:1}
.ps-pick{display:flex;flex-direction:column;margin:10px -8px -6px;padding:0;list-style:none}
.ps-pick button{display:flex;align-items:baseline;justify-content:space-between;gap:10px;width:100%;min-height:34px;padding:6px 8px;border:0;border-radius:var(--r-m);background:none;color:var(--ink);font:inherit;font-size:var(--fs-l);text-align:left;cursor:pointer}
.ps-pick button:hover{background:var(--hover)}
.ps-pick small{flex:none;color:var(--ink2);font-size:var(--fs-m)}
.ps-card .ps-else{margin:16px 0 0;padding:0;border:0;background:none;color:var(--ink2);font:var(--fs-m)/20px var(--font);cursor:pointer}
.ps-card .ps-else:hover{color:var(--ink)}
@media (max-width:900px){.tk-cols{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){.ticket .ptitle{flex-wrap:wrap}.ticket :is(.btn,.tk-chip,.tk-time .selbtn){min-height:44px}.tk-said,.tk-card,.tk-box,.tk-hand{padding:14px}.tk-then>.btn{flex:1 1 100%;margin:0;justify-content:center}}
`;
