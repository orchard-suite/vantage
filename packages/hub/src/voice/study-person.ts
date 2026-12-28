/**
 * How a person writes, worked out from what they sent (VAN-5097). The hub
 * reads it as them, sorts it, and counts; the model reads a sample and says
 * what is theirs. What it finds waits for them as suggestions, and goes in
 * whole only while their voice says nothing yet. The words live here for
 * the length of one study: only counts, links, and what it suggests are
 * kept.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { ProductCall } from '../day/activity.ts';
import { withTools } from '../day/read.ts';
import { GRAPH } from '../day/sources/microsoft.ts';
import type { ReadAsk } from '../sprout/desk-read.ts';
import { askVoice, FIRST_DRAFT, learnedOf, PERSON_SYSTEM, type Learned } from './ask.ts';
import { chooseGroup, isBlankPerson, placeOf, placePerson, sampleOf as madeUp, sectionText, withSection, type Group, type PersonVoice, type Reader } from './model.ts';
import { peopleAt, type Person } from './readers.ts';
import { draftsOf, readChats, readMail, readMailSince } from './sent.ts';
import { inCommon, lately, madeOf, mostlyWritten, peersIn, sampleOf, shiftIn, sortSent, tellsIn, TELLS, withoutSignature, type Peer, type Sent, type Shift, type Sorted } from './sorting.ts';
import type { Found } from './study.ts';
import { addVersion, liveVoice, type Owner } from './store.ts';
import { refusedBefore, suggest, type Suggested } from './suggestions.ts';

/** The least messages to a group that say how it is written to. */
export const CLEAR = 60;
/** How many messages the model reads closely, and the longest one of them it sees. */
const CLOSE = 90;
const CLOSE_EDITS = 45;
const WORDS_SHOWN = 900;
/** The least messages one rule must be seen in. */
const SEEN_LEAST = 3;

type Graded = Sorted & { readonly group: string };
export type Told = (progress: string) => Promise<void>;

/** The people written to most, as the directory knows them. */
async function written(call: ProductCall, list: readonly Sorted[]): Promise<ReadonlyMap<string, Person> | undefined> {
  const n = new Map<string, number>();
  for (const m of list) for (const r of m.readers) if (/^[^\s@']+@[^\s@']+$/.test(r.address)) n.set(r.address, (n.get(r.address) ?? 0) + 1);
  return peopleAt(call, [...n].sort((a, b) => b[1] - a[1]).slice(0, 600).map(([a]) => a));
}
/** A reader under the one address the directory answers with, so mail to either of two counts as to one person. */
const known = (who: ReadonlyMap<string, Person> | undefined) => (r: Reader): Reader => { const k = who?.get(r.address); return k ? { ...r, address: k.mail ?? r.address, title: k.title, also: k.also } : r; };

/** One message as the model sees it. */
const shown = (m: Graded, id: string): string => `<message id="${id}" group="${m.group}" sent="${m.at.slice(0, 7)}" by="${m.channel}" made="${m.how === 'asis' ? 'as-is' : m.how === 'ai' ? 'assistant' : m.how}">\n${m.draft && m.how === 'edited' ? `<draft>\n${m.draft.slice(0, WORDS_SHOWN)}\n</draft>\n<sent>\n${m.words.slice(0, WORDS_SHOWN)}\n</sent>` : m.words.slice(0, WORDS_SHOWN)}\n</message>`;

function prompt(v: PersonVoice, sections: readonly string[], refused: readonly unknown[], close: ReadonlyMap<string, Graded>, tells: readonly string[], shift: Shift | undefined): string {
  return [
    ...sections.map((s) => `<section id="${s}"${s.startsWith('group:') ? ` name="${v.groups.find((g) => `group:${g.id}` === s)!.name}"` : ''}>\n${sectionText(v, s)}\n</section>`),
    v.rules.length ? `<said-already>\n${v.rules.join('\n')}\n</said-already>` : '',
    refused.length ? `<refused>\n${JSON.stringify(refused)}\n</refused>` : '',
    shift ? `<change-in-voice since="${shift.from}">${shift.line}</change-in-voice>` : '',
    tells.length ? `<assistant-lines>\n${tells.join('\n')}\n</assistant-lines>` : '',
    ...[...close].map(([id, m]) => shown(m, id)),
    isBlankPerson(v) ? FIRST_DRAFT : '',
  ].filter(Boolean).join('\n\n');
}

