/**
 * A live session at the runtime's gate (ORC-0063 point 6, ORC-0067 point
 * 4): one person's whole set of outside tools, fixed when the session
 * opens. The hub works out the set (each personal template the
 * organization switched on, and each live template that is on in a
 * workspace the person belongs to), keeps it as a row, and tells the
 * runtime a session opened. The runtime takes that as a hint and reads the
 * row back with its own token before it answers a secret, so the row is
 * what the hub stands behind. The secret lives only in the memory of the
 * copy of the hub that runs the conversation; no table holds it.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { SEND_TIMEOUT_MS } from '../events/broker.ts';
import { forbidden, notFound } from '../http.ts';
import { secretResolver } from '../secrets.ts';
import { memberOf } from '../jobs/belongs.ts';
import { keepGrant } from '../jobs/grant.ts';
import { isOn, liveInstalls } from '../jobs/install.ts';
import { isRunner, jobRunner, type JobRunner } from '../jobs/runner.ts';
import { addressesOf } from '../jobs/view.ts';
import { hubDeclared, type HubDeclared } from './hub-tools.ts';
import { switchesFor } from './switches.ts';
import { overrides } from '../roles.ts';
import { homeOf } from '../proving/org.ts';
import { limitsIn, type AppLimits } from '../sprout/app-rules.ts';

/** One template the hub gives a person in a session. A workspace template names the install that covers them; a personal one is named alone. */
export interface LiveGrant {
  readonly template: string;
  /** The version the hub names; 0 takes the one the runtime serves. */
  readonly version: number;
  readonly install?: string;
  readonly workspace?: string;
}

/** How long a session's row says it is open when nothing ended it: as long as the runtime keeps its secret. */
export const LIVE_HOURS = 12;
/** How long an ended session's row is kept, for the questions an admin asks later. */
export const LIVE_KEPT_DAYS = 30;

/**
 * A person's whole set: their personal templates, then each live template
 * on in a workspace they belong to, once each. A workspace whose owner
 * stopped its jobs gives none, and with `apps`, the limits on their Sprout,
 * neither does an app an admin turned off there.
 */
export async function setFor(ctx: Pick<AppContext, 'db'>, orgId: string, userId: string, apps: AppLimits = {}): Promise<LiveGrant[]> {
  const personal = (await switchesFor(ctx.db, orgId, userId, apps)).map((s): LiveGrant => ({ template: s.template, version: s.version }));
  const installs = (await liveInstalls(ctx.db, orgId)).filter((i) => i.mode === 'live' && isOn(i));
  if (!installs.length) return personal;
  const mine = new Map((await memberOf(ctx.db, orgId, userId)).map((w) => [w.id, w.slug]));
  const stopped = new Set((await ctx.db.query<{ workspace_id: string }>('select workspace_id from job_holds where workspace_id = any($1::text[])', [[...mine.keys()]])).map((r) => r.workspace_id));
  const out = [...personal];
  for (const i of installs) {
    const slug = mine.get(i.workspaceId);
    if (slug === undefined || stopped.has(i.workspaceId) || apps[i.template] === 'none' || out.some((g) => g.template === i.template)) continue;
    out.push({ template: i.template, version: 0, install: i.id, workspace: slug });
  }
  return out;
}

const ToolSchema = z
  .object({
    id: z.string().min(1),
    description: z.string().optional(),
    tier: z.string().default(''),
    inputs: z.record(z.string(), z.record(z.string(), z.unknown())).nullish(),
    waits: z.boolean().optional(),
    /** The host of the product a tool that acts as the person calls; never its scopes or paths (ORC-1023 point 10). */
    product: z.string().optional(),
    /** The tool changes something outside the hub; one without it only reads. */
    changes: z.boolean().optional(),
    /** How long one call of the tool may take, in milliseconds, where the runtime says; a time it does not read is as none. */
    timeout_ms: z.number().int().positive().optional().catch(undefined),
  })
  .loose();
export type GateTool = z.output<typeof ToolSchema>;

const OpenedSchema = z
  .object({
    session: z.string().min(1),
    secret: z.string().min(16),
    until: z.string(),
    grant: z.boolean().default(false),
    tools: z.array(ToolSchema).nullish(),
    hub_tools: z.array(z.string()).nullish(),
    skipped: z.array(z.object({ template: z.string(), why: z.string() }).loose()).nullish(),
    all_risks: z.boolean().default(false),
    hub_waits: z.array(z.string()).nullish(),
    /** The largest file the gate carries as a stream, in bytes; a gate from before it could names none. */
    max_file: z.number().int().positive().nullish(),
  })
  .loose();

