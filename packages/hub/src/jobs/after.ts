/**
 * A job that starts after another (VAN-3217). A template may name the job
 * of the same person it starts after, such as a briefing that reads what
 * that person's inbox triage sorted. At a time its person picked, the job
 * pairs with the other job's time of the same name (morning with morning,
 * lunch with lunch), whatever clock each says, and waits until that run
 * ends, however it ended. A person who did not pick that time for the
 * other job, or has it off, gets the job on the clock alone. A run the
 * other job never started, or one held or refused, lets it go at once.
 *
 * An install keeps what its template says of its settings and the job it
 * starts after as the template says it now: a template's new version moves
 * a time for every install made before it.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { dayOf, instantOf } from '../day.ts';
import { cronMatches, minuteKey } from '../worker/cron.ts';
import { wakeWorkers } from '../worker/jobs.ts';
import { defaultValues, TIMES, type Option, type Values } from './fit.ts';
import { appendInstall, installById, installsNaming, isOn, liveInstalls, type Install } from './install.ts';
import { sendKey } from './runner.ts';
import { jobTemplates } from './templates.ts';

/** Why a fire waits, as the Jobs page and the run's history say it. */
export const startsAfter = (job: string): string => `it starts after its ${job} run ends`;

/** How long a time's fire of the other job may be late before the waiting job goes on without it. */
const GRACE_MS = 2 * 60_000;

/** The names of the times a person picked that fall in the minute containing `at`, with each one's clock. */
export function timesAt(options: readonly Option[], values: Values | undefined, at: Date): { name: string; at: string }[] {
  const o = options.find((x) => x.name === TIMES);
  if (!o) return [];
  const picked = values?.[TIMES] ?? defaultValues([o])[TIMES]!;
  return o.choices.flatMap((c) => (c.at && picked.includes(c.name) && cronMatches(`${Number(c.at.slice(3))} ${Number(c.at.slice(0, 2))} * * *`, at) ? [{ name: c.name, at: c.at }] : []));
}

/** The key the other job's fire takes at a clock time on the day containing `at`, as the scheduler gives it. */
const fireKey = (install: string, person: string, clock: string, at: Date): string => `times:${install}:${person}:${minuteKey(instantOf(Date.parse(`${dayOf(at)}T${clock}:00Z`)))}`;

/** The minute a fire key names. */
const minuteOf = (key: string): Date => new Date(`${key.slice(-16)}:00.000Z`);

interface Before {
  readonly held: string | null;
  readonly refused: string | null;
  readonly told_at: Date | null;
}

/** Whether the other job's fire, or its absence past its minute, lets a waiting fire go. */
const letsGo = (before: Before | undefined, key: string, now: Date): boolean => (before ? before.held !== null || before.refused !== null || before.told_at !== null : now.getTime() - minuteOf(key).getTime() > GRACE_MS);

/**
 * The fire a person's run of `i` at `at` starts after: the key of their run
 * of the job its template names, at the time of the same name today. None
 * when it names no job, the person has that job off or did not pick that
 * time for it, or that run already ended or never came.
 */
export async function waitsFor(db: Db, i: Install, person: string | null, at: Date): Promise<{ key: string; job: string } | undefined> {
  if (!i.after || !person) return undefined;
  const names = timesAt(i.options, i.people.find((x) => x.user === person)?.values, at).map((t) => t.name);
  if (!names.length) return undefined;
  for (const other of (await installsNaming(db, i.orgId, person)).filter((x) => x.template === i.after && x.trigger.on === 'times' && isOn(x, person))) {
    const o = other.options.find((x) => x.name === TIMES);
    const picked = other.people.find((x) => x.user === person)?.values?.[TIMES] ?? (o ? defaultValues([o])[TIMES]! : []);
    const time = o?.choices.find((c) => c.at && names.includes(c.name) && picked.includes(c.name));
    if (!time?.at) continue;
    const key = fireKey(other.id, person, time.at, at);
    const before = (await db.query<Before>('select held, refused, told_at from job_fires where key = $1', [key]))[0];
    if (!letsGo(before, key, at)) return { key, job: other.template };
  }
  return undefined;
}

/** Lets go each of an organization's waiting fires whose other run ended, was held or refused, or never came, and sends them. */
export async function releaseWaiting(ctx: Pick<AppContext, 'db' | 'log'>, orgId: string, now = new Date()): Promise<number> {
  const waiting = await ctx.db.query<{ id: string; waits_on: string; held: string | null; refused: string | null; told_at: Date | null; found: boolean }>(
    `select w.id, w.waits_on, b.held, b.refused, b.told_at, b.id is not null as found
       from job_fires w left join job_fires b on b.key = w.waits_on
      where w.org_id = $1 and w.waits_on is not null and w.sent_at is null and w.refused is null`,
    [orgId],
  );
  const go = waiting.filter((w) => letsGo(w.found ? w : undefined, w.waits_on, now)).map((w) => w.id);
  if (!go.length) return 0;
  await ctx.db.transaction(async (tx) => {
    // It starts now, so its run reads as arriving when it did.
    await tx.query('update job_fires set held = null, waits_on = null, at = $3, next_at = $3 where org_id = $1 and id = any($2::text[])', [orgId, go, now]);
    const job = await tx.query<{ id: string }>("insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key) values ($1, $2, 'job-send', '{}'::jsonb, now(), 3, $3) on conflict do nothing returning id", [randomId(), orgId, sendKey(orgId)]);
    if (job.length) await wakeWorkers(tx);
  });
  ctx.log.info('jobs.after.released', { orgId, released: go.length });
  return go.length;
}

/** The organizations with a fire that waits on another. */
export async function waitingOrgs(db: Db): Promise<string[]> {
  return (await db.query<{ org_id: string }>('select distinct org_id from job_fires where waits_on is not null and sent_at is null and refused is null')).map((r) => r.org_id);
}

/** Settings in one order of keys, as the database hands them back in its own. */
const plain = (options: readonly Option[]): string => JSON.stringify(options.map((o) => ({ name: o.name, choices: o.choices.map((c) => ({ name: c.name, at: c.at ?? null })) })));

/** Brings each of an organization's installs to what its template says now of its settings and the job it starts after. */
export async function followTemplates(ctx: AppContext, orgId: string): Promise<number> {
  const read = await jobTemplates(ctx, { orgId });
  if (!read || read.error) return 0;
  const byName = new Map(read.templates.map((t) => [t.name, t]));
  let moved = 0;
  for (const i of await liveInstalls(ctx.db, orgId)) {
    const t = byName.get(i.template);
    if (!t || (plain(i.options) === plain(t.options) && i.after === t.after)) continue;
    await ctx.db.transaction(async (tx) => {
      const now = await installById(tx, orgId, i.id, true);
      if (now && !now.removedAt) await appendInstall(tx, orgId, i.id, now, { type: 'templated', options: t.options, after: t.after }, null);
    });
    moved++;
  }
  if (moved) ctx.log.info('jobs.templates.followed', { orgId, moved });
  return moved;
}
