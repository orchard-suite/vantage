/**
 * When the Desk's morning read runs (VAN-5042 point 13), inside a copy that
 * runs Sprout: every few minutes it finds each person whose Desk is read
 * and whose own morning has come, claims their day, and reads it. A claim
 * is one row a day per person, so two copies never read one Desk twice; a
 * read the machinery stopped, or a copy that died holding one, is taken
 * again after a while. The call is Sprout's own model on the hub's one
 * credential, with no tools and one turn.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { AppContext } from '../context.ts';
import { currentKey } from '../ai-key.ts';
import { clockIn, timeZone } from '../day.ts';
import { personPrincipal } from '../models/desk.ts';
import { readPrefs } from '../prefs/repo.ts';
import type { Counted } from '../revise/prices.ts';
import { credentialEnv, processEnv, sproutConfigured } from './credential.ts';
import { readModel } from './read-model.ts';
import { READ_OUT_TOKENS, readDeskOf, type AskImage, type ReadAnswer, type ReadAsk } from './desk-read.ts';

/** The hour of a person's own morning from which their Desk is read. */
export const READ_FROM = '06:00';
/** How often a copy looks for Desks to read. */
const EVERY_MS = 5 * 60_000;
/** How long a claim that failed, or whose copy died, waits before it is taken again. */
const RETRY_MINUTES = 30;


const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

type Said = Extract<Parameters<typeof query>[0]['prompt'], AsyncIterable<unknown>>;
const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

/** A prompt with its pictures, as the one message of the call. */
async function* shown(prompt: string, images: readonly AskImage[]): Said {
  const content = images.flatMap((i) => {
    const type = PICTURE_TYPES.find((t) => t === i.type);
    if (!type) throw new Error(`${i.label} is ${i.type}, which the model does not see`);
    return [{ type: 'text' as const, text: i.label }, { type: 'image' as const, source: { type: 'base64' as const, media_type: type, data: Buffer.from(i.bytes).toString('base64') } }];
  });
  yield { type: 'user', message: { role: 'user', content: [...content, { type: 'text', text: prompt }] }, parent_tool_use_id: null };
}

