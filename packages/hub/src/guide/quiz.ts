/**
 * What a reader knows of a guide (VAN-5102): the questions on each page,
 * and the quiz that ends each part. The hub draws the questions and checks
 * the answers; which one is right goes to a page only after the reader
 * picked. A wrong answer costs nothing, and every try draws anew. What was
 * learned is noted as deeds, which the badges read.
 */
import { createHash } from 'node:crypto';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { clockIn } from '../day.ts';
import { guideRoutes, headingSlug, pagesOf } from '@vantage/model';
import { ulid } from '../decisions/ulid.ts';
import { someones } from '../badges/keep.ts';
import { noteDeeds, ownHand } from '../badges/did.ts';
import type { ToldBadge } from '../badges/shown.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { guideHref, type GuideBook, type GuidePage } from './book.ts';
import { awayPages, hashOf, readerPlace } from './seen.ts';
import { SHIPPED_KEY } from './shipped.ts';

/** How many questions a quiz draws, when its pages have that many. */
export const DRAWN = 10;
/** The quiz of the words a guide teaches, and the one quiz of a guide whose parts have none of their own. */
export const WORDS = 'words';
export const WHOLE = 'all';

export interface Asked {
  readonly id: string;
  readonly ask: string;
  readonly choices: readonly string[];
}
interface Known {
  readonly id: string;
  readonly page: GuidePage;
  readonly ask: string;
  readonly right: string;
  readonly wrong: readonly string[];
  readonly why: string;
  readonly part?: string | undefined;
  readonly word?: string;
}

const hash = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 12);
/** An order that says nothing of which is right, and stays the same for the same salt. */
const shuffled = (of: readonly string[], salt: string): string[] => [...of].sort((a, b) => (hash(`${salt}\n${a}`) < hash(`${salt}\n${b}`) ? -1 : 1));
const mixed = <T>(of: readonly T[]): T[] => {
  const out = [...of];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
};

/** A page's own questions. */
const knownOn = (page: GuidePage): Known[] => page.questions.map((q) => ({ id: hash(`${page.id}\n${q.ask}`), page, ask: q.ask, right: q.right, wrong: q.wrong, why: q.why, part: q.part }));

/** Every word a guide teaches as a question, its wrong answers the meanings of other words. */
function wordsOf(b: GuideBook): Known[] {
  const once = new Map([...b.pages.values()].flatMap((page) => page.words.map((w) => [w.word, { ...w, page }] as const)));
  const all = [...once.values()];
  return all.map((w) => ({ id: hash(`word\n${w.word}`), page: w.page, ask: `What does "${w.word}" mean?`, right: w.means, wrong: shuffled(all.filter((x) => x.word !== w.word).map((x) => x.means), w.word).slice(0, 3), why: `${w.word[0]!.toUpperCase()}${w.word.slice(1)}: ${w.means}`, word: w.word }));
}

const asked = (q: Known, salt = ''): Asked => ({ id: q.id, ask: q.ask, choices: shuffled([q.right, ...q.wrong], `${salt}${q.id}`) });

export interface QuizName {
  /** What the address and the hub know it by. */
  readonly id: string;
  readonly title: string;
  /** The pages it draws from; none for the words, which are drawn from every page. */
  readonly pages: readonly string[];
}

/** The quizzes of a guide: one at the end of each part and one of its words for Vantage's own, one of the whole for a program's. */
export function quizzesOf(b: GuideBook): QuizName[] {
  const has = (pages: readonly string[]): boolean => pages.some((p) => b.pages.get(p)?.questions.length);
  const words = [...b.pages.values()].some((p) => p.words.length) ? [{ id: WORDS, title: 'The words', pages: [] }] : [];
  if (b.key !== SHIPPED_KEY) return [...(has(pagesOf(b.guide)) ? [{ id: WHOLE, title: b.name, pages: pagesOf(b.guide) }] : []), ...words];
  return [...b.guide.parts.filter((p) => has(p.pages)).map((p) => ({ id: headingSlug(p.name), title: p.name, pages: p.pages })), ...words];
}

/** One question of a quiz as the hub keeps it. */
interface Drawn {
  readonly page: string;
  readonly question: string;
  readonly right?: boolean;
  /** It came back after a wrong answer. */
  readonly again?: true;
}

