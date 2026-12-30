/**
 * A person's day as text an agent reads (VAN-3157 point 10): `day` is
 * today and `day/<YYYY-MM-DD>` another day, read as the person who asks.
 * The read tells the folded day, chapter by chapter, with a link on every
 * row; a folded group names the part that reads every item in it
 * (`day#08:00`), and a ready transcript the part that reads it
 * (`day#transcript:<ref>`). The outline counts each kind and lists the
 * chapters. Read only: nothing here is the hub's to change.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { clockIn, dayOf, timeZone } from '../day.ts';
import type { Activity, SourceGap } from './activity.ts';
import { foldDay, saidRuns, topSenders, type Chapter, type DayFold, type Group } from './fold.ts';
import { readDay, toldGaps, type DayGap } from './read.ts';
import { reachedText } from './phone.ts';
import { laneFilter } from './lanes.ts';
import { lanesOf } from './model.ts';
import { readTranscript, transcriptText } from './transcript.ts';

export const DAY = 'day';
export const dayAddress = (day: string | undefined): string => (day ? `${DAY}/${day}` : DAY);

const hm = (at: string): string => clockIn(timeZone(), Date.parse(at)).clock;
/** A length in minutes as a person reads it: 45 m, 1 h, 2 h 5 m. */
export const lengthText = (m: number): string => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ''}` : `${m} m`);
const span = (from: string, to: string): string => lengthText(Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60_000)));
const link = (a: Activity, base: string): string => (a.href ? `  ${a.href.startsWith('/') ? base + a.href : a.href}` : '');
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const GAP_WORDS: Readonly<Record<SourceGap, string>> = {
  'sign-in': 'mail, meetings, and calls start once you visit a page of the hub and sign in for your tools',
  off: 'mail, meetings, and calls are off: an admin switches on a personal template with Microsoft 365 tools in Sprout\'s tools',
  unreached: 'mail, meetings, and calls are off: none of the tools switched on for you reads Microsoft 365',
  waiting: 'mail, meetings, and calls are paused: a new version of your tools waits for an admin to turn it on, and they come back once they do',
  failed: 'mail, meetings, and calls could not be read just now',
};

/** What a Teams source's gap means: Teams has a tool of its own, so its chats or channels can be missing while mail is there. */
const TEAMS_WORDS = (what: string): Readonly<Record<SourceGap, string>> => ({
  'sign-in': `${what} start once you sign in for your tools`,
  off: `${what} are off: an admin switches on a personal template with Microsoft 365 tools in Sprout's tools`,
  unreached: `${what} are off: none of the tools switched on for you reads them`,
  waiting: `${what} are paused: a new version of your tools waits for an admin to turn it on`,
  failed: `${what} could not be read just now`,
});
const SOURCE_WORDS: Readonly<Record<string, Readonly<Record<SourceGap, string>>>> = { teams: TEAMS_WORDS('Teams chats and calls'), channels: TEAMS_WORDS('Teams channels'), calls: { 'sign-in': '', off: '', unreached: '', waiting: '', failed: 'the calls to your queues could not be read just now' } };

/** A gap in the words a person reads; a Teams gap the whole of Microsoft 365 shares is told once, by mail's. */
const gapNotes = (all: readonly DayGap[]): string[] => {
  const gaps = toldGaps(all);
  return gaps.filter((g) => !SOURCE_WORDS[g.source] || !gaps.some((o) => o.source === 'microsoft' && o.gap === g.gap)).map((g) => (SOURCE_WORDS[g.source] ?? GAP_WORDS)[g.gap]);
};

const SHOW_WORDS: Readonly<Record<NonNullable<Activity['show']>, string>> = { free: 'free', tentative: 'tentative', busy: 'busy', oof: 'out of office', elsewhere: 'working elsewhere' };
const APP_WORDS: Readonly<Record<NonNullable<Activity['joins']>, string>> = { teams: 'Teams', zoom: 'Zoom', meet: 'Google Meet', webex: 'Webex', link: 'a meeting link' };
const MOVED_WORDS: Readonly<Record<NonNullable<Activity['moved']>, string>> = { deleted: 'deleted since', archived: 'archived since', filed: 'filed' };