/** A session the runtime opened: what a conversation calls its outside tools with. */
export interface LiveOpen {
  readonly id: string;
  /** The person, by sign-in address. */
  readonly person: string;
  readonly secret: string;
  readonly gate: string;
  /** Whether the runtime holds the person's grant; without it a tool that acts as them is refused until they sign in for it. */
  readonly grant: boolean;
  readonly tools: readonly GateTool[];
  /** The session's tools whose answer is the hub's alone, `<template>.<tool>`: the hub calls them, and no agent is offered one. */
  readonly hubTools: readonly string[];
  readonly skipped: readonly { readonly template: string; readonly why: string }[];
  /** The hub's own tools that wait for the person's Send in this session (ORC-0068). */
  readonly hubWaits: readonly string[];
  /** The largest file its gate carries as a stream, in bytes; none when the gate carries a file only inside a call. */
  readonly maxFile?: number;
}

/** What a conversation got when it asked for its outside tools: a session, why there is none, or nothing to open. */
export type LiveResult = { readonly open: LiveOpen } | { readonly failed: string } | undefined;

export const eventsAt = (runner: JobRunner, path: string): string => new URL(path, runner.events).toString();

/**
 * Opens a person's live session, when the hub has a runtime with a gate
 * and the person's set holds anything. One opened for a conversation is
 * Sprout's, held to what an admin lets Sprout do; one with none is a page
 * the person reads or works in, and theirs whole. A runtime that refuses or does not
 * answer leaves the conversation its hub tools and says why.
 */
export async function openLive(ctx: AppContext, who: { readonly orgId: string; readonly userId: string; readonly conversationId?: string | undefined; readonly scheduled?: boolean }): Promise<LiveResult> {
  const runner = jobRunner(ctx.config);
  if (!runner?.gate) return undefined;
  const grants = await setFor(ctx, who.orgId, who.userId, await limitsIn(ctx.db, who.orgId, who.userId, who.conversationId));
  if (!grants.length) return undefined;
  const person = (await maybe<{ email: string | null }>(ctx.db, 'select lower(email) as email from users where id = $1 and org_id = $2', [who.userId, who.orgId]))?.email;
  if (!person) return undefined;
  const log = ctx.log.child({ task: 'live.open', user: who.userId });
  const id = `live_${ulid().toLowerCase()}`;
  await ctx.db.query('insert into live_sessions (id, org_id, user_id, conversation_id, scheduled, grants, hub) values ($1, $2, $3, $4, $5, $6, $7)', [id, who.orgId, who.userId, who.conversationId ?? null, who.scheduled === true, JSON.stringify(grants), JSON.stringify(hubDeclared())]);
  try {
    const token = await secretResolver(ctx.db, ctx.config.SECRETS_KEY, homeOf(who.orgId), log)(runner.token);
    const res = await ctx.fetch(eventsAt(runner, '/v1/live'), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ session: id, person }), signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`the runtime answered ${res.status}${res.status === 403 ? `: ${(await res.text().catch(() => '')).slice(0, 200)}` : ''}`);
    const said = OpenedSchema.parse(await res.json());
    await keepGrant(ctx.db, who.userId, said.grant ? 'held' : 'none');
    const open: LiveOpen = { id, person, secret: said.secret, gate: runner.gate, grant: said.grant, tools: said.tools ?? [], hubTools: said.hub_tools ?? [], skipped: said.skipped ?? [], hubWaits: said.all_risks ? (said.hub_waits ?? []) : [], ...(said.max_file ? { maxFile: said.max_file } : {}) };
    log.info('live.opened', { session: id, templates: grants.length, tools: open.tools.length, skipped: open.skipped.map((s) => `${s.template}: ${s.why}`), allRisks: said.all_risks, grant: said.grant });
    ctx.metrics.liveSessions.add(1, { outcome: 'opened' });
    return { open };
  } catch (err) {
    const why = (err as Error).name === 'TimeoutError' ? 'the runtime did not answer in time' : (err as Error).message;
    await ctx.db.query('update live_sessions set ended_at = now() where id = $1', [id]);
    log.warn('live.open.failed', { session: id, error: why });
    ctx.metrics.liveSessions.add(1, { outcome: 'failed' });
    return { failed: why };
  }
}