export interface QuizView {
  readonly id: string;
  readonly quiz: string;
  readonly title: string;
  /** The questions that wait, in order. */
  readonly questions: readonly Asked[];
  readonly right: number;
  readonly of: number;
}
export interface QuizEnd {
  readonly right: number;
  readonly of: number;
  readonly passed: boolean;
  /** The pages behind what was wrong, to read again. */
  readonly look: readonly { readonly ask: string; readonly page: string; readonly title: string; readonly href: string }[];
  /** The pages it is on, and how many of them they read. */
  readonly pages: { readonly read: number; readonly of: number };
  /** The badge its part gives, drawn as earned once every page is read and the quiz passed (VAN-5102). */
  readonly badge?: ToldBadge;
}
export interface Answered {
  readonly right: boolean;
  readonly why: string;
  /** Where the page explains it. */
  readonly href: string;
  readonly end?: QuizEnd;
}

/** The quizzes of a guide this reader passed. */
export const passedQuizzes = async (db: Db, p: Principal, b: GuideBook): Promise<Set<string>> => new Set((await db.query<{ quiz: string }>('select distinct quiz from guide_quizzes where user_id = $1 and guide = $2 and passed', [p.userId, b.key])).map((r) => r.quiz));

/** Only a person learns: an agent that answers would learn for no one. */
function needPerson(p: Principal): void {
  if (!ownHand(p)) throw forbidden('only a person answers the guide\'s questions, signed in as themselves');
}

/** The questions on one page, and which of them this reader has right as the page reads now. */
export async function pageQuestions(db: Db, p: Principal, b: GuideBook, page: string): Promise<{ readonly questions: readonly Asked[]; readonly right: readonly string[] } | undefined> {
  const at = b.pages.get(page);
  if (!at?.questions.length) return undefined;
  const right = await db.query<{ question: string }>('select distinct question from guide_answers where user_id = $1 and guide = $2 and page = $3 and is_right and page_hash = $4', [p.userId, b.key, page, await hashOf(at)]);
  const own = knownOn(at);
  return { questions: own.map((q) => asked(q)), right: right.map((r) => r.question).filter((id) => own.some((q) => q.id === id)) };
}

/** Checks one answer, keeps it, and notes what it shows they know. */
async function answer(db: Db, p: Principal, b: GuideBook, q: Known, choice: string): Promise<boolean> {
  if (choice !== q.right && !q.wrong.includes(choice)) throw badRequest('that is not one of its answers: read the question again');
  const right = choice === q.right;
  const now = await hashOf(q.page);
  // The question's page as it read when they last had one of its questions right.
  const before = right && !q.word ? await maybe<{ page_hash: string }>(db, 'select page_hash from guide_answers where user_id = $1 and guide = $2 and page = $3 and is_right order by id desc limit 1', [p.userId, b.key, q.page.id]) : undefined;
  await db.query('insert into guide_answers (org_id, user_id, guide, page, question, page_hash, is_right) values ($1, $2, $3, $4, $5, $6, $7)', [p.orgId, p.userId, b.key, q.page.id, q.word ? `word:${q.word}` : q.id, now, right]);
  if (right) {
    const who = (await someones(db, [p.userId])).get(p.userId);
    const day = who ? clockIn(who.zone, new Date()).day : '';
    await noteDeeds(db, p.userId, q.word ? (b.key === SHIPPED_KEY ? [{ deed: 'word', thing: q.word }] : []) : [
      { deed: 'quiz-right', thing: `${b.key}/${q.page.id}#${q.id}` },
      { deed: 'question-day', thing: day },
      ...(before && before.page_hash !== now ? [{ deed: 'quiz-again', thing: `${b.key}/${q.page.id}@${now.slice(0, 12)}` }] : []),
    ]);
    if (!q.word) await noteLearned(db, p, b);
  }
  return right;
}

const hrefOf = (b: GuideBook, q: Known): string => guideHref(b, q.page.id, q.part ? headingSlug(q.part) : undefined);

/** An answer to a question on its page. */
export async function answerOnPage(db: Db, p: Principal, b: GuideBook, page: string, question: string, choice: string): Promise<Answered> {
  needPerson(p);
  const at = b.pages.get(page);
  const q = at && knownOn(at).find((x) => x.id === question);
  if (!q) throw notFound('that question: the page changed since you opened it. Open it again');
  return { right: await answer(db, p, b, q, choice), why: q.why, href: hrefOf(b, q) };
}

