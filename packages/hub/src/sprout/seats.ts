/**
 * Sprout's seats (ORC-0071): with `SPROUT_RUNS_IN=graft`, each Claude Code
 * process a conversation's run starts runs in Graft, and the hub keeps a
 * seat for it while it runs. Graft reads the seat back with its own token
 * before it runs anything, so the pipe that started it never decides who
 * it acts for or what it may spend. A closed seat is kept a day, then
 * dropped.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { forbidden, notFound } from '../http.ts';
import { jobRunner } from '../jobs/runner.ts';
import { addressesOf, isRunner } from '../jobs/view.ts';
import { allowance, left } from '../revise/limits.ts';
import { secretResolver } from '../secrets.ts';
import { seatSpawner } from './seat-spawn.ts';
import type { Background } from './contract.ts';
import { GRACE_STEPS, HARD_COST } from './meter.ts';
import type { SpawnedProcess, SpawnOptions } from '@anthropic-ai/claude-agent-sdk';
import { overrides } from '../roles.ts';

/** A seat as Graft reads it back. */
export interface SeatBack {
  readonly id: string;
  /** Who the seat acts for, by sign-in address. */
  readonly person: string;
  /** Whether its process still runs: the hub started it and has not closed it. */
  readonly running: boolean;
  /** What its process may spend on the model, in US dollars. */
  readonly budget_usd: number;
  /** The steps its process may take, when its turn was sent to the background: Graft holds the process to them (ORC-0071 point 6). */
  readonly steps?: number;
}

/** The longest a seat reads as running, whatever the hub said since: a hub that died never closed it. */
export const SEAT_HOURS = 12;

/** The folder a seat's process runs in, the same path in the hub and in Graft, so the transcript's mirror holds. */
export const seatHome = (id: string): string => `/tmp/seat-${id}`;

/** Opens a seat for a conversation's process, and drops the organization's seats closed a day or more ago. */
export async function openSeat(db: Db, s: { readonly orgId: string; readonly userId: string; readonly conversationId: string; readonly budgetUsd: number; readonly steps?: number | undefined }): Promise<string> {
  const id = randomId();
  await db.query('delete from sprout_seats where org_id = $1 and closed_at < now() - make_interval(days => 1)', [s.orgId]);
  await db.query('insert into sprout_seats (id, org_id, user_id, conversation_id, budget_usd, steps) values ($1, $2, $3, $4, $5, $6)', [id, s.orgId, s.userId, s.conversationId, s.budgetUsd, s.steps ?? null]);
  return id;
}

/** Closes a seat: its process ended, and Graft runs it no more. */
export async function closeSeat(db: Db, id: string): Promise<void> {
  await db.query('update sprout_seats set closed_at = now() where id = $1 and closed_at is null', [id]);
}

/** One seat, as the runtime reads it back. Only the runtime's own agent or a Platform admin reads one: it names a person. */
export async function seatBack(ctx: AppContext, p: Principal, id: string): Promise<SeatBack> {
  if (!overrides(p) && !(await isRunner(ctx, p))) throw forbidden("only the runtime's own agent or a Platform admin reads a seat back");
  const r = await maybe<{ user_id: string; budget_usd: string; steps: number | null; opened_at: Date; closed_at: Date | null }>(ctx.db, 'select user_id, budget_usd, steps, opened_at, closed_at from sprout_seats where org_id = $1 and id = $2', [p.orgId, id]);
  if (!r) throw notFound(`seat ${id}`);
  const person = (await addressesOf(ctx, [r.user_id])).get(r.user_id) ?? '';
  const running = r.closed_at === null && Date.now() - new Date(r.opened_at).getTime() < SEAT_HOURS * 3_600_000;
  return { id, person, running, budget_usd: Number(r.budget_usd), ...(r.steps !== null ? { steps: r.steps } : {}) };
}

/** A seat a conversation's process runs in: its folder, the SDK's spawner, and its end. */
export interface Seat {
  readonly id: string;
  readonly home: string;
  readonly spawn: (o: SpawnOptions) => SpawnedProcess;
  close(): Promise<void>;
}

/** What a seat may spend when its person has no limit at all: Graft holds every seat to some budget. */
const UNLIMITED_USD = 1_000_000;

/**
 * Opens a seat for a conversation's next process in Graft: held to what its
 * person, and the organization, have left, and reached at JOB_RUNNER's
 * events port with the hub's token.
 */
export async function startSeat(ctx: AppContext, conversation: { readonly id: string; readonly org_id: string; readonly user_id: string }, card?: Background): Promise<Seat> {
  const runner = jobRunner(ctx.config);
  if (!runner) throw new Error('Sprout runs in Graft, and this hub names no runtime (JOB_RUNNER).');
  const room = left(await allowance(ctx.db, ctx.config, conversation.org_id, conversation.user_id));
  // A turn sent to the background holds its seat to its card as well (ORC-0071 point 6). The turn's meter asks Sprout to stop at the card;
  // Graft's are the hard stops behind it, where the meter stops a turn that goes on anyway.
  const budgetUsd = Math.min(Number.isFinite(room) ? room : UNLIMITED_USD, card ? card.usd * HARD_COST : Infinity);
  const id = await openSeat(ctx.db, { orgId: conversation.org_id, userId: conversation.user_id, conversationId: conversation.id, budgetUsd, steps: card ? card.steps + GRACE_STEPS : undefined });
  const log = ctx.log.child({ task: 'sprout.seat', seat: id, conversationId: conversation.id });
  const token = await secretResolver(ctx.db, ctx.config.SECRETS_KEY, conversation.org_id, log)(runner.token);
  const url = new URL(`/v1/seats/${id}/process`, runner.events);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const close = (): Promise<void> => closeSeat(ctx.db, id).catch((err: unknown) => log.warn('sprout.seat.close-failed', { error: String(err) }));
  log.info('sprout.seat.open', { budgetUsd, steps: card?.steps ?? null });
  return { id, home: seatHome(id), spawn: seatSpawner({ url: url.toString(), token, home: seatHome(id), log, ended: () => void close() }), close };
}