/** A mail's marks, in the words a person reads: who sent it, how it was marked, and what became of it. */
export function mailMarks(a: Activity, subjects: ReadonlyMap<string, string>): string {
  const marks = [
    a.manager ? 'from your manager' : '',
    a.outside ? 'from outside' : '',
    a.alert ? 'an alert' : '',
    a.important ? 'marked important' : '',
    a.other ? 'in Other' : '',
    a.owed ? 'they still wait for your answer' : '',
    a.answer ? 'you replied today' : a.answered ? `you ${a.answered} to it` : '',
    a.moved ? `${MOVED_WORDS[a.moved]}${a.folder ? ` to ${a.folder}` : ''}` : '',
    a.replyTo && subjects.has(a.replyTo) ? `replying to "${subjects.get(a.replyTo)}"` : '',
  ].filter(Boolean);
  return marks.length ? ` (${marks.join(', ')})` : '';
}

function talkLine(a: Activity, ref: string, base: string, justEnded: string | undefined): string {
  const what = a.kind === 'call' ? `Call ${a.dir === 'out' ? 'to' : 'from'} ${a.title}` : `${a.title}${a.joins ? ` on ${APP_WORDS[a.joins]}` : ''}${a.show && a.show !== 'busy' ? `, ${SHOW_WORDS[a.show]}` : ''}`;
  const people = a.people && a.people > a.who.length ? `${a.who.join(', ')} and ${a.people - a.who.length} more` : a.who.join(', ');
  const t = a.transcript === 'ready' ? `transcript ready, read it at ${ref}#transcript:${encodeURIComponent(a.transcriptRef ?? '')}` : a.transcript === 'waiting' ? 'transcript not posted yet' : a.transcript === 'none' ? 'not recorded' : '';
  return `- ${hm(a.at)} to ${hm(a.end ?? a.at)} ${what}${a.id === justEnded ? ' (just ended)' : ''}${people ? `, with ${people}` : ''}${t ? `. ${t}` : ''}${a.join ? `  join: ${a.join}` : ''}${link(a, base)}`;
}

function groupLine(g: Group, ref: string, base: string, subjects: ReadonlyMap<string, string>): string {
  const a = g.items[0]!;
  if (!g.folded) {
    if (a.kind === 'mail-in') return `- ${hm(a.at)} mail from ${a.who[0] ?? 'someone'}: ${a.title}${mailMarks(a, subjects)}${link(a, base)}`;
    if (a.kind === 'mail-out') return `- ${hm(a.at)} sent to ${a.who.join(', ') || 'nobody named'}: ${a.title}${mailMarks(a, subjects)}${link(a, base)}`;
    return `- ${hm(a.at)} closed ${a.key} ${a.title}${a.byAgent ? ' (by your agent)' : ''}${link(a, base)}`;
  }
  const n = g.items.length;
  const read = `read them at ${ref}#${hm(g.at)}`;
  if (a.kind === 'mail-in') return `- ${hm(g.at)} to ${hm(g.end)} ${n} mails in, most from ${topSenders(g.items).map(([w, c]) => `${w} (${c})`).join(', ')}; ${read}`;
  if (a.kind === 'mail-out') return `- ${hm(g.at)} to ${hm(g.end)} ${n} sent; ${read}`;
  return `- ${hm(g.at)} to ${hm(g.end)} closed ${g.items.map((i) => i.key).join(', ')}; ${read}`;
}

