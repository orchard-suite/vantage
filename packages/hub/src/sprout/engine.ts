/**
 * Sprout's engine on one copy of the hub (ORC-0063): Claude Code, in the
 * hub's own process, with its shell and file tools off. A conversation runs
 * on one copy at a time, the one that holds its lease; any copy takes a
 * message, keeps it in the queue, and wakes the copies. A stop or an answer
 * goes to the copy that runs the conversation. A copy that stops lets its
 * leases go, and another takes up what still waits.
 */
import { mkdir, rm } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';
import { conversationTools } from './tools.ts';
import { allowance, refusal } from '../revise/limits.ts';
import type { Answer, ConversationMode } from './contract.ts';
import { currentKey } from '../ai-key.ts';
import { credentialEnv, processEnv, sproutConfigured } from './credential.ts';
import { sproutInstructions } from './instructions.ts';
import { ConversationRun, type Session, type StartSession } from './run.ts';
import { conversationById, releaseLease, renewLeases, SPROUT_WORK_CHANNEL, takeLease, unattended } from './store.ts';
import { transcriptStore } from './transcripts.ts';

/** Who Sprout's calls name as the agent beside the person (VAN-2009). */
export const SPROUT_AGENT = { id: 'sprout', label: 'Sprout' } as const;
/** A copy that stops beating loses its conversations after this long. */
export const LEASE_MS = 30_000;
const BEAT_MS = 10_000;
/** The tools of Claude Code's own Sprout keeps: asking the person, proposing a plan, and its todo list. No shell, no files. */
export const SPROUT_TOOLS = ['AskUserQuestion', 'ExitPlanMode', 'TodoWrite'] as const;
/** Where a stop or an answer finds the copy that runs its conversation. */
export const SPROUT_CONTROL_CHANNEL = 'vantage_sprout_control';

export type Control = { readonly kind: 'stop' } | { readonly kind: 'answer'; readonly ask: string; readonly answer: Answer } | { readonly kind: 'model'; readonly model: string } | { readonly kind: 'mode'; readonly mode: ConversationMode };

export interface SproutEngine {
  /** A message waits: run its conversation here, unless another copy does. */
  wake(conversationId: string): Promise<void>;
  /** Hands a stop, an answer, or a change to the copy that runs the conversation. */
  control(conversationId: string, c: Control): Promise<void>;
  /** Listens for work and control, and beats its leases. */
  start(): Promise<void>;
  /** Lets every conversation go, for another copy to take up. */
  stop(): Promise<void>;
  /** Conversations running here. */
  size(): number;
}

export interface EngineOptions {
  readonly start?: StartSession;
  readonly runner?: string;
}

