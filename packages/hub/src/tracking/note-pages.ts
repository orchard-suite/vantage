/**
 * An item's notes as an agent reads them (VAN-5017): each thread whole, in
 * the order its page lists them, so what still waits on someone comes
 * first, then what was settled and how, then the rest. A reader of a
 * request's public view reads the threads that view shows.
 */
import type { AppContext } from '../context.ts';
import { agentLabels } from '../auth/agents.ts';
import { clockOf } from '../day.ts';
import type { Found } from './access.ts';
import { PART_PAGE, type Page, type Part } from './item-pages.ts';
import { actingText, people } from './item-turn.ts';
import { groupOf, inOrder, talkOf, threadsOf, type Saying, type TalkEvent, type Thread } from './note-threads.ts';
import { mailStates, type MailState } from './note-mail.ts';
import { ownerKey, ownerLabels } from './owner.ts';
import type { PublicEvent } from './public-log.ts';
import { logOf, publicActors, readerOfPublic } from './public-view.ts';
import { STEP_FOUND } from './question-shape.ts';
import { isRequest } from './risk.ts';
import { NEXT_ROUND } from './state.ts';

/** An event of a public stream as a thread reads it. */
export const publicTalk = (events: readonly PublicEvent[]): TalkEvent[] => events.map((e) => ({ position: e.position, at: e.at, actorId: e.actorId, hub: e.actorId === null && !e.agent && e.name === undefined, data: e.data }));

/** Whether nobody is coming to work the item. */
export const isEnded = (f: Pick<Found, 'item'>): boolean => f.item.class === 'done' || f.item.class === 'parked';

/** How a reader names who wrote each event, and whom a thread waits on. */
interface Names {
  readonly who: (e: TalkEvent) => string;
  readonly waits: (t: Thread) => string;
  /** Who a note went to by mail, and whether it went. */
  readonly mailed: (s: Saying) => string;
}

/** The names of a public reader: an asker is named to themselves alone, and an agent is an agent. */
async function publicNames(ctx: AppContext, f: Found, events: readonly PublicEvent[]): Promise<Names> {
  const actor = await publicActors(ctx, f.item, events, readerOfPublic(f));
  const by = new Map(events.map((e) => [e.position, e]));
  return {
    who: (e) => {
      const x = by.get(e.position)!;
      if (x.data.type === 'noted' && x.data.answer && x.actorId === null) return 'the hub, from the help pages';
      return actingText(actor(x) ?? 'the hub', x.agent ? 'an agent' : undefined);
    },
    waits: (t) => (t.waits?.on === 'people' || t.waits?.on === 'answer' ? 'you' : t.waits?.on === 'agent' ? 'an agent' : 'an answer'),
    mailed: () => '',
  };
}

async function teamNames(ctx: AppContext, threads: readonly Thread[]): Promise<Names> {
  const events = threads.flatMap((t) => [...t.said.map((s) => s.event), ...(t.settled ? [t.settled.by] : [])]);
  const [names, agents, owners, mails] = await Promise.all([
    people(ctx, [...events.flatMap((e) => [e.actorId, e.data.type === 'noted' ? (e.data.said?.by ?? null) : null]), ...threads.flatMap((t) => (t.waits?.on === 'people' ? t.waits.ids : []))]),
    agentLabels(ctx.db, events.map((e) => e.agentId)),
    ownerLabels(ctx.db, threads.flatMap((t) => (t.waits?.on === 'answer' ? t.waits.to : []))),
    mailStates(ctx.db, events.flatMap((e) => (e.data.type === 'noted' ? (e.data.sent ?? []).map((m) => m.mail) : []))),
  ]);
  return {
    who: (e) => {
      if (e.data.type === 'noted' && e.data.answer) return `the hub, from the help pages ${e.data.answer.map((x) => x.page).join(', ')}`;
      if (e.data.type === 'noted' && e.data.outside) return `${e.data.outside} by email`;
      // A note an import brought across is its writer's there; the importer is only who carried it.
      const said = e.data.type === 'noted' ? e.data.said : undefined;
      if (said) return said.by ? (names.get(said.by) ?? said.name) : said.name;
      return e.actorId ? actingText(names.get(e.actorId) ?? 'a person', e.agentId ? (agents.get(e.agentId) ?? 'an agent') : undefined) : 'the hub';
    },
    waits: (t) => {
      const w = t.waits;
      if (w?.on === 'answer') return w.to.map((o) => owners.get(ownerKey(o)) ?? 'someone').join(', ');
      if (w?.on === 'people') return w.ids.map((id) => names.get(id) ?? 'a person').join(', ');
      return w?.on === 'agent' ? 'its next run' : w?.on === 'send' ? 'a person, to press Send' : 'an answer';
    },
    mailed: ({ event: { data: d } }) => (d.type === 'noted' && d.sent ? `\n\nSent by email to ${d.sent.map((m) => `${m.to}${MAIL_SAYS[mails.get(m.mail) ?? 'sent']}`).join(', ')}` : ''),
  };
}

