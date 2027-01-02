/**
 * Words Sprout writes about one thing when a person asks, kept with the
 * print of the facts they were written from: whoever sees the same facts
 * reads the same words with no call, and once the facts move the words are
 * no longer shown. Each kind of thing keeps its words on a shelf, a table of
 * its own. A row is one ask: it waits, a copy takes it and writes it, and it
 * ends written or failed. The facts leave the row once it ends.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { allowance, refusal } from '../revise/limits.ts';
import type { ExplainRun } from './explain-write.ts';
import type { Words } from './summary-shape.ts';

/** A write a copy took and never finished is taken again after this long. */
const RETAKE_SECONDS = 120;
/** How many one copy writes at once: each is a person who waits. */
const AT_ONCE = 3;
/** How many ended rows one thing keeps. */
const KEPT = 20;

/** One ask that waits to be written: whose it is, what it is about, its facts, and what its words are held to. */
export interface Waiting<H> {
  readonly org_id: string;
  readonly user_id: string;
  readonly subject: string;
  readonly facts: string;
  readonly held: H;
}

/** Where one kind of thing keeps its words, and how they are written. `T` is the words, `H` what they are held to. */
export interface Shelf<T, H> {
  readonly table: 'item_summaries' | 'approval_summaries' | 'reply_drafts';
  /** The columns that name the thing, and what its words are held to. */
  readonly subject: 'item_id' | 'subject';
  readonly held: 'names' | 'held';
  /** What two open asks may not share, as the table's index says it. */
  readonly open: string;
  /** The log's name for a write that failed. */
  readonly failed: string;
  /** How many days a row outlives its ask, for things that come and go; a thing with a life of its own takes its rows with it. */
  readonly days?: number;
  write(ctx: AppContext, w: Waiting<H>, o: ExplainRun): Promise<T>;
}

/** One thing's facts now, as one reader sees them. */
export interface AskedOf<H> {
  readonly subject: string;
  readonly print: string;
  readonly facts: string;
  readonly held: H;
}

interface Row<T> {
  readonly id: string;
  readonly ended_at: Date | null;
  readonly outcome: 'written' | 'failed' | null;
  readonly said: T | null;
}

const shown = <T>(r: Row<T>): Words<T> => (!r.ended_at ? { ask: r.id } : r.outcome === 'written' && r.said ? { said: r.said, at: new Date(r.ended_at).toISOString() } : { failed: true });

/** The newest words written from these same facts, or nothing. */
export async function keptWords<T, H>(ctx: AppContext, s: Shelf<T, H>, orgId: string, a: Pick<AskedOf<H>, 'subject' | 'print'>): Promise<Words<T>> {
  const row = await maybe<Row<T>>(ctx.db, `select id, ended_at, outcome, said from ${s.table} where org_id = $1 and ${s.subject} = $2 and print = $3 and outcome = 'written' order by ended_at desc limit 1`, [orgId, a.subject, a.print]);
  return row ? shown(row) : {};
}

/** Whether anyone ever had words on this thing: a cheap look before its facts are read. */
export const everWritten = async <T, H>(ctx: AppContext, s: Shelf<T, H>, orgId: string, subject: string): Promise<boolean> => (await maybe(ctx.dbRead, `select 1 as x from ${s.table} where org_id = $1 and ${s.subject} = $2 and outcome = 'written' limit 1`, [orgId, subject])) !== undefined;

/** How one ask stands, on one thing when it is named. */
export async function askedWords<T, H>(ctx: AppContext, s: Shelf<T, H>, orgId: string, ask: string, subject?: string): Promise<Words<T>> {
  const row = await maybe<Row<T>>(ctx.db, `select id, ended_at, outcome, said from ${s.table} where id = $1 and org_id = $2 and ($3::text is null or ${s.subject} = $3)`, [ask, orgId, subject ?? null]);
  return row ? shown(row) : { failed: true };
}

/** A person's press: the kept words while the facts hold, else a write to wait on, shared by everyone who asks from the same facts. A person who may not use the model is told why. */
export async function pressWords<T, H>(ctx: AppContext, s: Shelf<T, H>, p: Principal, a: AskedOf<H>): Promise<Words<T>> {
  const kept = await keptWords(ctx, s, p.orgId, a);
  if (kept.said) return kept;
  const refused = refusal(await allowance(ctx.db, ctx.config, p.orgId, p.userId));
  if (refused) throw refused;
  await ctx.db.query(`insert into ${s.table} (id, org_id, ${s.subject}, user_id, print, facts, ${s.held}) values ($1, $2, $3, $4, $5, $6, $7::jsonb) on conflict (${s.open}) where ended_at is null do nothing`, [`summary_${randomId()}`, p.orgId, a.subject, p.userId, a.print, a.facts, JSON.stringify(a.held)]);
  const open = await maybe<Row<T>>(ctx.db, `select id, ended_at, outcome, said from ${s.table} where org_id = $1 and ${s.subject} = $2 and print = $3 order by asked_at desc limit 1`, [p.orgId, a.subject, a.print]);
  return open ? shown(open) : { failed: true };
}

/**
 * Writes the asks that wait on one shelf, a few at once. Each is one row,
 * taken under a lock, so two copies never write one twice. Answers how many
 * it wrote.
 */
export async function wordsPass<T, H>(ctx: AppContext, s: Shelf<T, H>, o: ExplainRun): Promise<number> {
  const writer = async (): Promise<number> => {
    for (let n = 0; ; ) {
      const [w] = await ctx.db.query<Waiting<H> & { readonly id: string }>(
        `update ${s.table} set taken_at = now() where id = (
           select id from ${s.table} where ended_at is null and (taken_at is null or taken_at < now() - make_interval(secs => $1)) order by asked_at limit 1 for update skip locked)
         returning id, org_id, user_id, facts, ${s.subject} as subject, ${s.held} as held`,
        [RETAKE_SECONDS],
      );
      if (!w) return n;
      try {
        const said = await s.write(ctx, w, o);
        await ctx.db.query(`update ${s.table} set ended_at = now(), outcome = 'written', said = $2::jsonb, facts = null where id = $1`, [w.id, JSON.stringify(said)]);
        n++;
      } catch (err) {
        await ctx.db.query(`update ${s.table} set ended_at = now(), outcome = 'failed', note = $2, facts = null where id = $1`, [w.id, err instanceof Error ? err.message.slice(0, 300) : 'the words failed']);
        ctx.log.warn(s.failed, { subject: w.subject, error: err });
      }
      await ctx.db.query(`delete from ${s.table} where org_id = $1 and ${s.subject} = $2 and ended_at is not null and id not in (select id from ${s.table} where org_id = $1 and ${s.subject} = $2 and ended_at is not null order by ended_at desc limit $3)`, [w.org_id, w.subject, KEPT]);
      if (s.days) await ctx.db.query(`delete from ${s.table} where ended_at < now() - make_interval(days => $1)`, [s.days]);
    }
  };
  return (await Promise.all(Array.from({ length: AT_ONCE }, writer))).reduce((a, b) => a + b, 0);
}
