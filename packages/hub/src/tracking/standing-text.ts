/**
 * Standing delegations as text (VAN-2010): the list at `delegations`, one
 * at `delegations/<n>` with what its agent did under it at
 * `delegations/<n>#acts`, and the text a write grants one from. A patch of
 * its header to `state: revoked` revokes it; its other terms stay as
 * granted, and a new grant changes them.
 */
import { personLabels } from '../auth/people.ts';
import { parse } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { agentLabels } from '../auth/agents.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { clockOf } from '../day.ts';
import { eventLine } from './read.ts';
import type { EventData } from './state.ts';
import { DELEGATIONS, standingByNumber, standingsFor, standingState, type Standing } from './standing.ts';
import { grantStanding, revokeStanding, type GrantInput } from './standing-write.ts';
import { inService } from '../in-service.ts';
import { eventOf, keyed } from '../models/event-keys.ts';
import { can } from '../roles.ts';

const labels = async (db: Db, ids: readonly string[]): Promise<Map<string, string>> => personLabels(db, ids);

/** What a delegation covers, in words: a scope and those under it, or a kind by prefix. */
async function overText(db: Db, s: Standing): Promise<string> {
  if ('scope' in s.over) return `scope: ${s.over.scope}`;
  const k = (await db.query<{ address: string }>('select address from item_kinds where id = $1', [s.over.kindId]))[0];
  return `kind: ${k?.address ?? 'a deleted kind'}`;
}

/** Each delegation in one line, for a list. */
export async function standingLines(db: Db, rows: readonly Standing[]): Promise<string[]> {
  const people = await labels(db, rows.flatMap((s) => [s.grantedBy, s.agentUser]));
  const agents = await agentLabels(db, rows.map((s) => s.agentId));
  const out: string[] = [];
  for (const s of rows) out.push(`${DELEGATIONS}/${s.number}  ${standingState(s)}  ${agents.get(s.agentId) ?? 'an agent'} for ${people.get(s.agentUser) ?? 'a person'}  ${await overText(db, s)}  policy ${s.policy.join(', ')}  ends ${s.ends}  from ${people.get(s.grantedBy) ?? 'a person'}`);
  return out;
}

/** The delegations the caller may read, newest first. */
export async function standingsOutline(ctx: AppContext, p: Principal): Promise<string[]> {
  const { rows, total } = await standingsFor(ctx.db, p.orgId, p.userId, can(p, 'people', 'read'));
  if (!total) return ['no standing delegations you granted or that your agents hold; a vantage_write to delegations grants one (guide#delegations-and-proposals)'];
  return [`${total} standing delegation${total === 1 ? '' : 's'} you granted or your agents hold, newest first:`, ...(await standingLines(ctx.db, rows))];
}

/** The delegation's number, or a refusal when the caller may not read it: they granted it, it is their agent's, or they are an admin. */
async function readable(ctx: AppContext, p: Principal, n: number): Promise<Standing> {
  const s = await standingByNumber(ctx.db, p.orgId, n);
  if (!s || !(can(p, 'people', 'read') || s.grantedBy === p.userId || s.agentUser === p.userId)) throw new HttpError(404, `no ${DELEGATIONS}/${n} that you may read; vantage_outline ${DELEGATIONS} lists yours`);
  return s;
}

const ACTS_PAGE = 20;

/** One delegation as text: its header, its note, and how many acts were made under it. */
export async function readStanding(ctx: AppContext, p: Principal, n: number): Promise<{ text: string; standing: Standing }> {
  const s = await readable(ctx, p, n);
  const people = await labels(ctx.db, [s.grantedBy, s.agentUser, ...(s.revokedBy ? [s.revokedBy] : [])]);
  const agent = (await agentLabels(ctx.db, [s.agentId])).get(s.agentId) ?? 'an agent';
  const acts = Number((await ctx.db.query<{ n: number }>(`select count(*)::int as n from ${keyed('$1', "'delegation:' || $2::text")} k`, [p.orgId, s.id]))[0]?.n ?? 0);
  const head = [
    '---',
    `delegation: ${DELEGATIONS}/${s.number}`,
    `id: ${s.id}`,
    `agent: ${agent} (${s.agentId}) for ${people.get(s.agentUser) ?? 'a person'}`,
    `granted_by: ${people.get(s.grantedBy) ?? 'a person'}`,
    `granted: ${clockOf(s.grantedAt)}`,
    await overText(ctx.db, s),
    `policy: [${s.policy.join(', ')}]`,
    `quiet: ${s.quietDays}`,
    `ends: ${s.ends}`,
    `state: ${standingState(s) === 'in force' ? 'granted' : standingState(s)}`,
    ...(s.revokedAt ? [`revoked: ${clockOf(s.revokedAt)} by ${people.get(s.revokedBy ?? '') ?? 'a person'}`] : []),
    '---',
  ];
  const tail = acts ? `${acts} event${acts === 1 ? '' : 's'} made under it; vantage_read ${DELEGATIONS}/${s.number}#acts lists them, newest first.` : 'Nothing has been done under it yet.';
  return { text: [...head, '', ...(s.note ? [s.note, ''] : []), tail].join('\n'), standing: s };
}

