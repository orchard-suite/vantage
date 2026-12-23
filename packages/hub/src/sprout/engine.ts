/**
 * Sprout's engine (ORC-0063, VAN-5033): Claude Code, in the hub's image,
 * with its shell and file tools off. An engine copy holds a fixed number
 * of sessions, its slots. A turn is let in from the one line every copy
 * shares (slots.ts), by a copy that can hold its session; a conversation
 * runs on one copy at a time, the one that holds its lease. A session's
 * process ends a short while after its turn (VAN-5042 point 9), or sooner
 * when a waiting turn needs its slot, the one that has rested longest
 * first; the next message resumes it from the database, and the model's
 * cache, which lives on its own clock, is still read. A stop or an answer goes to the copy
 * that runs the conversation. A turn outlives its copy (point 7): a copy
 * that is told to stop lets no new turn in, gives its running turns a
 * while to finish, and hands the rest to another copy, which goes on with
 * them; a turn whose copy died is taken up once its lease runs out. A copy
 * that lost a lease lets that session go and writes nothing more. A web
 * copy runs no session: it holds the engine's front, which only passes a
 * stop or an answer on. An estate that runs Graft runs Sprout there, on the
 * shared host (ORC-0080), and this engine runs none of its conversations.
 */
import { mkdir, rm } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { AppContext } from '../context.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import type { EngineLoad } from '../metrics.ts';
import { conversationTools } from './tools.ts';
import { readPrefs } from '../prefs/repo.ts';
import { allowance, left, refusal } from '../revise/limits.ts';
import type { Answer, ConversationMode, Effort } from './contract.ts';
import { currentKey } from '../ai-key.ts';
import { credentialEnv, processEnv, sproutConfigured } from './credential.ts';
import { sproutInstructions, withPlace, zoneOf } from './instructions.ts';
import { sessionLayers } from './layers-text.ts';
import { COMPACT, compactQuiet } from './quiet.ts';
import { tidyConversations } from './tidy.ts';
import { pickModel } from './model-pick.ts';
import { forgetAttachments } from './attachments.ts';
import { chiefOfStaff } from './skills/chief.ts';
import { WEB_TOOLS } from './web.ts';
import { skillsNote, writePlugins } from './skills/session.ts';
import { sproutPrincipal } from './principal.ts';
import { ConversationRun } from './run.ts';
import type { Session, StartSession } from './session.ts';
import { claimTurn, endTurnMark, tellWaiting } from './slots.ts';
import { conversationById, dropWaiting, releaseLease, renewLeases, SPROUT_WORK_CHANNEL } from './store.ts';
import { transcriptStore } from './transcripts.ts';
import { hubPolicy } from '../hub-settings.ts';

/** Tokens a conversation reaches before it is compacted (VAN-5042 point 8). */
export const COMPACT_AT = 333_000;

/** A copy that stops beating loses its conversations after this long. */
export const LEASE_MS = 30_000;
const BEAT_MS = 10_000;
/** How often a copy tidies its people's conversation lists (tidy.ts). */
const TIDY_MS = 60_000;
/** After letting in what it can, a copy waits this long, then tells the conversations still in line that they wait. */
const TELL_MS = 1_500;
/**
 * The tools of Claude Code's own Sprout keeps: asking the person, proposing a
 * plan, its todo list, and handing a part of the work to a subagent, which
 * works with the same tools and the same holds. No shell, no files.
 */
export const SPROUT_TOOLS = ['AskUserQuestion', 'ExitPlanMode', 'TodoWrite', 'Agent', 'Skill'] as const;
/** Where a stop or an answer finds the copy that runs its conversation. */
export const SPROUT_CONTROL_CHANNEL = 'vantage_sprout_control';

/**
 * What reaches a running conversation. A stop with `unless` spares the turn that works on that message: it is the one sent now.
 * A forced stop lets Claude Code go, for a turn that did not end on Stop.
 */
export type Control = { readonly kind: 'stop'; readonly unless?: string; readonly force?: boolean } | { readonly kind: 'answer'; readonly ask: string; readonly answer: Answer } | { readonly kind: 'model'; readonly model: string } | { readonly kind: 'persona'; readonly persona: string } | { readonly kind: 'mode'; readonly mode: ConversationMode } | { readonly kind: 'effort'; readonly effort: Effort | null };

export interface SproutEngine {
  /** A message of this conversation waits: lets in every turn this copy can run, in the line's order. */
  wake(conversationId: string): Promise<void>;
  /** Hands a stop, an answer, or a change to the copy that runs the conversation. */
  control(conversationId: string, c: Control): Promise<void>;
  /** Listens for work and control, and beats its leases. */
  start(): Promise<void>;
  /** Lets no more turns in, gives the running ones a while to finish, then hands the rest to another copy and lets every session go. */
  stop(): Promise<void>;
  /** Sessions this copy holds. */
  size(): number;
  /** What this copy holds, for the gauges. */
  load(): EngineLoad;
}