/** A sentence that reads like an assistant's, sent often enough to be a habit: at most three. */
function habits(list: readonly Sorted[]): { readonly line: string; readonly tell: string; readonly n: number; readonly seen: readonly Sorted[] }[] {
  return TELLS.filter((t) => t.id !== 'dash' && t.id !== 'headed-list')
    .flatMap((t) => {
      const has = list.filter((m) => t.find.test(m.words));
      const line = has.flatMap((m) => m.words.split(/(?<=[.!?])\s+|\n/)).filter((s) => t.find.test(s)).sort((a, b) => a.length - b.length)[0];
      return has.length >= 5 && line ? [{ line: line.trim().slice(0, 200), tell: t.id, n: has.length, seen: lately(has) }] : [];
    })
    .sort((a, b) => b.n - a.n)
    .slice(0, 3);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthOf = (at: string): string => MONTHS[Number(at.slice(5, 7)) - 1]!;
const linkTo = (m: Sent): { label: string; url: string }[] => (m.url ? [{ label: `${m.channel === 'email' ? 'Email' : 'Teams'}, ${monthOf(m.at)} ${Number(m.at.slice(8, 10))}`, url: m.url }] : []);
const personOf = (r: Reader) => ({ name: r.name ?? r.address, ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.address) ? { email: r.address } : {}) });

/** The message a thin group's owner picks from: careful, plain, and plain with a little warmth. */
const PICKS = [
  { formal: 75, guarded: 80, humor: 8 },
  { formal: 42, guarded: 40, humor: 32 },
  { formal: 35, guarded: 35, humor: 65 },
] as const;
const untuned = (g: Group): boolean => !g.text.trim() && !g.examples.length;

/** What the model said of a voice, put in as one first draft. */
function drafted(v: PersonVoice, l: Learned): PersonVoice {
  let out = v;
  for (const c of l.changes) if (!c.before) out = withSection(out, c.section, [sectionText(out, c.section), `- ${c.after.replace(/^- /, '')}`].filter(Boolean).join('\n')) as PersonVoice;
  return { ...out, groups: out.groups.map((g) => (l.dials[g.id] ? { ...g, dials: l.dials[g.id]! } : g)) };
}

const changesOf = (l: Learned, close: ReadonlyMap<string, Sorted>, said: (n: number) => string): Suggested[] =>
  l.changes.map((c) => ({ kind: 'change', section: c.section, body: { title: c.title, before: c.before, after: c.before ? c.after : `- ${c.after.replace(/^- /, '')}` }, evidence: { line: said(c.seen.length), seen: c.seen.slice(-3).flatMap((id) => linkTo(close.get(id)!)) } }));

/** The person has no tool of theirs that reads mail, or has not signed in for it. */
export class CannotRead extends Error {}

async function reading<T>(ctx: AppContext, p: Principal, use: (call: ProductCall, person: string | undefined) => Promise<T>): Promise<T> {
  return withTools(ctx, p, async (tools) => {
    const at = tools('voice');
    if (at.gap === 'sign-in') throw new CannotRead('Sprout may not read your mail yet. Sign in to Microsoft 365 on the Agents page, then study again.');
    if (at.gap === 'failed') throw new CannotRead('Microsoft 365 did not answer Sprout just now. Nothing changed. Try again in a while.');
    const call = at.gap ? undefined : at.reads(GRAPH);
    if (!call) throw new CannotRead('Sprout has no way to read your mail here. An admin turns Microsoft 365 on for everyone.');
    return use(call, at.person);
  });
}