/** Draws from the pages in turn, so no page is left out while another is asked twice, and what they have not had right comes first. */
function draw(known: readonly Known[], had: ReadonlySet<string>): Known[] {
  const byPage = new Map<string, Known[]>();
  for (const q of mixed(known).sort((a, b) => Number(had.has(a.id)) - Number(had.has(b.id)))) byPage.set(q.page.id, [...(byPage.get(q.page.id) ?? []), q]);
  const piles = mixed([...byPage.values()]);
  const out: Known[] = [];
  for (let i = 0; out.length < DRAWN && piles.some((x) => x[i]); i++) for (const pile of piles) if (pile[i] && out.length < DRAWN) out.push(pile[i]!);
  return out;
}

interface QuizRow {
  readonly id: string;
  readonly quiz: string;
  readonly questions: readonly Drawn[];
}

const pool = (b: GuideBook, quiz: QuizName, away: ReadonlySet<string>): Known[] => (quiz.id === WORDS ? wordsOf(b) : quiz.pages.flatMap((id) => (b.pages.has(id) && !away.has(id) ? knownOn(b.pages.get(id)!) : [])));

function named(b: GuideBook, id: string): QuizName {
  const quiz = quizzesOf(b).find((q) => q.id === id);
  if (!quiz) throw notFound(`quiz ${id} of ${b.name}`);
  return quiz;
}

function viewOf(b: GuideBook, quiz: QuizName, row: QuizRow, known: readonly Known[]): QuizView {
  const waits = row.questions.filter((d) => d.right === undefined).flatMap((d) => known.find((q) => q.id === d.question) ?? []);
  return { id: row.id, quiz: quiz.id, title: quiz.title, questions: waits.map((q) => asked(q, row.id)), right: row.questions.filter((d) => d.right).length, of: row.questions.length };
}

/** Starts a quiz with a new draw. */
export async function startQuiz(db: Db, p: Principal, b: GuideBook, id: string): Promise<QuizView> {
  needPerson(p);
  const quiz = named(b, id);
  const known = pool(b, quiz, await awayPages(db, p.orgId, b.key));
  const had = new Set((await db.query<{ question: string }>('select distinct question from guide_answers where user_id = $1 and guide = $2 and is_right', [p.userId, b.key])).map((r) => r.question.replace(/^word:(.*)$/, (_, w: string) => hash(`word\n${w}`))));
  const row: QuizRow = { id: ulid(), quiz: id, questions: draw(id === WORDS ? known.map((q) => ({ ...q, page: { ...q.page, id: q.id } })) : known, had).map((q) => ({ page: q.page.id, question: q.id })) };
  await db.query('insert into guide_quizzes (id, org_id, user_id, guide, quiz, questions) values ($1, $2, $3, $4, $5, $6)', [row.id, p.orgId, p.userId, b.key, id, JSON.stringify(row.questions)]);
  return viewOf(b, quiz, row, known);
}

const quizRow = (db: Db, p: Principal, b: GuideBook, id: string): Promise<QuizRow | undefined> => maybe<QuizRow>(db, 'select id, quiz, questions from guide_quizzes where id = $1 and user_id = $2 and guide = $3 for update', [id, p.userId, b.key]);