function chapterText(c: Chapter, ref: string, base: string, justEnded: string | undefined, subjects: ReadonlyMap<string, string>): string[] {
  if (c.kind === 'talk') {
    const head = c.talks.length > 1 ? `${c.talks.length} back to back` : c.talks[0]!.kind === 'call' ? 'Call' : 'Meeting';
    const ins = c.during.filter((a) => a.kind === 'mail-in').length;
    const outs = c.during.filter((a) => a.kind === 'mail-out').length;
    const during = c.during.length ? [`- While you talked: ${[ins ? plural(ins, 'mail') + ' came in' : '', outs ? `you sent ${outs}` : '', c.during.length - ins - outs ? `you closed ${c.during.length - ins - outs}` : ''].filter(Boolean).join(', ')}; read them at ${ref}#${hm(c.at)}`] : [];
    return [`## ${hm(c.at)} to ${hm(c.end)}, ${head}, ${span(c.at, c.end)}`, '', ...c.talks.map((a) => talkLine(a, ref, base, justEnded)), ...during, ''];
  }
  return [`## ${hm(c.at)} to ${hm(c.end)}, mail and work`, '', ...[...c.in, ...c.out, ...c.closed].sort((x, y) => Date.parse(x.at) - Date.parse(y.at)).map((g) => groupLine(g, ref, base, subjects)), ''];
}

const countLine = (f: DayFold): string => `${plural(f.counts.in, 'mail')} in${f.counts.owed ? ` (${f.counts.owed} not answered)` : ''}, ${f.counts.out} sent, ${f.counts.saidIn || f.counts.saidOut ? `${plural(f.counts.saidIn, 'Teams chat')} came, ${f.counts.saidOut} written, ` : ''}${plural(f.counts.talks, 'conversation')} (${lengthText(f.counts.talkMinutes)}), ${plural(f.counts.closed, 'item')} closed, ${f.counts.asked === 1 ? '1 ask waits' : `${f.counts.asked} asks wait`} on you, ${f.counts.settled} settled, ${plural(f.counts.runs, 'piece')} of work by your agents, ${plural(f.counts.jobs, 'job run')}, ${f.counts.made} made for you${f.counts.missed ? `, ${f.counts.missed} that did not run` : ''}${f.counts.took || f.counts.callsOwed ? `, ${plural(f.counts.took, 'queue call')} taken, ${plural(f.counts.callsOwed, 'caller')} owed a call back` : ''}`;

/** The subject of each mail of the day, by id, so a reply names what it answers. */
const subjectsOf = (activity: readonly Activity[]): Map<string, string> => new Map(activity.filter((a) => a.kind === 'mail-in').map((a) => [a.id, a.title]));

/** One Teams chat: who wrote, where, how many messages, and where it opens; its words are read in Teams. */
function saidLine(g: Group, base: string): string {
  const a = g.items[0]!;
  const n = g.items.length;
  const where = a.channel ? `in ${a.channel}` : a.title;
  const marks = [a.mention ? 'names you' : '', a.joined ? 'in a thread you posted in' : '', a.outside ? 'from outside' : '', a.bot ? 'not a person' : ''].filter(Boolean);
  const who = a.kind === 'said-in' ? `${a.who[0] ?? 'someone'} wrote ${where}` : `you wrote ${a.channel ? where : `to ${a.who.join(', ') || where}`}`;
  return `- ${hm(g.at)}${n > 1 ? ` to ${hm(g.end)}` : ''} ${who}${n > 1 ? `, ${n} messages` : ''}${marks.length ? ` (${marks.join(', ')})` : ''}${link(a, base)}`;
}

/** A time as the day tells it: the clock alone for one of its own, with the date for one from before. */
const since = (at: string, day: string): string => {
  const c = clockIn(timeZone(), Date.parse(at));
  return c.day === day ? c.clock : `${c.day} ${c.clock}`;
};

const STAND: Readonly<Record<NonNullable<Activity['run']>, string>> = { waiting: 'waits on you', working: 'at work', stopped: 'stopped', finished: 'done' };

