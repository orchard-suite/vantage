/**
 * Submitting a week (VAN-3096). A person submits a week to the endpoint
 * the organization configures, in Vantage's own versioned schema
 * (`schema-v1.json`), and never to a vendor's system. Until an admin sets
 * the endpoint and turns submission on, nothing is sent. The endpoint
 * answers accepted or rejected with a reason, and later says approved or
 * rejected through the submission's callback. Each answer is appended,
 * so the timesheet shows every state the week went through. A week that
 * waits or was accepted or approved takes no more time until it is
 * rejected.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { hmac, newToken, randomId, sha256, timingSafeEqual } from '../crypto.ts';
import { secretResolver } from '../secrets.ts';
import { clockOf } from '../day.ts';
import { timeSetting } from './settings.ts';
import { addDays, sheetOf, weekDays, weekOf, type Sheet } from './sheet.ts';

/** The version of the submission schema this hub sends. A new version is sent beside, never in place of, an old one. */
export const SUBMISSION_VERSION = 1;

/** Where a week stands: open until submitted, then what the endpoint said. */
export const SUBMISSION_STATES = ['submitted', 'accepted', 'rejected', 'approved'] as const;
export type SubmissionState = (typeof SUBMISSION_STATES)[number];

/** The states that hold a week: it waits on the time system, or the time system took it. */
const HELD: readonly string[] = ['submitted', 'accepted', 'approved'];

export interface SubmissionEvent {
  readonly status: SubmissionState;
  readonly reason: string | null;
  readonly at: string;
}

export interface Submission {
  readonly id: string;
  readonly status: SubmissionState;
  readonly reason: string | null;
  readonly ref: string | null;
  readonly at: string;
  /** Every state the newest submission went through, oldest first. */
  readonly history: readonly SubmissionEvent[];
}

/** The newest submission of a person's week, with its states. */
export async function submissionOf(db: Db, orgId: string, userId: string, week: string): Promise<Submission | undefined> {
  const s = await maybe<{ id: string; ref: string | null }>(db, "select id, ref from time_submissions where org_id = $1 and user_id = $2 and week = $3::date order by submitted_at desc limit 1", [orgId, userId, week]);
  if (!s) return undefined;
  const events = await db.query<{ status: SubmissionState; reason: string | null; at: Date }>('select status, reason, at from time_submission_events where submission_id = $1 order by position', [s.id]);
  const last = events[events.length - 1]!;
  return { id: s.id, status: last.status, reason: last.reason, ref: s.ref, at: new Date(last.at).toISOString(), history: events.map((e) => ({ status: e.status, reason: e.reason, at: new Date(e.at).toISOString() })) };
}

/** The header lines a week's text carries for its submission. */
export function statusLines(sub: Submission | undefined): Record<string, unknown> {
  if (!sub) return { status: 'open' };
  return { status: sub.status, ...(sub.reason ? { reason: sub.reason } : {}), ...(sub.ref ? { ref: sub.ref } : {}), history: sub.history.map((h) => `${clockOf(h.at)} ${h.status}${h.reason ? `: ${h.reason}` : ''}`) };
}

/** Refuses time on the days of a week that waits on the time system or that it took. */
export async function guardOpen(ctx: AppContext, p: Principal, days: readonly string[]): Promise<void> {
  for (const week of new Set(days.map(weekOf))) {
    const sub = await submissionOf(ctx.db, p.orgId, p.userId, week);
    if (sub && HELD.includes(sub.status)) throw forbidden(`the week of ${week} is ${sub.status}; its time changes again only if the time system rejects it`);
  }
}

/** The body Vantage posts: schema version 1 (schema-v1.json). */
export function submissionBody(s: Sheet, input: { readonly id: string; readonly week: string; readonly email: string; readonly at: string; readonly callback: string; readonly token: string; readonly schema: string }): Record<string, unknown> {
  const rows = s.rows
    .filter((r) => r.total > 0)
    .map((r) => {
      const l = r.line!;
      const notes = [...new Set(r.entries.flatMap((e) => (e.note ? [`${e.day} ${e.item ?? e.category}: ${e.note}`] : [])))];
      return {
        project: l.project,
        ...(l.task ? { task: l.task } : {}),
        ...(l.code ? { code: l.code } : {}),
        ...(l['project-id'] ? { project_id: l['project-id'] } : {}),
        ...(l['service-item'] ? { service_item: l['service-item'] } : {}),
        ...(r.scope ? { program: r.scope } : {}),
        ...(r.category ? { category: r.category } : {}),
        hours: Object.fromEntries(s.days.flatMap((d, i) => (r.hours[i] ? [[d, r.hours[i]!]] : []))),
        total: r.total,
        ...(notes.length ? { notes } : {}),
      };
    });
  return { schema: input.schema, version: SUBMISSION_VERSION, id: input.id, person: { email: input.email }, week: { start: input.week, end: addDays(input.week, 6) }, submitted_at: input.at, rows, total: s.total, callback: { url: input.callback, token: input.token } };
}

const ANSWER_MAX = 500;

/** What the endpoint answered, read loosely: a status it may give now, and a reason. */
function answerOf(raw: unknown): { status: 'accepted' | 'rejected'; reason: string | null; ref: string | null } {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const status = o['status'] === 'rejected' ? 'rejected' : o['status'] === 'accepted' ? 'accepted' : undefined;
  if (!status) throw new HttpError(502, 'the endpoint answered without status: accepted or rejected; nothing changed');
  const reason = typeof o['reason'] === 'string' && o['reason'].trim() ? o['reason'].trim().slice(0, ANSWER_MAX) : null;
  const ref = typeof o['ref'] === 'string' && o['ref'].trim() ? o['ref'].trim().slice(0, 200) : null;
  return { status, reason, ref };
}

