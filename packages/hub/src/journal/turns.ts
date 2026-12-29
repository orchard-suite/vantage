/**
 * A person's finished turns, waiting for their journal job (JNL-5002). A
 * turn arrives when it ends, from a laptop's Stop hook, a thread, or
 * Sprout, with the words a diary needs: the person's prompt and the
 * agent's own messages, never tool output. The person's journal job reads
 * the waiting ones once a conversation goes quiet and settles each,
 * written or passed with a reason. A settled turn's words are cleared
 * after a short hold; the row stays, for the counts.
 *
 * A turn carries the mark of the run that sent it (VAN-2025): the areas
 * that run read or wrote by the time the turn ended. The open read leaves
 * such a turn out and names the call that reads it, by its area, which
 * marks the reader's run, so the job writes its words only where the
 * area's words may go.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { badRequest } from '../http.ts';
import { bare, openedByHub } from './opening.ts';
import { marked } from '../areas/mark.ts';

/** Where a turn a person's agent sends comes from. */
export const SENT_SOURCES = ['laptop', 'thread', 'sprout'] as const;
/** Where a turn came from: a person's agent, or a personal job's run, which the hub sends itself when it ends (JNL-5003). */
export const TURN_SOURCES = [...SENT_SOURCES, 'job'] as const;
export type TurnSource = (typeof TURN_SOURCES)[number];

/** The most characters one turn keeps: a diary needs the gist, never a transcript. */
export const TURN_CHARS = 40_000;
/** How much of a turn past the most is kept from its start; the rest is its end, which says how it came out. */
const TURN_HEAD = 10_000;
/** How long a settled turn keeps its words, for a rerun to read again. */
export const TURN_HOLD_DAYS = 3;
/** The most turns one read hands the job. */
export const TURN_READ = 50;

export const TurnInSchema = z
  .object({
    source: z.enum(SENT_SOURCES),
    conversation: z.string().min(1).max(200).describe('The session or thread the turn belongs to'),
    machine: z.string().max(100).optional().describe('The machine it ran on'),
    startedAt: z.iso.datetime(),
    endedAt: z.iso.datetime(),
    prompt: z.string().min(1).describe('What the person wrote'),
    messages: z
      .array(z.union([z.string(), z.object({ person: z.string().min(1) }).strict()]))
      .max(400)
      .describe("What was said after the prompt, in order: the agent's own messages as text, and what the person answered on a question card as { person }"),
    open: z.boolean().optional().describe('The agent still had work of its own running when the turn was sent, so the turn goes on and is sent again'),
    again: z.boolean().optional().describe('Sent again on purpose, so its day is written again from its words, even when it was settled before: it waits for the run by hand that reads its day'),
    asked: z.number().int().min(0).max(200).optional().describe('How many questions the agent asked the person in the turn through its question tool (VAN-3196)'),
    run: z.string().min(1).max(200).optional().describe("The run the turn's agent called the hub under; the conversation when left out"),
  })
  .strict();
export type TurnIn = Omit<z.output<typeof TurnInSchema>, 'source'> & { readonly source: TurnSource; /** The hub opened the turn itself; told by the prompt's words when left out. */ readonly byHub?: boolean };

/** One turn as the job reads it. */
export interface Turn {
  readonly id: string;
  readonly source: TurnSource;
  readonly conversation: string;
  readonly machine: string | null;
  readonly startedAt: Date;
  readonly endedAt: Date;
  /** Its agent still had work running when it was sent: it comes again as it goes on. */
  readonly open: boolean;
  readonly words: string;
}

/** The turns waiting in one area: read them with the area named. */
export interface MarkedWaiting {
  readonly area: string;
  readonly waiting: number;
}

/** Whether the hub opened the turn, not its person. */
const byHub = (t: Pick<TurnIn, 'prompt' | 'byHub'>): boolean => t.byHub ?? openedByHub(t.prompt);