/** Ends a session: its conversation let it go. The runtime is told, and its secret stops working; a runtime that does not hear still ends it on its own clock. */
export async function endLive(ctx: AppContext, orgId: string, id: string): Promise<void> {
  await ctx.db.query('update live_sessions set ended_at = now() where id = $1 and ended_at is null', [id]);
  const runner = jobRunner(ctx.config);
  if (!runner) return;
  const log = ctx.log.child({ task: 'live.end' });
  try {
    const token = await secretResolver(ctx.db, ctx.config.SECRETS_KEY, homeOf(orgId), log)(runner.token);
    const res = await ctx.fetch(eventsAt(runner, `/v1/live/${encodeURIComponent(id)}`), { method: 'DELETE', headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
    log.info('live.ended', { session: id, status: res.status });
  } catch (err) {
    log.warn('live.end.failed', { session: id, error: (err as Error).message });
  }
}

/** Why the runtime did not take a person's answer to an act: `final` when it refused, not when it could not be reached. */
export interface ActRefusal {
  readonly why: string;
  readonly final: boolean;
}

/**
 * Tells the runtime what the person did with an act it holds, in a session
 * of theirs: Send lets the next call of exactly that act through, once;
 * Cancel drops it. Answers why the runtime did not take it, or nothing.
 */
export async function answerAct(ctx: AppContext, orgId: string, id: string, act: string, send: boolean): Promise<ActRefusal | undefined> {
  const runner = jobRunner(ctx.config);
  if (!runner) return { why: 'the hub names no runtime', final: false };
  const log = ctx.log.child({ task: 'live.act' });
  const at = `/v1/live/${encodeURIComponent(id)}/acts/${encodeURIComponent(act)}`;
  try {
    const token = await secretResolver(ctx.db, ctx.config.SECRETS_KEY, homeOf(orgId), log)(runner.token);
    const res = await ctx.fetch(eventsAt(runner, send ? `${at}/send` : at), { method: send ? 'POST' : 'DELETE', headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
    log.info('live.act.answered', { session: id, send, status: res.status });
    if (res.ok) return undefined;
    const said = res.status === 403 ? z.object({ error: z.string() }).safeParse(await res.json().catch(() => undefined)) : undefined;
    // The runtime read the answer and said no (403), or holds no such act (404): asking again changes nothing.
    return { why: said?.success ? said.data.error : `the runtime answered ${res.status}`, final: res.status === 403 || res.status === 404 };
  } catch (err) {
    const why = (err as Error).name === 'TimeoutError' ? 'the runtime did not answer in time' : (err as Error).message;
    log.warn('live.act.answer.failed', { session: id, send, error: why });
    return { why, final: false };
  }
}

/** A session as the runtime reads it back. */
export interface LiveBack {
  readonly id: string;
  readonly person: string;
  readonly open: boolean;
  readonly scheduled: boolean;
  readonly grants: readonly LiveGrant[];
  readonly hub: HubDeclared;
  /** The apps an admin holds the person's Sprout back in, for a session Sprout works in; the runtime holds each tool within them. */
  readonly apps?: AppLimits;
}

/** One session, read back. Only the runtime's own agent or a Platform admin reads one: it names a person and what they hold. */
export async function liveBack(ctx: AppContext, p: Principal, id: string): Promise<LiveBack> {
  if (!overrides(p) && !(await isRunner(ctx, p))) throw forbidden("only the runtime's own agent or a Platform admin reads a live session back");
  const r = await maybe<{ id: string; user_id: string; conversation_id: string | null; scheduled: boolean; grants: LiveGrant[]; hub: HubDeclared; opened_at: Date; ended_at: Date | null }>(ctx.db, 'select id, user_id, conversation_id, scheduled, grants, hub, opened_at, ended_at from live_sessions where org_id = $1 and id = $2', [p.orgId, id]);
  if (!r) throw notFound(`live session ${id}`);
  const person = (await addressesOf(ctx, [r.user_id])).get(r.user_id) ?? '';
  const open = r.ended_at === null && Date.now() - new Date(r.opened_at).getTime() < LIVE_HOURS * 3_600_000;
  const apps = await limitsIn(ctx.db, p.orgId, r.user_id, r.conversation_id);
  return { id: r.id, person, open, scheduled: r.scheduled, grants: r.grants, hub: r.hub, ...(Object.keys(apps).length ? { apps } : {}) };
}

/** Deletes the session rows past what the hub keeps; answers how many. */
export async function sweepLive(ctx: Pick<AppContext, 'db'>, orgId: string): Promise<number> {
  return (await ctx.db.query('delete from live_sessions where org_id = $1 and opened_at < now() - make_interval(days => $2) returning id', [orgId, LIVE_KEPT_DAYS])).length;
}