/** Studies everything they sent, as far back as it goes, and leaves what it found with them. */
export async function studyPerson(ctx: AppContext, p: Principal, ask: ReadAsk, told: Told, now = new Date()): Promise<Found> {
  const o: Owner = { kind: 'person', userId: p.userId };
  const start = (await liveVoice(ctx.db, p.orgId, o)).voice as PersonVoice;
  const got = await reading(ctx, p, async (call, person) => {
    await told('Reading your sent mail');
    const mail = await readMail(call, now, (month) => told(`Reading your sent mail, back to ${monthOf(`${month}-01`)} ${month.slice(0, 4)}`));
    await told('Reading your Teams messages');
    // Chat is worth less than mail here, and a tenant may not let it be read.
    const chat = await readChats(call, person).catch((err: unknown) => (ctx.log.warn('voice.study.chats', { userId: p.userId, error: (err as Error).message }), []));
    await told('Sorting who each one went to');
    const list = sortSent(withoutSignature([...mail, ...chat]), await draftsOf(ctx.db, p.userId, new Date(now.getTime() - 400 * 86_400_000)));
    return { list, who: await written(call, list) };
  });
  if (got.list.length < SEEN_LEAST) throw new CannotRead('There is almost nothing in your sent mail or Teams to learn from yet.');

  const list = got.list.map((m) => ({ ...m, readers: m.readers.map(known(got.who)) }));
  const made = madeOf(list);
  const mostlyAi = mostlyWritten(made);
  const own = mostlyAi ? list : list.filter((m) => m.how !== 'ai');
  const peers = peersIn(list, (r) => placeOf(start, r).by !== 'rest');
  // The ones it will ask about are read as peers meanwhile, so their jokes do not set the tone for everyone else.
  const near = start.groups.reduce((a, b) => (b.dials.guarded + b.dials.formal < a.dials.guarded + a.dials.formal ? b : a));
  const v = peers.reduce((x, r) => placePerson(x, personOf(r.reader), near.id, r.reader.also), start);
  const graded: Graded[] = own.map((m) => ({ ...m, group: chooseGroup(v, m.readers).group.id }));
  const groups = start.groups.map((g) => { const n = graded.filter((m) => m.group === g.id).length; return { id: g.id, name: g.name, count: n, clear: n >= CLEAR }; });
  const shift = shiftIn(list);

  await told('Working out what is yours');
  const clear = groups.filter((g) => g.clear);
  const parts = clear.length ? clear.map((g) => g.id) : [groups.reduce((a, b) => (b.count > a.count ? b : a)).id];
  const close = new Map(parts.flatMap((g) => sampleOf(graded.filter((m) => m.group === g), Math.floor(CLOSE / parts.length))).map((m, i) => [`m${i + 1}`, m] as const));
  const sections = ['text', ...parts.map((g) => `group:${g}`)];
  const habit = habits(list);
  const refused = await refusedBefore(ctx.db, p.orgId, o);
  const learned = learnedOf(await askVoice(ctx, ask, p, PERSON_SYSTEM, prompt(start, sections, refused, close, habit.map((h) => h.line), shift)), start, sections, new Set(close.keys()), SEEN_LEAST);

  const list2: Suggested[] = [
    ...peers.map((r: Peer): Suggested => ({ kind: 'place', section: `group:${near.id}`, body: { person: personOf(r.reader), group: near.id, like: inCommon(r.traits) }, evidence: { line: `${r.traits.n} messages, just to them.`, seen: r.seen.flatMap(linkTo) } })),
    ...groups.filter((g) => !g.clear && untuned(start.groups.find((x) => x.id === g.id)!)).map((g): Suggested => ({ kind: 'pick', section: `group:${g.id}`, body: { group: g.id, ask: `Which sounds like you, writing to ${g.name.toLowerCase()}?`, options: PICKS.map((d) => ({ dials: d, text: madeUp('slip', d) })) }, evidence: { line: g.count ? `Only ${g.count} ${g.count === 1 ? 'message' : 'messages'} went to ${g.name}.` : `No message went to ${g.name}.` } })),
    ...(shift && learned.shift ? [{ kind: 'shift', section: 'text', body: { title: shift.line, when: monthOf(`${shift.from}-01`), ...learned.shift }, evidence: { line: `${shift.before.n} messages before, ${shift.after.n} since.` } } satisfies Suggested] : []),
    // One for each habit: two lines with the same tell are one thing to change.
    ...habit.flatMap((x): Suggested[] => { const h = learned.human.find((y) => tellsIn(y.before).includes(x.tell)); return h ? [{ kind: 'human', section: 'text', body: h, evidence: { line: `Words like these are in ${x.n} of your messages.`, seen: x.seen.flatMap(linkTo) } }] : []; }),
  ];
  const close_n = close.size;
  if (isBlankPerson(start) && !learned.changes.length && !Object.keys(learned.dials).length && !list2.length) throw new CannotRead('Your messages do not sound alike enough yet to draft a voice from. Write a line or two of your own, then try again.');
  let draft = false;
  if (isBlankPerson(start) && (learned.changes.length || Object.keys(learned.dials).length)) {
    draft = await ctx.db.transaction(async (tx) => {
      const live = await liveVoice(tx, p.orgId, o);
      if (!isBlankPerson(live.voice as PersonVoice)) return false;
      await addVersion(tx, p.orgId, o, drafted(start, learned), p.userId, 'draft', live.version);
      return true;
    });
  }
  if (!draft) list2.push(...changesOf(learned, close, (n) => `Seen in ${n} of the ${close_n} messages it read closely.`));
  const asks = await suggest(ctx.db, p.orgId, o, 'study', list2);
  return { since: list.reduce((a, m) => (m.at < a ? m.at : a), list[0]!.at), mail: list.filter((m) => m.channel === 'email').length, chat: list.filter((m) => m.channel === 'teams').length, made, ...(mostlyAi ? { mostlyAi } : {}), groups, ...(got.who ? {} : { noTitles: true }), pages: 0, edits: 0, asks, ...(draft ? { draft } : {}) };
}

