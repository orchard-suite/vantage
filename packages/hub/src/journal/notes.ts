/**
 * The notes under a journal day (JNL-5005): one fact each, with the subject
 * it belongs to and who did it. The journal job keeps them as it reads each
 * turn, then writes the day's story from them, so the page is composed
 * whole each time and never patched. A turn sent again replaces the notes it
 * left before. The page never points at them: a person turns them on, and an
 * agent reads them at `~/journal/<date>#notes`.
 *
 * They hold what the day holds and no less private: the same person reads
 * them, the same writers write them, a strike reaches them, and a passage
 * that moves to a restricted area takes its subject's notes with it.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { badRequest } from '../http.ts';
import { STRUCK } from '../decisions/strike.ts';
import { fireOf } from '../jobs/fire.ts';
import { journalWriter, type JournalHome } from './writers.ts';
import { isDay } from './day.ts';
import { dayVersion, dayVersions } from './store.ts';

/** Who did what a note says: the journal's person, an agent, or anyone else. */
export const NOTE_WHO = ['me', 'agent', 'other'] as const;
export type NoteWho = (typeof NOTE_WHO)[number];

/** The most notes one call saves, and the most characters one note holds: a fact, never a transcript. */
export const NOTES_ONCE = 200;
export const NOTE_CHARS = 1_000;
/** The most notes a day keeps. */
export const NOTES_DAY = 2_000;

export const NotesSchema = z
  .object({
    journal: z.string().min(1).max(200).optional().describe('The space whose journal it is: your own when left out, or the restricted one a read named as writeTo'),
    day: z.string().refine(isDay, 'a day, YYYY-MM-DD'),
    notes: z
      .array(
        z
          .object({
            subject: z.string().trim().min(1).max(200).describe("The day's subject it belongs to, as its heading reads"),
            who: z.enum(NOTE_WHO).describe('Who did it: me (the person), agent, or other'),
            text: z.string().trim().min(1).max(NOTE_CHARS).describe('One fact'),
            turn: z.string().max(100).optional().describe('The id of the waiting turn it came from'),
            at: z.iso.datetime().optional().describe('When it happened'),
          })
          .strict(),
      )
      .max(NOTES_ONCE),
    rename: z.record(z.string(), z.string().trim().min(1).max(200)).optional().describe("Subjects whose heading changed on the page, old to new, so their notes stay under them"),
    turns: z.array(z.string().min(1).max(100)).max(NOTES_ONCE).optional().describe('Turns whose earlier notes on this day go, beside those a note names'),
  })
  .strict();
export type NotesIn = z.output<typeof NotesSchema>;

export interface JournalNote {
  readonly id: string;
  readonly subject: string;
  readonly who: NoteWho;
  readonly text: string;
  readonly turn: string | null;
  readonly at: Date | null;
}

/** A day's notes, in the order they were kept. */
export async function dayNotes(db: Db, workspaceId: string, day: string): Promise<JournalNote[]> {
  const rows = await db.query<{ id: string; subject: string; who: NoteWho; text: string; turn: string | null; at: Date | null }>('select id, subject, who, text, turn, at from journal_notes where workspace_id = $1 and day = $2 order by coalesce(at, created_at), seq', [workspaceId, day]);
  return rows.map((r) => ({ id: r.id, subject: r.subject, who: r.who, text: r.text, turn: r.turn, at: r.at ? new Date(r.at) : null }));
}

export const countNotes = async (db: Db, workspaceId: string, day: string): Promise<number> => Number((await maybe<{ n: number }>(db, 'select count(*)::int as n from journal_notes where workspace_id = $1 and day = $2', [workspaceId, day]))?.n ?? 0);