const MAIL_SAYS: Readonly<Record<MailState, string>> = { sent: '', waiting: ' (on its way)', failed: ' (it did not go out)' };

const timeOf = (e: TalkEvent): Date => new Date(e.data.type === 'noted' && e.data.said ? e.data.said.at : e.at);

/** What an event of a thread said, with what it did when it did more than speak. */
function wordsOf(s: Saying, publicly: boolean): string {
  const d = s.event.data;
  const files = (publicly || (d.type === 'noted' && d.outside)) && s.files.length ? `\n\nFiles: ${s.files.map((x) => x.name).join(', ')}` : '';
  switch (d.type) {
    case 'noted':
      return `${d.to ? `To ${d.to === NEXT_ROUND ? 'its next run' : `run ${d.to}`}: ` : ''}${s.text}${d.from ? `\n\nFrom ${d.from}` : ''}${files}`;
    case 'moved':
      return `${d.question ? 'Asked' : d.answer !== undefined ? `Answered ${d.answer}, back` : 'Moved'} from ${d.from} to ${d.to}: ${s.text}${d.options ? ` Answers: ${d.options.join(' / ')}.` : ''}`;
    case 'measured':
      return `Measured ${d.value}: ${s.text}`;
    case 'attested':
      return `Attested ${d.points > 0 ? '+' : ''}${d.points} points: ${s.text}`;
    case 'asked':
      return `Asked: ${s.text}`;
    case 'answered': {
      const picked = d.answer === STEP_FOUND ? 'found it done' : (d.answer ?? d.picks?.join(', '));
      return [picked, s.text].filter(Boolean).join('. ') || 'answered with files';
    }
    default:
      return s.text;
  }
}

/** Who reads it, as an agent is told. */
const audience = (s: Saying): string => (s.draft ? 'a draft reply, which its asker has not seen' : s.sent ? `public, sent ${clockOf(new Date(s.sent.at))}` : s.audience);

/** A thread as text: its first words under a head that says who, when, its id, and where it stands; its answers; and what came of it. */
function threadText(t: Thread, n: Names, request: boolean, publicly: boolean): string {
  const [first, ...rest] = t.said;
  const id = (s: Saying): string => `(note ${s.event.position}${s.edited ? ', edited' : ''}`;
  const group = groupOf(t);
  const stands = group === 'open' ? `, open: waits on ${n.waits(t)}` : group === 'settled' ? ', settled' : group === 'work' ? ', for whoever works it next' : '';
  const outcome = t.settled?.outcome;
  return [
    `### ${clockOf(timeOf(first!.event))} ${n.who(first!.event)} ${id(first!)}${request && !publicly ? `, ${audience(first!)}` : ''}${stands})\n\n${wordsOf(first!, publicly)}${n.mailed(first!)}`,
    ...(rest.length ? [rest.map((s) => `- ${clockOf(timeOf(s.event))} ${n.who(s.event)} ${id(s)}${request && !publicly && (s.draft || s.sent) ? `, ${audience(s)}` : ''}): ${wordsOf(s, publicly)}${n.mailed(s)}`).join('\n')] : []),
    ...(t.settled && outcome !== undefined ? [`Settled ${clockOf(new Date(t.settled.by.at))} by ${n.who(t.settled.by)}: ${outcome}`] : []),
  ].join('\n\n');
}

/** An item's notes, a page of threads at a time: what waits on someone first, then what was settled, then the rest, each newest first. */
export async function notes(ctx: AppContext, f: Found, opts: Page = {}): Promise<Part> {
  const limit = Math.min(Math.max(1, opts.limit ?? PART_PAGE), 100);
  const log = f.publicly ? (await logOf(ctx, f)).events : undefined;
  const all = inOrder(threadsOf(log ? publicTalk(log) : await talkOf(ctx.db, f.item.id), { ended: isEnded(f), whole: true }));
  // The page before ended at a thread, which may have moved since: the read goes on after where it stands now.
  const from = opts.before ? all.findIndex((t) => t.root === opts.before) + 1 : 0;
  const page = all.slice(from, from + limit);
  const names = log ? await publicNames(ctx, f, log) : await teamNames(ctx, page);
  const request = isRequest(f.kind.definition);
  return { lines: page.map((t) => threadText(t, names, request, log !== undefined)), total: all.length, ...(from + page.length < all.length ? { next: page[page.length - 1]!.root } : {}) };
}