/** A call to a queue: who it was, who took it, or that they are still owed a call. */
function callLine(a: Activity, day: string, base: string): string {
  const c = a.phone!;
  const talk = c.minutes ? `, ${c.minutes} min` : '';
  const what = c.how === 'took' ? `you took it${talk}` : c.how === 'peer' ? `${c.by ?? 'a teammate'} took it${talk}` : `missed, ${c.rang ? 'rang someone' : 'rang no one'}${c.voicemail ? ', left a voicemail' : ''}; ${c.reached ? `${reachedText(c.reached)}${c.reached.at ? ` at ${since(c.reached.at, day)}` : ''}` : c.owed ? 'still owed a call back' : 'nobody reached them'}`;
  return `- ${since(a.at, day)} ${a.title} on ${c.lineName}: ${what}${c.again ? ` (call ${c.again} in two days)` : ''}${link(a, base)}`;
}

/** The lanes beside the chapters: Teams, the calendar's entries, the asks that wait and those settled, the agents' work, the calls to queues, and what was made, each a short list. */
function besideText(f: DayFold, day: string, base: string): string[] {
  const said = saidRuns(f.beside.filter((a) => a.kind === 'said-in' || a.kind === 'said-out'));
  const entries = f.beside.filter((a) => a.kind === 'entry');
  const settled = f.beside.filter((a) => a.kind === 'asked' && a.settled);
  const waits = f.beside.filter((a) => a.kind === 'asked' && !a.settled);
  const work = f.beside.filter((a) => a.kind === 'run' && !a.job);
  const calls = f.beside.filter((a) => a.kind === 'phone');
  const made = f.beside.filter((a) => a.kind === 'made');
  const when = (a: Activity): string => (a.allDay ? 'all day' : `${hm(a.at)} to ${hm(a.end ?? a.at)}`);
  return [
    ...(said.length ? ['## Teams', '', ...said.map((g) => saidLine(g, base)), ''] : []),
    ...(entries.length ? ['## On your calendar, not meetings', '', ...entries.map((a) => `- ${when(a)} ${a.title}${a.show ? `, ${SHOW_WORDS[a.show]}` : ''}${link(a, base)}`), ''] : []),
    ...(waits.length ? ['## Asks that wait on you', '', ...waits.map((a) => `- ${a.key ? `${a.key} ` : ''}${a.title}: came ${since(a.at, day)}${a.behind?.agents ? ', and an agent waits' : ''}${a.behind?.items ? `, and holds up ${plural(a.behind.items, 'item')}` : ''}${link(a, base)}`), ''] : []),
    ...(settled.length ? ['## Asks you settled', '', ...settled.map((a) => `- ${a.key} ${a.title}: came ${since(a.at, day)}, ${a.settled} ${hm(a.end ?? a.at)} after ${span(a.at, a.end ?? a.at)}${a.started ? `, and it started ${a.started.key}` : ''}${link(a, base)}`), ''] : []),
    ...(calls.length ? ['## Calls to your queues', '', ...calls.map((a) => callLine(a, day, base)), ''] : []),
    ...(work.length ? ["## Your agents' work", '', ...work.map((a) => `- ${hm(a.at)} to ${hm(a.end ?? a.at)} ${a.key ? `${a.key} ` : ''}${a.title}: ${STAND[a.run ?? 'finished']}${link(a, base)}`), ''] : []),
    ...(made.length ? ['## Made for you', '', ...made.map((a) => (a.due ? `- ${hm(a.at)} ${a.title} is due` : `- ${hm(a.at)} ${a.made}: ${a.title}${a.missed ? ` did not run: ${a.missed}` : a.by ? `, by ${a.by}` : ''}${link(a, base)}`)), ''] : []),
  ];
}

/** The day as the person's lane picks show it, as Today does. */
async function folded(ctx: AppContext, p: Principal, day: string | undefined) {
  const [read, lanes] = await Promise.all([readDay(ctx, p, day ?? dayOf()), lanesOf(ctx, p)]);
  const shown = laneFilter(read.activity, lanes);
  return { read: { ...read, activity: shown.activity }, fold: foldDay(shown.activity, Date.now()), hidden: shown.hidden };
}

