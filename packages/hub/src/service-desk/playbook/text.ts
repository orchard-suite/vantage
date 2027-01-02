/**
 * A space's Playbook as text at `playbook/<space>` (VAN-3223): every answer
 * its desk works by, in the words the team reads, and its lists of steps.
 * Read and changed with the five verbs like every other thing (VAN-5002);
 * a write decides what it changed, through the same door a manager's press
 * goes through, and the rest stays as it stood.
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { Principal } from '../../auth/principal.ts';
import type { AppContext } from '../../context.ts';
import { sha256 } from '../../crypto.ts';
import { whoOf } from '../../decisions/write.ts';
import { badRequest } from '../../http.ts';
import { bookOf, saysOf, standsOf, type Book } from './book.ts';
import { checkedAnswer, decide, mayDecide, placeOf, requireDecides, type Place } from './decide.ts';
import { toTell } from './news.ts';
import { filledFor } from './phone-hours.ts';
import { whenWords, type PlayBody, type SentStep } from './plays.ts';
import { dropPlay, playsIn, requireWrites, savePlay } from './plays-store.ts';
import { daysOf, questionOf, sameAnswer, wholeAnswer, type Answer } from './questions.ts';
import { AnswerBody, PlayWords, TELL, toldBy } from './sent.ts';
import { NEWS_MAX } from './words.ts';

export const PLAYBOOK = 'playbook';
export const playbookAddress = (space: string | undefined): string => (space ? `${PLAYBOOK}/${space}` : PLAYBOOK);

const DocSchema = z
  .object({
    answers: z.record(z.string(), AnswerBody.extend({ says: z.string().optional(), decided: z.boolean().optional() }).strict()).default({}),
    plays: z.array(PlayWords.extend({ id: z.string().min(1).max(64).optional() }).strict()).optional(),
    ...TELL,
  })
  .strict();

/** An answer that names people, by their addresses as text and by their ids as it is kept. */
function peopleIn(a: Answer, id: string, turn: (who: string) => string): Answer {
  const people = new Set(questionOf(id)?.details.filter((d) => d.kind === 'people').map((d) => d.id));
  return { ...a, with: Object.fromEntries(Object.entries(a.with).map(([k, v]) => [k, people.has(k) ? daysOf(v).map(turn).join(',') : v])) };
}

const emailOf = (book: Book) => (id: string): string => book.people.find((h) => h.id === id)?.email ?? id;
const idOf = (book: Book) => (who: string): string => book.people.find((h) => h.email.toLowerCase() === who.toLowerCase())?.id ?? who;

/** One Playbook and its lists, as its reader stands to it. */
async function held(ctx: AppContext, p: Principal, space: string | undefined) {
  const place = await placeOf(ctx, p, space);
  const [book, plays] = await Promise.all([bookOf(ctx.db, p.orgId, place), playsIn(ctx.db, p.orgId, place.id)]);
  return { place, book, plays };
}

export async function playbookThing(ctx: AppContext, p: Principal, space: string | undefined): Promise<{ address: string; version: string; text: string }> {
  const { place, book, plays } = await held(ctx, p, space);
  const answers = Object.fromEntries(
    standsOf(book).map((s) => {
      const a = peopleIn(s.answer, s.q.id, emailOf(book));
      return [s.q.id, { says: saysOf(s, book), pick: a.pick, ...(Object.keys(a.with).length ? { with: a.with } : {}), ...(s.decided ? {} : { decided: false }) }];
    }),
  );
  const text = stringify({ answers, plays: plays.map(({ id, title, types, steps }) => ({ id, title, ...(types.length ? { types } : {}), steps })) }, { lineWidth: 0 });
  return { address: playbookAddress(place.slug), version: (await sha256(text)).slice(0, 16), text };
}

/** Each question with what may be picked, for whoever writes an answer. */
export async function playbookOutline(ctx: AppContext, p: Principal, space: string | undefined): Promise<string[]> {
  const { place, book, plays } = await held(ctx, p, space);
  const at = playbookAddress(place.slug);
  const open = standsOf(book).find((s) => s.q.id === 'hours');
  const filled = place.desk && open ? await filledFor(ctx, p, place.id, open) : undefined;
  const lines = [`${at}  how ${place.name} works, as YAML: answers by question, and plays, its lists of steps (${WRITE}). * marks what holds now`];
  for (const { part, stands } of book.parts) {
    lines.push('', `${part.n}. ${part.name}`);
    for (const s of stands) {
      const choices = s.q.choices.filter((c) => place.desk || !c.desk);
      lines.push(`  ${at}#answers.${s.q.id}  ${s.q.ask}${s.decided ? '' : ' (nobody decided; the usual answer holds)'}${mayDecide(place, s.q) ? '' : ' (you may read it, not decide it)'}`);
      lines.push(`    pick ${s.q.many ? 'any of' : 'one of'}: ${choices.map((c) => `${s.answer.pick.includes(c.id) ? '*' : ''}${c.id}`).join(', ')}`);
      for (const d of s.q.details) lines.push(`    with ${d.id}: ${d.label}; ${d.kind === 'switch' ? 'on or off' : d.kind === 'days' ? 'days as 2026-12-31, by comma' : d.kind === 'people' ? "people of the desk by email, by comma" : `one of ${d.options.map((o) => o.value).join(', ')}`}${d.when ? ` (goes with ${d.when.join(', ')})` : ''}`);
      if (s === open && filled) lines.push(`    the desk's phone system says: pick ${filled.answer.pick.join(', ')}, with ${Object.entries(filled.answer.with).map(([k, v]) => `${k}: ${v || 'none'}`).join('; ')}`);
    }
  }
  lines.push('', 'plays, the lists of steps for what comes back:', ...plays.map((x, i) => `  ${at}#plays[${i}]  When ${whenWords(x.title)}, ${x.steps.length} steps`), ...(plays.length ? [] : ['  none']));
  if (book.people.length) lines.push('', `people of the desk: ${book.people.map((h) => `${h.name} <${h.email}>`).join(', ')}`);
  return lines;
}

