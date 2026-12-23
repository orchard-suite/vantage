/** The rig the run's tests share: one conversation, and the engine copies that take it in turn. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AppContext } from '../context.ts';
import { testContext, testUser } from '../testing.ts';
import type { Background, ConversationEvent } from './contract.ts';
import { NO_LAYERS, withPage } from './instructions.ts';
import type { Spent, TurnBudget } from './meter.ts';
import { ConversationRun } from './run.ts';
import type { RunDeps } from './run-deps.ts';
import type { Held } from './session.ts';
import { createConversation, eventsAfter, ownConversation, type ConversationRow, type Owner } from './store.ts';
import { FakeClaude, until, type Step } from './testing.ts';

/** The conversation on one engine copy. */
export interface Copy {
  readonly run: ConversationRun;
  readonly claude: FakeClaude;
  readonly doors: { opened: number; closed: number };
  /** How a tool behind the door tells the run it kept a call for the person's Send. */
  readonly told: { held?: Held };
  readonly closed: string[];
  /** The card each turn's allowance was asked with: a background turn's budget, or none. */
  readonly cards: (Background | undefined)[];
}

export interface CopyOptions {
  readonly refuse?: string;
  readonly hold?: Promise<void>;
  readonly budget?: TurnBudget;
  readonly handMs?: number;
  /** How long the session's process lives after a turn; ten minutes when absent. */
  readonly idleMs?: number;
  /** The person as each session is told of them; Ana with no layers when absent. */
  readonly person?: RunDeps['person'];
}

export interface Rig extends Copy {
  readonly ctx: AppContext;
  readonly owner: Owner;
  readonly row: ConversationRow;
  /** The conversation's events, without the place and time. */
  events(): Promise<Record<string, unknown>[]>;
  /** Waits for the conversation's events to reach a state. */
  until(ok: (events: readonly ConversationEvent[]) => boolean): Promise<ConversationEvent[]>;
  /** Gives the conversation to another engine copy, as when the first stopped or died, and answers the conversation on it. */
  takenBy(runner: string, steps: Step[], opts?: CopyOptions): Promise<Copy>;
  /** The message a turn has, as the line keeps it. */
  message(): Promise<{ state: string; turn: string | null; moves: number; handed: boolean; spent: Spent | null }>;
}

/** A turn's limits far above anything a test's script spends. */
const ROOMY: TurnBudget = { steps: 40, usd: 2, from: 'cost' };

export async function rig(steps: Step[], opts: CopyOptions & { planned?: true } = {}): Promise<Rig> {
  const ctx = await testContext();
  const { principal } = await testUser(ctx, 'ana');
  const owner = { orgId: principal.orgId, userId: principal.userId };
  const created = await createConversation(ctx.db, owner, '');
  // A conversation from before Sprout dropped plan mode (VAN-5092) still holds the event that turned it on.
  if (opts.planned) await ctx.db.query(`with s as (update sprout_conversations set seq = seq + 1 where id = $1 returning seq) insert into sprout_events (conversation_id, seq, body) select $1, seq, '{"kind":"mode","mode":"plan"}'::jsonb from s`, [created.id]);
  const lease = (runner: string): Promise<unknown> => ctx.db.query("update sprout_conversations set runner = $2, runner_until = now() + interval '30 seconds' where id = $1", [created.id, runner]);
  /** The conversation on one copy, which holds its lease from now. */
  const copy = async (runner: string, script: Step[], o: CopyOptions): Promise<Copy> => {
    await lease(runner);
    const row = await ownConversation(ctx.db, owner, created.id);
    const claude = new FakeClaude(script);
    const doors = { opened: 0, closed: 0 };
    const told: Copy['told'] = {};
    const closed: string[] = [];
    const cards: (Background | undefined)[] = [];
    // With no engine above it, a run takes its own next message when a turn ends.
    const run: ConversationRun = new ConversationRun(
      {
        ctx,
        door: async (held) => {
          doors.opened++;
          told.held = held;
          return { servers: { vantage: new McpServer({ name: 'test', version: '0' }) }, close: async () => void doors.closed++ };
        },
        person: o.person ?? (async () => ({ name: 'Ana', admin: false, standing: '', layers: NO_LAYERS })),
        words: (text, from) => withPage(text, from.page),
        start: claude.start,
        runner,
        idleMs: o.idleMs ?? 600_000,
        ...(o.handMs !== undefined ? { handMs: o.handMs } : {}),
        allow: async (card) => {
          cards.push(card);
          await o.hold;
          return o.refuse ? { refused: o.refuse } : (o.budget ?? ROOMY);
        },
        closed: (id) => void closed.push(id),
        ended: () => void run.pump(),
      },
      row,
    );
    return { run, claude, doors, told, closed, cards };
  };
  const first = await copy('a', steps, opts);
  const row = await ownConversation(ctx.db, owner, created.id);
  const all = (): Promise<ConversationEvent[]> => eventsAfter(ctx.db, row.id, 0, 1000);
  return {
    ...first,
    ctx,
    owner,
    row,
    events: async () => (await all()).map(({ seq: _s, at: _a, ...body }) => body),
    until: (ok) => until(all, ok),
    takenBy: (runner, script, o = {}) => copy(runner, script, o),
    message: async () => (await ctx.db.query<{ state: string; turn: string | null; moves: number; handed: boolean; spent: Spent | null }>('select state, turn, moves, handed, spent from sprout_queue where conversation_id = $1 order by created_at limit 1', [row.id]))[0]!,
  };
}

export const ended = (n: number) => (es: readonly ConversationEvent[]) => es.filter((e) => e.kind === 'turn.ended').length >= n;
export const kinds = (es: readonly Record<string, unknown>[]): unknown[] => es.map((e) => e['kind']);