/** An answer in a quiz; the last one ends it, and says how it went. */
export async function answerInQuiz(db: Db, p: Principal, b: GuideBook, id: string, question: string, choice: string): Promise<Answered> {
  needPerson(p);
  return db.transaction(async (tx) => {
    const row = await quizRow(tx, p, b, id);
    if (!row) throw notFound('that quiz');
    const quiz = named(b, row.quiz);
    const known = pool(b, quiz, new Set());
    const q = known.find((x) => x.id === question);
    if (!q || !row.questions.some((d) => d.question === question && d.right === undefined)) throw badRequest('that question does not wait in this quiz: start it again');
    const right = await answer(tx, p, b, q, choice);
    const questions = row.questions.map((d) => (d.question === question ? { ...d, right } : d));
    const left = questions.some((d) => d.right === undefined);
    const good = questions.filter((d) => d.right).length;
    const passed = good === questions.length;
    await tx.query('update guide_quizzes set questions = $2, right_n = $3, passed = $4, ended_at = $5 where id = $1', [id, JSON.stringify(questions), good, left ? null : passed, left ? null : new Date()]);
    const told: Answered = { right, why: q.why, href: hrefOf(b, q) };
    if (left) return told;
    if (passed) {
      if (b.key === SHIPPED_KEY && quiz.id !== WORDS && !questions.some((d) => d.again)) await noteDeeds(tx, p.userId, [{ deed: 'full-marks', thing: quiz.id }]);
      await noteLearned(tx, p, b);
    }
    const read = new Set((await readerPlace(tx, p, b.key)).read);
    const look = questions.filter((d) => !d.right).flatMap((d) => known.find((x) => x.id === d.question) ?? []);
    return { ...told, end: { right: good, of: questions.length, passed, look: look.map((x) => ({ ask: x.ask, page: x.page.id, title: x.page.title, href: hrefOf(b, x) })), pages: { read: quiz.pages.filter((x) => read.has(x)).length, of: quiz.pages.length } } };
  });
}

/** Brings back what was wrong, each with another question of its page where it has one. What was right is kept. */
export async function againQuiz(db: Db, p: Principal, b: GuideBook, id: string): Promise<QuizView> {
  needPerson(p);
  return db.transaction(async (tx) => {
    const row = await quizRow(tx, p, b, id);
    if (!row) throw notFound('that quiz');
    const quiz = named(b, row.quiz);
    const known = pool(b, quiz, new Set());
    const used = new Set(row.questions.map((d) => d.question));
    const questions = row.questions.map((d): Drawn => {
      if (d.right !== false) return d;
      const other = row.quiz === WORDS ? undefined : mixed(known.filter((q) => q.page.id === d.page && !used.has(q.id)))[0];
      if (other) used.add(other.id);
      return { page: d.page, question: other?.id ?? d.question, again: true };
    });
    await tx.query('update guide_quizzes set questions = $2, ended_at = null, passed = null where id = $1', [id, JSON.stringify(questions)]);
    return viewOf(b, quiz, { ...row, questions }, known);
  });
}

/** Notes each part, path, and guide this reader has now finished: called when they read a page or pass a quiz. */
export async function noteLearned(db: Db, p: Principal, b: GuideBook): Promise<void> {
  if (!ownHand(p) || !quizzesOf(b).length) return;
  const [place, away, done, right] = await Promise.all([
    readerPlace(db, p, b.key),
    awayPages(db, p.orgId, b.key),
    passedQuizzes(db, p, b),
    db.query<{ page: string }>("select distinct page from guide_answers where user_id = $1 and guide = $2 and is_right and question not like 'word:%'", [p.userId, b.key]),
  ]);
  const read = new Set(place.read);
  const known = new Set(right.map((x) => x.page));
  const there = (pages: readonly string[]): string[] => pages.filter((x) => b.pages.has(x) && !away.has(x));
  const finished = quizzesOf(b).filter((q) => q.id !== WORDS && done.has(q.id) && there(q.pages).every((x) => read.has(x)));
  if (b.key !== SHIPPED_KEY) {
    if (!finished.length) return;
    await noteDeeds(db, p.userId, [{ deed: 'program-guide', thing: b.key }]);
    await creditAuthors(db, p, b);
    return;
  }
  const paths = guideRoutes(b.guide).filter((r) => there(pagesOf(r)).every((x) => read.has(x) && (known.has(x) || !b.pages.get(x)!.questions.length)));
  await noteDeeds(db, p.userId, [...finished.map((q) => ({ deed: 'part-done', thing: q.title })), ...paths.map((r) => ({ deed: 'path-done', thing: r.id }))]);
}

/** Everyone who wrote a program's guide taught whoever finishes it. */
async function creditAuthors(db: Db, p: Principal, b: GuideBook): Promise<void> {
  const authors = await db.query<{ id: string }>("select distinct author_user_id as id from versions where document_id = $1 and author_user_id is not null and author_user_id <> $2 and surface in ('api', 'mcp', 'browser')", [b.key, p.userId]);
  for (const a of authors) await noteDeeds(db, a.id, [{ deed: 'taught', thing: `${b.key}:${p.userId}` }]);
}