/** One call through Claude Code, with no tools and one turn, on the hub's credential. */
export function sdkAsk(ctx: Pick<AppContext, 'config'>): ReadAsk {
  return async (req) => {
    const key = await currentKey(ctx.config);
    if (!key) throw new Error('the hub has no model credential');
    const home = mkdtempSync(join(tmpdir(), 'sprout-desk-'));
    try {
      let out: ReadAnswer | undefined;
      const env = { ...processEnv(home, credentialEnv(ctx.config, key), process.env, '5m'), CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(req.maxTokens ?? READ_OUT_TOKENS) };
      // A call stopped by its caller ends its process, and says what the process said last.
      const abortController = new AbortController();
      const said: string[] = [];
      const stop = (): void => abortController.abort();
      req.signal?.addEventListener('abort', stop, { once: true });
      if (req.signal?.aborted) stop();
      const stderr = (d: string): void => {
        for (const l of d.split('\n')) if (l.trim()) said.push(l.slice(0, 300));
        said.splice(0, Math.max(0, said.length - 5));
      };
      const stopped = (): Error => new Error(`the read was stopped${said.length ? `; it last said: ${said.join(' | ')}` : ', and it said nothing'}`);
      try {
        for await (const m of query({ prompt: req.images?.length ? shown(req.prompt, req.images) : req.prompt, options: { model: req.model, tools: [], settingSources: [], maxTurns: 1, cwd: home, env, systemPrompt: req.system, abortController, stderr } })) {
          if (m.type !== 'result') continue;
          if (m.subtype !== 'success') throw new Error(`the read ended with ${m.subtype}`);
          const u = m.usage as Record<string, unknown>;
          const usage: Counted = { input: num(u['input_tokens']), output: num(u['output_tokens']), cacheRead: num(u['cache_read_input_tokens']), cacheWrite: num(u['cache_creation_input_tokens']) };
          out = { text: m.result, model: Object.keys(m.modelUsage ?? {})[0] ?? req.model, usage };
        }
      } catch (e) {
        throw abortController.signal.aborted ? stopped() : e;
      } finally {
        req.signal?.removeEventListener('abort', stop);
      }
      if (!out) throw abortController.signal.aborted ? stopped() : new Error('the read gave no answer');
      return out;
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  };
}

/** The people whose Desk is read, in organizations whose admin turned the read on. */
async function readers(ctx: AppContext): Promise<{ userId: string; orgId: string }[]> {
  return ctx.db.query<{ userId: string; orgId: string }>(
    `select u.id as "userId", u.org_id as "orgId" from person_prefs p
       join users u on u.id = p.user_id and u.disabled_at is null
       join orgs o on o.id = u.org_id
      where p.name = 'sprout.desk-read' and p.value = 'true'::jsonb and coalesce((o.settings #>> '{sprout,desk_read,on}')::boolean, false)`,
  );
}

/** The person's own day and clock now, in the zone they read times in; the hub's where it is theirs or their device's. */
async function personClock(ctx: AppContext, userId: string, at: Date): Promise<{ day: string; clock: string }> {
  const z = (await readPrefs(ctx.db, userId))['time.zone'];
  return clockIn(z === 'hub' || z === 'device' ? timeZone() : z, at);
}

/** Claims a person's day: answers true when this copy is to read it. */
export async function claimDay(ctx: AppContext, orgId: string, userId: string, day: string): Promise<boolean> {
  const rows = await ctx.db.query(
    `insert into sprout_desk_reads (org_id, user_id, day) values ($1, $2, $3)
     on conflict (user_id, day) do update set started_at = now(), ended_at = null, outcome = null, note = null
       where (sprout_desk_reads.outcome = 'failed' or sprout_desk_reads.outcome is null) and sprout_desk_reads.started_at < now() - ($4 || ' minutes')::interval
     returning user_id`,
    [orgId, userId, day, String(RETRY_MINUTES)],
  );
  return rows.length > 0;
}

/** Reads each Desk whose morning has come and that no copy read today. Answers how many it read. */
export async function readMornings(ctx: AppContext, ask: ReadAsk, at = new Date()): Promise<number> {
  let n = 0;
  for (const r of await readers(ctx)) {
    const { day, clock } = await personClock(ctx, r.userId, at);
    if (clock < READ_FROM || !(await claimDay(ctx, r.orgId, r.userId, day))) continue;
    const p = await personPrincipal(ctx.db, r.userId);
    if (!p) continue;
    try {
      await readDeskOf(ctx, p, day, { ask, model: readModel(ctx.config.AI_MODEL) });
      n++;
    } catch (err) {
      await ctx.db.query("update sprout_desk_reads set ended_at = now(), outcome = 'failed', note = $3 where user_id = $1 and day = $2", [r.userId, day, err instanceof Error ? err.message.slice(0, 300) : 'the read failed']);
      ctx.log.warn('sprout.desk.read.failed', { userId: r.userId, day, error: err });
    }
  }
  return n;
}

export interface DeskReads {
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** The morning reads, in a copy that runs Sprout. */
export function deskReads(ctx: AppContext, ask: ReadAsk = sdkAsk(ctx)): DeskReads {
  let timer: ReturnType<typeof setInterval> | undefined;
  let busy: Promise<unknown> | undefined;
  const pass = (): void => {
    if (busy || !sproutConfigured(ctx.config)) return;
    busy = ctx.load
      .loop('morning reads', () => readMornings(ctx, ask), { apart: true })
      .catch((err: unknown) => ctx.log.error('sprout.desk.reads.failed', { error: err }))
      .finally(() => (busy = undefined));
  };
  return {
    async start() {
      pass();
      timer = setInterval(pass, EVERY_MS);
    },
    async stop() {
      if (timer) clearInterval(timer);
      await busy;
    },
  };
}