/** What the agent did under a delegation, newest first, a page at a time. */
export async function standingActs(ctx: AppContext, p: Principal, n: number, before?: number): Promise<string[]> {
  const s = await readable(ctx, p, n);
  const rows = await ctx.db.query<{ position: string; key: string; type: EventData['type']; at: Date; actor_id: string | null; agent_id: string | null; data: EventData }>(
    `select e.position, i.key, e.type, e.at, e.actor_id, e.agent_id, e.data from ${keyed('$1', "'delegation:' || $2::text")} k ${eventOf('k', 'e')} join items i on i.id = e.item_id
      where ${inService('i.workspace_id')}${before ? ' and k.position < $3' : ''} order by k.position desc limit ${ACTS_PAGE}`,
    before ? [p.orgId, s.id, before] : [p.orgId, s.id],
  );
  if (!rows.length) return [`nothing done under ${DELEGATIONS}/${n}${before ? ' before that' : ''}`];
  const people = await labels(ctx.db, rows.flatMap((r) => (r.actor_id ? [r.actor_id] : [])));
  const agents = await agentLabels(ctx.db, rows.map((r) => r.agent_id));
  const lines = rows.map((r) => `${r.key}  ${eventLine({ type: r.type, data: r.data, actor: r.actor_id ? (people.get(r.actor_id) ?? 'a person') : null, ...(r.agent_id ? { agent: agents.get(r.agent_id) ?? 'an agent' } : {}), at: new Date(r.at).toISOString() })}`);
  if (rows.length === ACTS_PAGE) lines.push(`more: the events before position ${rows[rows.length - 1]!.position}, through GET /api/v1/delegations/${n}/acts?before=${rows[rows.length - 1]!.position}`);
  return lines;
}

function header(text: string): { head: Record<string, unknown>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^﻿/, ''));
  if (!m) throw badRequest('a delegation is a header between two --- lines (agent, scope or kind, policy, ends), then an optional note (guide#delegations-and-proposals)');
  let raw: unknown;
  try {
    raw = parse(m[1]!) ?? {};
  } catch (err) {
    throw badRequest(`the delegation's header does not parse: ${(err as Error).message}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw badRequest("the delegation's header is a map of fields");
  return { head: raw as Record<string, unknown>, body: m[2]!.trim() };
}

const day = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').trim());

/** The grant a write's text asks for. */
export function grantOfText(text: string): GrantInput {
  const { head, body } = header(text);
  const policy = head['policy'];
  if (!Array.isArray(policy)) throw badRequest('policy is a list of acts: [file, link, order]');
  return {
    agent: String(head['agent'] ?? '').trim(),
    ...(head['scope'] !== undefined ? { scope: String(head['scope']).trim() } : {}),
    ...(head['kind'] !== undefined ? { kind: String(head['kind']).trim() } : {}),
    policy: policy.map((x) => String(x).trim()),
    ends: day(head['ends']),
    ...(head['quiet'] !== undefined ? { quiet: Number(head['quiet']) } : {}),
    note: body,
  };
}

/** A write to `delegations` grants one; a write to `delegations/<n>` only revokes it, by its header's state. */
export async function writeStanding(ctx: AppContext, p: Principal, n: number | undefined, text: string): Promise<{ number: number; status: 'created' | 'saved' | 'unchanged'; message: string }> {
  if (n === undefined) {
    const s = await grantStanding(ctx, p, grantOfText(text));
    return { number: s.number, status: 'created', message: `granted ${DELEGATIONS}/${s.number}: the agent may ${s.policy.join(', ')} alone until ${s.ends}, and propose the rest` };
  }
  const current = await readStanding(ctx, p, n);
  const { head } = header(text);
  const was = header(current.text).head;
  for (const k of Object.keys({ ...was, ...head })) {
    if (k === 'state') continue;
    if (JSON.stringify(was[k]) !== JSON.stringify(head[k])) throw forbidden(`${DELEGATIONS}/${n}'s ${k} stays as granted; revoke it (state: revoked) and grant a new one for other terms`);
  }
  if (head['state'] === was['state']) return { number: n, status: 'unchanged', message: `unchanged: ${DELEGATIONS}/${n}` };
  if (head['state'] !== 'revoked') throw badRequest(`state moves only to revoked; ${String(head['state'])} is the hub's to set`);
  const r = await revokeStanding(ctx, p, n);
  return { number: n, status: r.changed ? 'saved' : 'unchanged', message: r.changed ? `revoked ${DELEGATIONS}/${n}; its agent acts under it no more` : `unchanged: ${DELEGATIONS}/${n} is already revoked` };
}