/** Keeps a day's notes, for whoever may write the day. Each turn named loses the notes it left on this day before. */
export async function keepNotes(ctx: AppContext, p: Principal, ws: JournalHome, n: NotesIn): Promise<{ kept: number; replaced: number; notes: number }> {
  journalWriter(p, ws, p.background?.kind === 'routine' ? (await fireOf(ctx.db, p))?.template : undefined);
  const turns = [...new Set([...(n.turns ?? []), ...n.notes.flatMap((x) => (x.turn ? [x.turn] : []))])];
  return ctx.db.transaction(async (tx) => {
    const gone = turns.length ? await tx.query('delete from journal_notes where workspace_id = $1 and day = $2 and turn = any($3::text[]) returning id', [ws.id, n.day, turns]) : [];
    const there = await countNotes(tx, ws.id, n.day);
    if (there + n.notes.length > NOTES_DAY) throw badRequest(`${n.day} holds ${there} notes, and a day keeps ${NOTES_DAY}; keep fewer, each one a fact the story rests on`);
    for (const x of n.notes) {
      await tx.query('insert into journal_notes (id, org_id, workspace_id, day, subject, who, text, turn, at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [ulid(), ws.org_id, ws.id, n.day, x.subject, x.who, x.text, x.turn ?? null, x.at ?? null]);
    }
    for (const [was, now] of Object.entries(n.rename ?? {})) await tx.query('update journal_notes set subject = $4 where workspace_id = $1 and day = $2 and lower(subject) = lower($3)', [ws.id, n.day, was.trim(), now]);
    return { kept: n.notes.length, replaced: gone.length, notes: there + n.notes.length };
  });
}

/** What a hand changed on the day since its notes began: the story keeps the lines added, and never writes a line taken out again. */
export interface HandChange {
  readonly at: string;
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

/** The versions a hand's change is looked for in, and the most lines one change answers. */
const HAND_VERSIONS = 200;
const HAND_LINES = 60;

const linesOf = (text: string): string[] => text.split('\n').map((l) => l.trim()).filter(Boolean);

/** The day's changes that were not the job's own: its person's by hand, and, once the day has notes, one they asked an agent for. */
export async function handChanges(ctx: AppContext, ws: { readonly id: string; readonly org_id: string }, day: string): Promise<HandChange[]> {
  const versions = (await dayVersions(ctx, ws.id, day, HAND_VERSIONS)).reverse();
  const first = await maybe<{ at: Date | null }>(ctx.db, 'select min(created_at) as at from journal_notes where workspace_id = $1 and day = $2', [ws.id, day]);
  const began = first?.at ? new Date(first.at).getTime() : Infinity;
  const byJob = (agent: string | null): boolean => agent !== null && /^the .+ job$/.test(agent);
  const out: HandChange[] = [];
  for (const [i, v] of versions.entries()) {
    if (v.agent !== null && (byJob(v.agent) || v.createdAt.getTime() < began)) continue;
    const now = linesOf((await dayVersion(ctx, ws, day, v.id)).text);
    const was = i ? linesOf((await dayVersion(ctx, ws, day, versions[i - 1]!.id)).text) : [];
    const [had, has] = [new Set(was), new Set(now)];
    const added = now.filter((l) => !had.has(l)).slice(0, HAND_LINES);
    const removed = was.filter((l) => !has.has(l)).slice(0, HAND_LINES);
    if (added.length || removed.length) out.push({ at: v.createdAt.toISOString(), added, removed });
  }
  return out;
}

const WHO: Record<NoteWho, string> = { me: 'I', agent: 'agent', other: 'other' };

/** A day's notes as text: each subject, then its facts with who did each. */
export function notesText(address: string, notes: readonly JournalNote[]): string {
  if (!notes.length) return `${address}#notes: no notes on this day; the page is all there is`;
  const bySubject = new Map<string, JournalNote[]>();
  for (const x of notes) bySubject.set(x.subject, [...(bySubject.get(x.subject) ?? []), x]);
  return [`${address}#notes: ${notes.length} note${notes.length === 1 ? '' : 's'} under the day, each with who did it`, ...[...bySubject].flatMap(([s, xs]) => ['', `## ${s}`, ...xs.map((x) => `- ${WHO[x.who]}: ${x.text}`)])].join('\n');
}

/** Marks each passage struck in a day's notes. Answers how many notes held one. */
export async function strikeNotes(db: Db, workspaceId: string, day: string, passages: readonly string[]): Promise<number> {
  let n = 0;
  for (const x of await dayNotes(db, workspaceId, day)) {
    const change = (t: string): string => passages.reduce((s, was) => s.split(was).join(STRUCK), t);
    const [text, subject] = [change(x.text), change(x.subject)];
    if (text === x.text && subject === x.subject) continue;
    await db.query('update journal_notes set text = $2, subject = $3 where id = $1', [x.id, text, subject]);
    n++;
  }
  return n;
}

/** The subject a passage sits under on a day: its own first heading, or the last one before it. */
export function subjectAt(text: string, at: number, passage: string): string | undefined {
  const own = /^##\s+(.+)$/m.exec(passage)?.[1];
  if (own) return own.trim();
  return [...text.slice(0, at).matchAll(/^##\s+(.+)$/gm)].at(-1)?.[1]?.trim();
}

/** Moves the notes of a subject from a day's open journal into its person's restricted one. */
export async function moveNotes(db: Db, from: string, to: string, day: string, subject: string): Promise<number> {
  return (await db.query('update journal_notes set workspace_id = $2 where workspace_id = $1 and day = $3 and lower(subject) = lower($4) returning id', [from, to, day, subject])).length;
}