export function createSproutEngine(ctx: AppContext, opts: EngineOptions = {}): SproutEngine {
  const runner = opts.runner ?? `${hostname()}:${process.pid}:${randomId().slice(0, 8)}`;
  const start = opts.start ?? claudeSession(ctx);
  const runs = new Map<string, ConversationRun>();
  /** Conversations this copy is opening now, so two wakes at once open one run. */
  const opening = new Map<string, Promise<ConversationRun | undefined>>();
  const log = ctx.log.child({ surface: 'sprout', runner });
  let beat: ReturnType<typeof setInterval> | undefined;
  const unlisten: (() => Promise<void>)[] = [];

  const closed = (id: string): void => {
    runs.delete(id);
    void (async () => {
      await releaseLease(ctx.db, id, runner);
      // Whatever still waits goes to whichever copy takes it next.
      const waits = await maybe(ctx.db, "select 1 as w from sprout_queue where conversation_id = $1 and state = 'queued' limit 1", [id]);
      if (waits) await ctx.db.notify(SPROUT_WORK_CHANNEL, id);
    })().catch((err: unknown) => log.error('sprout.release.failed', { conversationId: id, error: err }));
  };

  const open = async (id: string): Promise<ConversationRun | undefined> => {
    if (!(await takeLease(ctx.db, id, runner, LEASE_MS))) return undefined;
    const row = await conversationById(ctx.db, id);
    const person = row ? await personPrincipal(ctx.db, row.user_id) : undefined;
    if (!row || !person) {
      await releaseLease(ctx.db, id, runner);
      return undefined;
    }
    const p: Principal = { ...person, surface: 'mcp', agent: SPROUT_AGENT, conversation: id };
    const name = await maybe<{ name: string }>(ctx.db, 'select coalesce(display_name, subject) as name from users where id = $1', [row.user_id]);
    const run = new ConversationRun(
      {
        ctx,
        door: () => conversationTools(ctx, p, id),
        person: name?.name ?? 'a person',
        start,
        refuse: async () => {
          if (!sproutConfigured(ctx.config)) return 'Sprout is not set up on this hub: it has no model credential.';
          return refusal(await allowance(ctx.db, ctx.config, row.org_id, row.user_id))?.message;
        },
        closed,
      },
      row,
    );
    runs.set(id, run);
    log.info('sprout.run.open', { conversationId: id, userId: row.user_id });
    return run;
  };

  const apply = async (run: ConversationRun, c: Control): Promise<void> => {
    if (c.kind === 'stop') await run.stop();
    else if (c.kind === 'answer') run.answer(c.ask, c.answer);
    else await run.apply(c.kind === 'model' ? { model: c.model } : { mode: c.mode });
  };

  const engine: SproutEngine = {
    async wake(id) {
      let run = runs.get(id);
      if (!run) {
        let o = opening.get(id);
        if (!o) {
          o = open(id).finally(() => opening.delete(id));
          opening.set(id, o);
        }
        run = await o;
      }
      await run?.pump();
    },
    async control(id, c) {
      const run = runs.get(id);
      if (run) await apply(run, c);
      else await ctx.db.notify(SPROUT_CONTROL_CHANNEL, JSON.stringify({ id, c }));
    },
    async start() {
      unlisten.push(await ctx.db.listen(SPROUT_WORK_CHANNEL, (id) => void engine.wake(id).catch((err: unknown) => log.error('sprout.wake.failed', { conversationId: id, error: err }))));
      unlisten.push(
        await ctx.db.listen(SPROUT_CONTROL_CHANNEL, (payload) => {
          const { id, c } = JSON.parse(payload) as { id: string; c: Control };
          const run = runs.get(id);
          if (run) void apply(run, c).catch((err: unknown) => log.error('sprout.control.failed', { conversationId: id, error: err }));
        }),
      );
      beat = setInterval(() => {
        void (async () => {
          for (const lost of await renewLeases(ctx.db, runner, [...runs.keys()], LEASE_MS)) {
            log.warn('sprout.lease.lost', { conversationId: lost });
            await runs.get(lost)?.close('Another copy of the hub took this conversation over.');
          }
          for (const id of await unattended(ctx.db, 20)) await engine.wake(id);
        })().catch((err: unknown) => log.error('sprout.beat.failed', { error: err }));
      }, BEAT_MS);
      log.info('sprout.engine.start', { configured: sproutConfigured(ctx.config) });
    },
    async stop() {
      clearInterval(beat);
      await Promise.all([...runs.values()].map((r) => r.close('The hub restarted while this turn ran. Send it again.')));
      await Promise.all(unlisten.splice(0).map((u) => u().catch(() => undefined)));
      log.info('sprout.engine.stop', {});
    },
    size: () => runs.size,
  };
  return engine;
}

/**
 * Claude Code for real: each conversation in a home of its own, in one
 * working folder all copies share so a session resumes anywhere, its
 * transcript mirrored to the database, and only Sprout's own tools.
 */
export function claudeSession(ctx: AppContext): StartSession {
  const store = transcriptStore(ctx.db);
  return async (input, o) => {
    const key = await currentKey(ctx.config);
    if (!key) throw new Error('Sprout has no model credential.');
    const home = join(tmpdir(), 'sprout', o.conversationId);
    const cwd = join(tmpdir(), 'sprout-work');
    await Promise.all([mkdir(home, { recursive: true }), mkdir(cwd, { recursive: true })]);
    const q = query({
      prompt: input,
      options: {
        ...(o.model ? { model: o.model } : {}),
        ...(o.resume ? { resume: o.resume } : {}),
        tools: [...SPROUT_TOOLS],
        mcpServers: Object.fromEntries(Object.entries(o.tools).map(([name, instance]) => [name, { type: 'sdk' as const, name, instance }])),
        strictMcpConfig: true,
        settingSources: [],
        systemPrompt: sproutInstructions(o.person, o.outside),
        cwd,
        env: processEnv(home, credentialEnv(ctx.config, key), process.env),
        sessionStore: store,
        includePartialMessages: true,
        // The chat shows what Sprout thought, as T3 Code's does, in summary.
        thinking: { type: 'adaptive', display: 'summarized' },
        permissionMode: o.mode === 'plan' ? 'plan' : 'default',
        canUseTool: o.canUseTool,
      },
    });
    const session: Session = {
      [Symbol.asyncIterator]: () => q[Symbol.asyncIterator](),
      interrupt: () => q.interrupt(),
      setModel: (model) => q.setModel(model),
      setPermissionMode: (mode) => q.setPermissionMode(mode),
      close: () => {
        q.close();
        void rm(home, { recursive: true, force: true });
      },
    };
    return session;
  };
}