const WRITE = `a write decides what it changed and needs new: one line of what is new, at most ${NEWS_MAX.line} characters, when others work the desk`;

/** One list with the empty parts of its steps out, so two read alike when they say the same. */
const plain = (b: { readonly title: string; readonly types: readonly string[]; readonly steps: readonly SentStep[] }): string => JSON.stringify([b.title, b.types, b.steps.map((s) => Object.entries(s).filter(([, v]) => v).sort(([x], [y]) => x.localeCompare(y)))]);

export async function writePlaybook(ctx: AppContext, p: Principal, space: string | undefined, text: string): Promise<{ address: string; status: 'saved' | 'unchanged'; version: string; message: string }> {
  const { place, book, plays } = await held(ctx, p, space);
  const at = playbookAddress(place.slug);
  const doc = read(text, at);
  // Every part is held to the rules before any of it is kept.
  const answers = await changedAnswers(ctx, place, book, doc.answers);
  const sent = doc.plays?.map((x) => ({ ...x, steps: x.steps as readonly SentStep[] }));
  const stray = sent?.find((x) => x.id !== undefined && !plays.some((had) => had.id === x.id));
  if (stray) throw badRequest(`plays: ${at} has no list ${stray.id}; leave the id out of a new one`);
  const gone = sent ? plays.filter((had) => !sent.some((x) => x.id === had.id)) : [];
  const saves = (sent ?? []).filter((x) => x.id === undefined || plain(x) !== plain(plays.find((had) => had.id === x.id)!));
  if (gone.length || saves.length) requireWrites(place);
  const told = toldBy(doc);
  // A list that is only taken out writes its own line.
  if (answers.length || saves.length) await toTell(ctx, p, place, true, told);

  const by = whoOf(p);
  // The line goes out with the first change, and says all of them.
  let line: typeof told | 'said' = told;
  const said: string[] = [];
  for (const { id, answer } of answers) {
    await decide(ctx, p, by, place, id, answer, line);
    line = 'said';
    said.push(id);
  }
  // Out first, so a new list may take the name of one that leaves.
  for (const had of gone) {
    await dropPlay(ctx, p, by, place, had.id);
    said.push(`took out "${had.title}"`);
  }
  for (const { id, ...body } of saves) {
    await savePlay(ctx, p, by, place, id, body, line);
    line = 'said';
    said.push(`"${body.title}"`);
  }
  const { version } = await playbookThing(ctx, p, place.slug);
  return said.length ? { address: at, status: 'saved', version, message: `saved ${at}: ${said.join(', ')}` } : { address: at, status: 'unchanged', version, message: `${at} says this already` };
}

function read(text: string, at: string): z.infer<typeof DocSchema> {
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`${at} is not YAML: ${(err as Error).message}`);
  }
  const r = DocSchema.safeParse(raw);
  if (!r.success) throw badRequest(`${at} does not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'text'}: ${i.message}`).join('; ')}`);
  return r.data;
}

/** The answers that say something else than what stands, or that say `decided: true` to one nobody decided. */
async function changedAnswers(ctx: AppContext, place: Place, book: Book, sent: z.infer<typeof DocSchema>['answers']): Promise<{ readonly id: string; readonly answer: Answer }[]> {
  const out: { id: string; answer: Answer }[] = [];
  const stands = new Map(standsOf(book).map((s) => [s.q.id, s]));
  for (const [id, a] of Object.entries(sent)) {
    const { q, answer } = await checkedAnswer(ctx, place, id, peopleIn(a, id, idOf(book)));
    const stood = stands.get(id)!;
    if (sameAnswer(stood.answer, wholeAnswer(q, answer)) && (a.decided !== true || stood.decided)) continue;
    requireDecides(place, q);
    out.push({ id, answer });
  }
  return out;
}