export interface EngineOptions {
  readonly start?: StartSession;
  readonly runner?: string;
  /** Sessions this copy holds at once; the hub's setting when absent. */
  readonly slots?: number;
  /** How long a stopping copy lets its running turns finish before it hands them over; the hub's setting when absent. */
  readonly drainMs?: number;
}

/** The engine as a web copy holds it. Keeping a message already woke the engine copies, so a wake here does nothing. */
export function engineFront(ctx: AppContext): SproutEngine {
  return {
    wake: async () => undefined,
    control: (id, c) => ctx.db.notify(SPROUT_CONTROL_CHANNEL, JSON.stringify({ id, c })),
    start: async () => undefined,
    stop: async () => undefined,
    size: () => 0,
    load: () => ({ working: 0, warm: 0, slots: 0 }),
  };
}

export function createSproutEngine(ctx: AppContext, opts: EngineOptions = {}): SproutEngine {
  const runner = opts.runner ?? `${hostname()}:${process.pid}:${randomId().slice(0, 8)}`;
  const start = opts.start ?? claudeSession(ctx);
  const slots = opts.slots ?? ctx.config.SPROUT_SLOTS;
  const perPerson = ctx.config.SPROUT_PERSON_SESSIONS;
  const runs = new Map<string, ConversationRun>();
  /** Conversations whose turn was let in here and has not ended. */
  const turns = new Set<string>();
  /** When each session here last ended a turn: the one that has rested longest is let go first. */
  const rested = new Map<string, number>();
  const log = ctx.log.child({ surface: 'sprout', runner });
  let beat: ReturnType<typeof setInterval> | undefined;
  let tidied = 0;
  let tell: ReturnType<typeof setTimeout> | undefined;
  let filling: Promise<void> | undefined;
  let again = false;
  let stopped = false;
  const unlisten: (() => Promise<void>)[] = [];
  const drainMs = opts.drainMs ?? ctx.config.SPROUT_DRAIN_SECONDS * 1000;
  /** What is being given back now: a stopping copy waits for it, so another copy hears at once. */
  const releasing = new Set<Promise<void>>();

  /** Gives something back, then tells every copy a slot or a turn came free. */
  const freed = (id: string, release: () => Promise<void>): void => {
    const done = (async () => {
      await release();
      await ctx.db.notify(SPROUT_WORK_CHANNEL, id);
    })().catch((err: unknown) => log.error('sprout.release.failed', { conversationId: id, error: err }));
    releasing.add(done);
    void done.finally(() => releasing.delete(done));
  };

  const closed = (id: string): void => {
    runs.delete(id);
    turns.delete(id);
    rested.delete(id);
    freed(id, () => releaseLease(ctx.db, id, runner));
  };

  const ended = (id: string): void => {
    turns.delete(id);
    rested.set(id, performance.now());
    freed(id, async () => {
      await endTurnMark(ctx.db, id, runner);
      void fill();
    });
  };

  const open = async (id: string): Promise<ConversationRun | undefined> => {
    const row = await conversationById(ctx.db, id);
    const p = row ? await sproutPrincipal(ctx.db, row.user_id, id) : undefined;
    if (!row || !p) return undefined;
    const who = await maybe<{ name: string; email: string | null; admin: boolean }>(ctx.db, "select coalesce(display_name, subject) as name, email, system_role = 'platform' as admin from users where id = $1", [row.user_id]);
    // Read as the session opens: a new session follows what the person wrote since, and an open one keeps what it began with.
    const prefs = await readPrefs(ctx.db, row.user_id);
    const run = new ConversationRun(
      {
        ctx,
        door: (held) => conversationTools(ctx, p, id, held),
        person: async (persona) => ({ name: who?.name ?? 'a person', email: who?.email ?? undefined, admin: who?.admin ?? false, standing: (await readPrefs(ctx.db, row.user_id))['sprout.instructions'], layers: await sessionLayers(ctx, p, persona), chief: row.day !== null ? await chiefOfStaff(ctx, p, id) : undefined }),
        // A command the hub sends goes as it is: Claude Code reads a slash command only at the start.
        words: (text, from) => text === COMPACT ? text : withPlace(text, new Date(), zoneOf(prefs['time.zone'], ctx.config.TIME_ZONE, from.zone), from.page),
        start,
        runner,
        idleMs: ctx.config.SPROUT_IDLE_SECONDS * 1000,
        allow: async (card) => {
          if (!sproutConfigured(ctx.config)) return { refused: 'Sprout is not set up on this hub: it has no model credential.' };
          const a = await allowance(ctx.db, ctx.config, row.org_id, row.user_id);
          const no = refusal(a);
          if (no) return { refused: no.message };
          // A turn never spends more than its person, or the organization, has left.
          const room = left(a);
          // A turn sent to the background takes its card's budget in place of every turn's own (ORC-0071 point 6).
          const caps = await hubPolicy(ctx, row.org_id);
          const cap = card ? card.usd : caps.SPROUT_TURN_USD;
          return { steps: card ? card.steps : caps.SPROUT_TURN_STEPS, ...(room < cap ? { usd: room, from: 'allowance' as const } : { usd: cap, from: 'cost' as const }) };
        },
        closed,
        ended,
      },
      // One begun before the hub named a model for it takes the hub's model now, not Claude Code's own default.
      row.model || row.template ? row : { ...row, model: (await pickModel(ctx, { orgId: row.org_id, userId: row.user_id })).model },
    );
    runs.set(id, run);
    log.info('sprout.run.open', { conversationId: id, userId: row.user_id, sessions: runs.size, slots });
    return run;
  };

  const warm = (): string[] => [...runs.keys()].filter((id) => !turns.has(id));

  /** Lets in every turn this copy can run now, one at a time, in the line's order. */
  const fillOnce = async (): Promise<void> => {
    while (!stopped) {
      const id = await claimTurn(ctx.db, { runner, leaseMs: LEASE_MS, perPerson, room: runs.size < slots || warm().length > 0 });
      if (!id) return;
      turns.add(id);
      let run = runs.get(id);
      if (!run) {
        // Every slot holds a session: the warm one that has rested longest gives up its slot.
        const idle = runs.size >= slots ? warm().sort((a, b) => (rested.get(a) ?? 0) - (rested.get(b) ?? 0))[0] : undefined;
        if (idle) {
          log.info('sprout.session.evicted', { conversationId: idle, for: id });
          await runs.get(idle)?.close();
        }
        const room = runs.size < slots;
        run = room ? await open(id) : undefined;
        if (!run) {
          // With a slot free, only a person who is gone or switched off cannot run: what waits for them is dropped, so it never holds the line.
          if (room) await dropWaiting(ctx.db, id);
          turns.delete(id);
          await releaseLease(ctx.db, id, runner);
          continue;
        }
      }
      void ctx.load.loop('sprout turn', () => run.pump(), { apart: true }).then(
        (took) => {
          if (!took) ended(id);
        },
        (err: unknown) => {
          log.error('sprout.pump.failed', { conversationId: id, error: err });
          ended(id);
        },
      );
    }
  };

  /** In a moment, tells the conversations still in line that they wait. A message too new to be told then is asked about again. */
  function tellSoon(): void {
    if (stopped) return;
    tell ??= setTimeout(() => {
      tell = undefined;
      void ctx.load.loop('sprout tell', () => tellWaiting(ctx.db, perPerson)).then(
        (t) => {
          if (t.soon > 0) tellSoon();
        },
        (err: unknown) => log.error('sprout.tell.failed', { error: err }),
      );
    }, TELL_MS);
  }

  /** One pass at a time; a wake during a pass runs one more after it. */
  function fill(): Promise<void> {
    if (filling) {
      again = true;
      return filling;
    }
    filling = (async () => {
      try {
        do {
          again = false;
          await ctx.load.loop('sprout line', fillOnce);
        } while (again && !stopped);
      } finally {
        filling = undefined;
        tellSoon();
      }
    })();
    return filling;
  }

  const apply = async (run: ConversationRun, c: Control): Promise<void> => {
    if (c.kind === 'stop') await (c.force ? run.forceStop() : run.stop(c.unless));
    else if (c.kind === 'answer') run.answer(c.ask, c.answer);
    else await run.apply(c.kind === 'model' ? { model: c.model } : c.kind === 'mode' ? { mode: c.mode } : c.kind === 'persona' ? { persona: c.persona } : { effort: c.effort });
  };

  const engine: SproutEngine = {
    wake: () => fill(),
    async control(id, c) {
      const run = runs.get(id);
      if (run) await apply(run, c);
      else await ctx.db.notify(SPROUT_CONTROL_CHANNEL, JSON.stringify({ id, c }));
    },
    async start() {
      unlisten.push(await ctx.db.listen(SPROUT_WORK_CHANNEL, () => void fill().catch((err: unknown) => log.error('sprout.wake.failed', { error: err }))));
      unlisten.push(
        await ctx.db.listen(SPROUT_CONTROL_CHANNEL, (payload) => {
          const { id, c } = JSON.parse(payload) as { id: string; c: Control };
          const run = runs.get(id);
          if (run) void apply(run, c).catch((err: unknown) => log.error('sprout.control.failed', { conversationId: id, error: err }));
        }),
      );
      beat = setInterval(() => {
        void ctx.load.loop('sprout beat', async () => {
          for (const lost of await renewLeases(ctx.db, runner, [...runs.keys()], LEASE_MS)) {
            // Another copy runs it now: this one lets its session go and writes nothing more.
            log.warn('sprout.lease.lost', { conversationId: lost });
            runs.get(lost)?.abandon();
          }
          // A conversation gone quiet is compacted while its cache still lives (VAN-5042 point 8).
          for (const id of await compactQuiet(ctx.db, ctx.config.SPROUT_CACHE)) log.info('sprout.quiet.compact', { conversationId: id });
          // Finished and quiet conversations leave their people's lists (VAN-5087).
          if (Date.now() - tidied >= TIDY_MS) {
            tidied = Date.now();
            const done = await tidyConversations(ctx.db);
            await forgetAttachments(ctx.blob, done.removed);
            if (done.settled.length || done.removed.length || done.hidden.length) log.info('sprout.tidy', { settled: done.settled.length, removed: done.removed.length, hidden: done.hidden.length });
          }
          // What a copy that died left behind is in the line again once its lease runs out.
          await fill();
        }).catch((err: unknown) => log.error('sprout.beat.failed', { error: err }));
      }, BEAT_MS);
      // The alert on turns cut short reads this counter, so it has a series from the start, at zero, and not only once one is cut.
      ctx.metrics.sproutCut.add(0);
      log.info('sprout.engine.start', { configured: sproutConfigured(ctx.config), slots, perPerson });
      await fill();
    },
    async stop() {
      if (stopped) return;
      // No more turns are let in here. The leases keep beating while the running turns end.
      stopped = true;
      clearTimeout(tell);
      await filling?.catch(() => undefined);
      const working = [...runs.values()].filter((r) => r.working).length;
      log.info('sprout.engine.drain', { working, sessions: runs.size, drainSeconds: drainMs / 1000 });
      const leaving = new Set<Promise<void>>();
      const deadline = Date.now() + drainMs;
      let handed = 0;
      while (runs.size > 0) {
        const late = Date.now() >= deadline;
        // What still runs when the time is up is handed over: it stops here, and another copy goes on with it.
        if (late) handed = [...runs.values()].filter((r) => r.working).length;
        // A session at rest goes at once. So does a turn that waits on its person: it would not end in time.
        for (const r of runs.values()) if (late || !r.working || r.asking) leaving.add(r.handOver());
        if (late) break;
        await Bun.sleep(50);
      }
      await Promise.all(leaving);
      clearInterval(beat);
      await Promise.all([...releasing]);
      await Promise.all(unlisten.splice(0).map((u) => u().catch(() => undefined)));
      log.info('sprout.engine.stop', { working, handed });
    },
    size: () => runs.size,
    load: () => ({ working: turns.size, warm: warm().length, slots }),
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
    // Each session writes its skills afresh, in its own home, which goes when it closes.
    const plugins = await writePlugins(join(home, 'plugins'), o.door.skills ?? []);
    const q = query({
      prompt: input,
      options: {
        ...(o.model ? { model: o.model } : {}),
        ...(o.effort ? { effort: o.effort } : {}),
        ...(o.resume ? { resume: o.resume } : {}),
        ...(o.resume && o.from?.point ? { resumeSessionAt: o.from.point, ...(o.from.fork ? { forkSession: true } : {}) } : {}),
        tools: [...SPROUT_TOOLS, ...(o.door.web ? WEB_TOOLS : [])],
        mcpServers: Object.fromEntries(Object.entries(o.door.servers).map(([name, instance]) => [name, { type: 'sdk' as const, name, instance }])),
        strictMcpConfig: true,
        settingSources: [],
        // The ceiling a conversation is compacted at, whatever window the model has (VAN-5042 point 8).
        // Skills and commands only: a plugin's tool servers are never read, a skill's inline shell never runs, and Claude Code's own coding skills stay out.
        plugins,
        settings: { autoCompactWindow: COMPACT_AT, disableSkillShellExecution: true, disableBundledSkills: true },
        systemPrompt: [sproutInstructions({ ...o.person, web: o.door.web !== undefined }, o.door.outside), skillsNote(o.door.skills ?? []), o.door.web?.note].filter(Boolean).join('\n\n'),
        cwd,
        env: processEnv(home, credentialEnv(ctx.config, key), process.env, ctx.config.SPROUT_CACHE),
        sessionStore: store,
        includePartialMessages: true,
        // Claude Code's guess at the person's next message, offered as ghost text in the box.
        promptSuggestions: true,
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
      setEffort: (effort) => q.applyFlagSettings({ effortLevel: effort }),
      setPermissionMode: (mode) => q.setPermissionMode(mode),
      close: () => {
        q.close();
        void rm(home, { recursive: true, force: true });
      },
    };
    return session;
  };
}