/**
 * Submits the caller's week: posts it to the organization's endpoint and
 * keeps what it answered. Answers one line.
 */
export async function submitWeek(ctx: AppContext, p: Principal, week: string, wants: string): Promise<string> {
  if (wants !== 'submitted') throw badRequest(`status: ${wants} is the time system's to set; a person sets status: submitted, and the endpoint answers the rest`);
  if (p.viewAs) throw forbidden('viewing as someone only reads');
  const setting = (await timeSetting(ctx.db, p.orgId)).submit;
  if (!setting.on || !setting.endpoint) throw forbidden('submission is off for this organization; an admin sets submit: { on: true, endpoint } at time (guide#time-and-timesheets). Nothing was sent');
  const before = await submissionOf(ctx.db, p.orgId, p.userId, week);
  if (before && HELD.includes(before.status)) throw badRequest(`the week of ${week} is already ${before.status}; it is submitted again only after the time system rejects it`);
  const sheet = await sheetOf(ctx, p, p.userId, weekDays(week));
  if (!sheet.total) throw badRequest(`the week of ${week} has no time to submit`);
  const loose = sheet.rows.filter((r) => r.total > 0 && !r.line);
  if (loose.length) throw badRequest(`these hours have no charge line: ${loose.flatMap((r) => r.entries.map((e) => `${e.item ?? e.category} on ${e.day}`)).join(', ')}; ask a steward to name one at time, or log them against a program that has one, then submit`);
  const unpicked = sheet.rows.filter((r) => r.total > 0 && r.pick);
  if (unpicked.length) throw badRequest(`pick a charge line for ${unpicked.map((r) => r.entries.map((e) => e.item ?? e.category).join(', ')).join('; ')}: more than one fits (${unpicked[0]!.pick!.join(', ')}); set line: on each entry`);
  const email = (await maybe<{ email: string | null }>(ctx.db, 'select email from users where id = $1', [p.userId]))?.email;
  if (!email) throw badRequest('a submission names the person by their email, and you have none on file');
  const id = randomId();
  const token = newToken('vts');
  const at = new Date().toISOString();
  const base = ctx.config.PUBLIC_URL;
  const body = JSON.stringify(submissionBody(sheet, { id, week, email, at, callback: `${base}/api/v1/time/submissions/${id}/status`, token, schema: `${base}/api/v1/time/schema/${SUBMISSION_VERSION}` }));
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-vantage-schema': `time-submission/${SUBMISSION_VERSION}` };
  if (setting.secret) headers['x-vantage-signature'] = `sha256=${await hmac(await secretResolver(ctx.db, ctx.config.SECRETS_KEY, p.orgId, ctx.log)(setting.secret), body)}`;
  let answer: ReturnType<typeof answerOf>;
  try {
    const r = await ctx.fetch(setting.endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new HttpError(502, `the endpoint answered ${r.status}; nothing changed, so submit again when it is back`);
    answer = answerOf(await r.json().catch(() => undefined));
  } catch (err) {
    ctx.log.warn('time.submit.failed', { org: p.orgId, week, error: (err as Error).message });
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, `the endpoint could not be reached (${(err as Error).message}); nothing changed, so submit again when it is back`);
  }
  // What was sent is kept, all but the callback token, which is kept only as its hash.
  await ctx.db.transaction(async (tx) => {
    await tx.query('insert into time_submissions (id, org_id, user_id, week, version, body, token_hash, ref, submitted_by, agent_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [id, p.orgId, p.userId, week, SUBMISSION_VERSION, body.replace(token, '(sent)'), await sha256(token), answer.ref, p.userId, p.agent?.id ?? null]);
    await tx.query("insert into time_submission_events (submission_id, status, reason, by) values ($1, 'submitted', null, 'person')", [id]);
    await tx.query("insert into time_submission_events (submission_id, status, reason, by) values ($1, $2, $3, 'endpoint')", [id, answer.status, answer.reason]);
  });
  ctx.log.info('time.submit', { org: p.orgId, week, status: answer.status });
  return answer.status === 'accepted' ? `submitted the week of ${week}: the time system accepted it` : `submitted the week of ${week}: the time system rejected it${answer.reason ? `: ${answer.reason}` : ''}`;
}

/**
 * The time system's later word on a submission, through its callback:
 * approved or rejected, with a reason. The submission's own token is the
 * only key it takes.
 */
export async function answerSubmission(ctx: AppContext, id: string, token: string, raw: unknown): Promise<SubmissionState> {
  const row = await maybe<{ token_hash: string }>(ctx.db, 'select token_hash from time_submissions where id = $1', [id]);
  if (!row || !timingSafeEqual(row.token_hash, await sha256(token))) throw new HttpError(404, 'no such submission for that token');
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const status = o['status'];
  if (status !== 'approved' && status !== 'rejected' && status !== 'accepted') throw badRequest('status is approved, rejected, or accepted');
  const reason = typeof o['reason'] === 'string' && o['reason'].trim() ? o['reason'].trim().slice(0, ANSWER_MAX) : null;
  if (status === 'rejected' && !reason) throw badRequest('a rejection carries its reason, so the person knows what to change');
  await ctx.db.query("insert into time_submission_events (submission_id, status, reason, by) values ($1, $2, $3, 'endpoint')", [id, status, reason]);
  ctx.log.info('time.submit.answered', { submission: id, status });
  return status;
}