/** What was said, with who said it: the prompt, then each message and each answer. A turn past `TURN_CHARS` loses its middle, named, and keeps how it came out. */
export function wordsOf(t: Pick<TurnIn, 'prompt' | 'messages' | 'byHub'>): string {
  const opener = `${byHub(t) ? 'Vantage, not the person' : 'Person'}: ${bare(t.prompt)}`;
  const said = t.messages.flatMap((m) => {
    const [who, text] = typeof m === 'string' ? ['Agent', m.trim()] : ['Person, answering a question', m.person.trim()];
    return text ? [`${who}: ${text}`] : [];
  });
  const whole = [opener, ...said].join('\n\n');
  if (whole.length <= TURN_CHARS) return whole;
  return `${whole.slice(0, TURN_HEAD)}\n\n[cut: ${whole.length - TURN_CHARS} characters from the middle]\n\n${whole.slice(TURN_HEAD - TURN_CHARS)}`;
}

/** Keeps a finished turn as waiting for its person, with the areas its run touched; the same turn sent twice is one. Answers its id, or none when it was kept before. */
export async function receiveTurn(db: Db, orgId: string, userId: string, workspaceId: string, t: TurnIn): Promise<string | undefined> {
  if (Date.parse(t.endedAt) < Date.parse(t.startedAt)) throw badRequest('a turn ends after it starts');
  const words = wordsOf(t);
  const areas = (await marked(db, orgId, t.run ?? t.conversation)).map((a) => a.id);
  // A turn is known by where it started: sent again as it goes on (a turn that paused for its own background work stops more than once), it takes the newer words and waits again, keeping every area either send carried. One still waiting keeps its place in the wait, so a turn sent every few minutes still reaches the day. One sent again on purpose is taken whatever its end.
  const rows = await db.query<{ id: string }>(
    `insert into journal_turns (id, org_id, user_id, workspace_id, source, conversation, machine, started_at, ended_at, words, chars, asked, woken, areas, open, again)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     on conflict (org_id, user_id, source, conversation, started_at) do update
       set ended_at = excluded.ended_at, words = excluded.words, chars = excluded.chars, asked = excluded.asked, open = excluded.open, again = excluded.again, received_at = case when journal_turns.state = 'waiting' then journal_turns.received_at else now() end, state = 'waiting', reason = null, run = null, settled_at = null,
           areas = array(select distinct unnest(journal_turns.areas || excluded.areas))
       where journal_turns.ended_at < excluded.ended_at or $16
     returning id`,
    [ulid(), orgId, userId, workspaceId, t.source, t.conversation, t.machine ?? null, t.startedAt, t.endedAt, words, words.length, t.asked ?? null, byHub(t), areas, t.open ?? false, t.again ?? false],
  );
  return rows[0]?.id;
}

/**
 * The person's waiting turns, oldest first: with no area, the turns no
 * area marked, and how many wait in each area; with an area's id, the
 * turns its mark rode on. A turn sent again is left out unless its day is
 * named (`on`): then every turn that ended on that day is read.
 */
export async function waitingTurns(db: Db, orgId: string, userId: string, limit = TURN_READ, area?: string, on?: { readonly day: string; readonly zone: string }): Promise<{ turns: Turn[]; more: number; marked: MarkedWaiting[] }> {
  const which = `org_id = $1 and user_id = $2 and state = 'waiting' and (case when $3::text is null then cardinality(areas) = 0 else $3 = any(areas) end) and (case when $4::text is null then not again else to_char(ended_at at time zone $5, 'YYYY-MM-DD') = $4 end)`;
  const asks = [orgId, userId, area ?? null, on?.day ?? null, on?.zone ?? 'UTC'];
  const rows = await db.query<{ id: string; source: TurnSource; conversation: string; machine: string | null; started_at: Date; ended_at: Date; open: boolean; words: string }>(
    `select id, source, conversation, machine, started_at, ended_at, open, words from journal_turns where ${which} order by ended_at, id limit $6`,
    [...asks, limit + 1],
  );
  const total = Number((await maybe<{ n: number }>(db, `select count(*)::int as n from journal_turns where ${which}`, asks))?.n ?? 0);
  const turns = rows.slice(0, limit).map((r) => ({ id: r.id, source: r.source, conversation: r.conversation, machine: r.machine, startedAt: new Date(r.started_at), endedAt: new Date(r.ended_at), open: r.open, words: r.words }));
  const inAreas = area
    ? []
    : await db.query<MarkedWaiting>(
        `select w.slug as area, count(*)::int as waiting from journal_turns t cross join unnest(t.areas) as a(id) join workspaces w on w.id = a.id
          where t.org_id = $1 and t.user_id = $2 and t.state = 'waiting' and (case when $3::text is null then not t.again else to_char(t.ended_at at time zone $4, 'YYYY-MM-DD') = $3 end) group by w.slug order by w.slug`,
        [orgId, userId, on?.day ?? null, on?.zone ?? 'UTC'],
      );
  return { turns, more: Math.max(0, total - turns.length), marked: inAreas.map((m) => ({ area: m.area, waiting: Number(m.waiting) })) };
}