/** The least drafts they changed that show a habit. */
const EDITS_LEAST = 3;

/** Learns from how they changed the drafts Sprout wrote them since an instant. Answers how many things it suggests, or nothing when there is too little to learn from. */
export async function learnFromEdits(ctx: AppContext, p: Principal, ask: ReadAsk, since: Date, now = new Date()): Promise<number | undefined> {
  const o: Owner = { kind: 'person', userId: p.userId };
  const drafts = await draftsOf(ctx.db, p.userId, new Date(since.getTime() - 14 * 86_400_000));
  if (drafts.length < EDITS_LEAST) return undefined;
  const v = (await liveVoice(ctx.db, p.orgId, o)).voice as PersonVoice;
  const { list, who } = await reading(ctx, p, async (call, person) => {
    const sent = [...(await readMailSince(call, since, now)), ...(await readChats(call, person, since).catch(() => []))];
    const edited = sortSent(withoutSignature(sent), drafts).filter((m) => m.how === 'edited');
    return { list: edited, who: edited.length >= EDITS_LEAST ? await written(call, edited) : undefined };
  });
  if (list.length < EDITS_LEAST) return undefined;
  const graded: Graded[] = list.map((m) => ({ ...m, group: chooseGroup(v, m.readers.map(known(who))).group.id }));
  const close = new Map(sampleOf(graded, CLOSE_EDITS).map((m, i) => [`m${i + 1}`, m] as const));
  const sections = ['text', ...[...new Set(graded.map((m) => m.group))].map((g) => `group:${g}`)];
  const learned = learnedOf(await askVoice(ctx, ask, p, PERSON_SYSTEM, prompt(v, sections, await refusedBefore(ctx.db, p.orgId, o), close, [], undefined)), v, sections, new Set(close.keys()), EDITS_LEAST);
  return suggest(ctx.db, p.orgId, o, 'edits', changesOf(learned, close, (n) => `You made this change in ${n} of the ${close.size} drafts you edited.`));
}