/** What the person's picks hid, as one line, or none. */
const hiddenLine = (h: { readonly bots: readonly { readonly n: number }[]; readonly alerts: number }): string[] => {
  const bots = h.bots.reduce((n, b) => n + b.n, 0);
  return bots || h.alerts ? [`Real people only hid ${[bots ? plural(bots, 'bot post') : '', h.alerts ? plural(h.alerts, 'alert mail') : ''].filter(Boolean).join(' and ')}.`] : [];
};

/** The day read whole, as Markdown. */
export async function yourDayThing(ctx: AppContext, p: Principal, day: string | undefined): Promise<{ address: string; version: string; text: string }> {
  const { read, fold, hidden } = await folded(ctx, p, day);
  const ref = dayAddress(day);
  const base = ctx.config.PUBLIC_URL;
  const gaps = [...gapNotes(read.gaps).map((g) => `Note: ${g}.`), ...hiddenLine(hidden)];
  const subjects = subjectsOf(read.activity);
  const body = fold.chapters.length ? fold.chapters.flatMap((c) => chapterText(c, ref, base, fold.justEnded, subjects)) : ['Nothing yet.'];
  const text = [`# Your day, ${read.day}`, '', `${countLine(fold)}. Read at ${hm(read.at)}; it reads again each time you ask.`, ...gaps, '', ...body, ...besideText(fold, read.day, base)].join('\n');
  return { address: ref, version: read.at, text };
}

/** The outline: the counts, then each chapter's head. */
export async function yourDayOutline(ctx: AppContext, p: Principal, day: string | undefined): Promise<string[]> {
  const { read, fold } = await folded(ctx, p, day);
  const ref = dayAddress(day);
  return [`${ref}: your day ${read.day}, ${countLine(fold)}; vantage_read ${ref} for every chapter, ${ref}#<HH:MM> for one in full`, ...gapNotes(read.gaps).map((g) => `  ${g}`), ...fold.chapters.map((c) => `  ${hm(c.at)} to ${hm(c.end)}  ${c.kind === 'talk' ? `${plural(c.talks.length, 'conversation')}${c.during.length ? `, ${c.during.length} while you talked` : ''}` : `${[...c.in, ...c.out, ...c.closed].reduce((n, g) => n + g.items.length, 0)} mails and closes`}`)];
}

/** One part: a chapter in full by its first time (`08:00`), or a ready transcript (`transcript:<ref>`). */
export async function yourDayPart(ctx: AppContext, p: Principal, day: string | undefined, part: string): Promise<string> {
  if (part.startsWith('transcript:')) return transcriptText(await readTranscript(ctx, p, decodeURIComponent(part.slice('transcript:'.length))));
  if (!/^\d{2}:\d{2}$/.test(part)) throw badRequest(`${dayAddress(day)}#${part} is no part of a day; a part is a chapter's first time (#08:00) or a transcript (#transcript:<ref>)`);
  const { read, fold } = await folded(ctx, p, day);
  const base = ctx.config.PUBLIC_URL;
  const subjects = subjectsOf(read.activity);
  const c = fold.chapters.find((x) => hm(x.at) === part || (x.kind === 'gap' && [...x.in, ...x.out, ...x.closed].some((g) => hm(g.at) === part)));
  if (!c) return `No chapter of ${dayAddress(day)} starts at ${part}; vantage_outline ${dayAddress(day)} lists them.`;
  const all = c.kind === 'talk' ? [...c.talks, ...c.during] : [...c.in, ...c.out, ...c.closed].flatMap((g) => g.items);
  return all
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((a) => (a.kind === 'meeting' || a.kind === 'call' ? talkLine(a, dayAddress(day), base, fold.justEnded) : groupLine({ at: a.at, end: a.at, items: [a], folded: false }, dayAddress(day), base, subjects)))
    .join('\n');
}