/** How the job settled a turn. */
export const SETTLED = ['written', 'passed'] as const;
export type Settled = (typeof SETTLED)[number];

export const SettleSchema = z
  .object({
    turns: z.array(z.string().min(1)).min(1).max(TURN_READ),
    state: z.enum(SETTLED),
    reason: z.string().max(400).optional().describe('Why nothing in them is new: needed for a pass'),
  })
  .strict()
  .refine((s) => s.state !== 'passed' || !!s.reason?.trim(), { message: 'a pass says why nothing in the turns is new (reason)' });
export type Settle = z.output<typeof SettleSchema>;

/** Settles the person's waiting turns named, under the run that read them. Answers each one settled, with how long it waited. */
export async function settleTurns(db: Db, orgId: string, userId: string, s: Settle, run: string | null, now = new Date()): Promise<{ id: string; source: TurnSource; lagSeconds: number }[]> {
  const rows = await db.query<{ id: string; source: TurnSource; ended_at: Date }>(
    `update journal_turns set state = $4, reason = $5, run = $6, settled_at = $7 where org_id = $1 and user_id = $2 and id = any($3::text[]) and state = 'waiting' returning id, source, ended_at`,
    [orgId, userId, s.turns, s.state, s.reason?.trim() || null, run, now],
  );
  return rows.map((r) => ({ id: r.id, source: r.source, lagSeconds: Math.max(0, (now.getTime() - new Date(r.ended_at).getTime()) / 1000) }));
}

/** Clears the words of turns settled longer ago than the hold. Answers how many. */
export async function clearSettledWords(db: Db, now = new Date()): Promise<number> {
  const rows = await db.query<{ id: string }>(`update journal_turns set words = null where words is not null and state <> 'waiting' and settled_at < $1 returning id`, [new Date(now.getTime() - TURN_HOLD_DAYS * 86_400_000)]);
  return rows.length;
}

/** The counts for one person, or the organization, since a time: by source and state, and the lag from a turn's end to its entry. */
export interface TurnCounts {
  readonly bySource: Record<string, { received: number; waiting: number; written: number; passed: number }>;
  readonly lagSeconds: { readonly p50: number | null; readonly p90: number | null };
  readonly oldestWaiting: string | null;
}

export async function turnCounts(db: Db, orgId: string, userId: string | null, since: Date): Promise<TurnCounts> {
  const rows = await db.query<{ source: string; state: string; n: number }>(
    `select source, state, count(*)::int as n from journal_turns where org_id = $1 and ($2::text is null or user_id = $2) and (received_at >= $3 or state = 'waiting') group by source, state`,
    [orgId, userId, since],
  );
  const bySource: Record<string, { received: number; waiting: number; written: number; passed: number }> = {};
  for (const r of rows) {
    const s = (bySource[r.source] ??= { received: 0, waiting: 0, written: 0, passed: 0 });
    if (r.state === 'waiting' || r.state === 'written' || r.state === 'passed') s[r.state] += Number(r.n);
    s.received += Number(r.n);
  }
  const lag = await maybe<{ p50: number | null; p90: number | null }>(
    db,
    `select percentile_cont(0.5) within group (order by extract(epoch from settled_at - ended_at)) as p50, percentile_cont(0.9) within group (order by extract(epoch from settled_at - ended_at)) as p90
       from journal_turns where org_id = $1 and ($2::text is null or user_id = $2) and settled_at >= $3`,
    [orgId, userId, since],
  );
  const oldest = await maybe<{ at: Date | null }>(db, `select min(ended_at) as at from journal_turns where org_id = $1 and ($2::text is null or user_id = $2) and state = 'waiting'`, [orgId, userId]);
  return { bySource, lagSeconds: { p50: lag?.p50 == null ? null : Math.round(Number(lag.p50)), p90: lag?.p90 == null ? null : Math.round(Number(lag.p90)) }, oldestWaiting: oldest?.at ? new Date(oldest.at).toISOString() : null };
}
