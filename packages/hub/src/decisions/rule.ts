/**
 * Ruling on a proposed record (VAN-3069). A proposed record waits on its
 * decision makers: each name in `deciders` that is a person on the hub, by
 * email or by the name the hub shows for them, ignoring case. When no name
 * is a person, it waits on its registry's workspace owner, or on the org's
 * admins when the workspace has none. One of them accepts it or declines
 * it with a note, in one act; an agent never does. Where the estate's rule
 * for the record's kind of scope says separate (VAN-3022), nobody who
 * wrote the proposal is among the people it waits on.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { placedByIds, refOf, type PlacedRow } from './repo.ts';
import { present, recordUrl, requireDecision } from './read.ts';
import { updateDecision } from './write.ts';
import type { Decision } from './types.ts';
import { rulingRule, standardSetting } from '../standards/setting.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { normalAddress, peopleByAddress } from '../auth/people.ts';

type Ruled = Pick<PlacedRow, 'id' | 'deciders' | 'workspace_id'>;

/** A proposed record's writers: whoever wrote a revision of it while it was proposed. */
const WRITERS = `select decision_id, array_agg(distinct author_user_id) as ids from decision_revisions
  where decision_id = any($1::text[]) and snapshot->>'status' = 'proposed' and author_user_id is not null group by decision_id`;

/**
 * For each record whose scope's rule keeps who rules apart from who wrote it, the people who wrote it,
 * and the kind of scope that rule is for. A record's scope is its workspace's; one with none is the estate's.
 */
export async function writersKeptApart(db: Db, orgId: string, rows: readonly Ruled[]): Promise<Map<string, { kind: string; writers: Set<string> }>> {
  const s = await standardSetting(db, orgId);
  const out = new Map<string, { kind: string; writers: Set<string> }>();
  if (!rows.length || !Object.values(s.rulings).some((r) => r.separate)) return out;
  const kinds = new Map((await listScopes(db, orgId, (await scopeSetting(db, orgId)).source)).map((x) => [x.id, x.kind]));
  const scopes = new Map((await db.query<{ id: string; scope: string | null }>('select id, scope from workspaces where id = any($1::text[])', [[...new Set(rows.map((r) => r.workspace_id))]])).map((w) => [w.id, w.scope]));
  const apart = rows
    .map((r) => {
      const scope = scopes.get(r.workspace_id);
      return { id: r.id, kind: (scope && kinds.get(scope)) || 'estate' };
    })
    .filter((r) => rulingRule(s, r.kind).separate);
  if (!apart.length) return out;
  const writers = new Map((await db.query<{ decision_id: string; ids: string[] }>(WRITERS, [apart.map((r) => r.id)])).map((w) => [w.decision_id, new Set(w.ids)]));
  for (const r of apart) out.set(r.id, { kind: r.kind, writers: writers.get(r.id) ?? new Set() });
  return out;
}

/** The people each record waits on, by record id. */
export async function rulersOf(db: Db, orgId: string, rows: readonly Ruled[]): Promise<Map<string, string[]>> {
  const names = [...new Set(rows.flatMap((r) => r.deciders.map((d) => d.trim().toLowerCase())))];
  // A decider is named by an address of theirs (VAN-3024) or by their name.
  const byAddress = await peopleByAddress(db, orgId, names);
  const people = names.length
    ? await db.query<{ id: string; label: string }>(
        `select id, lower(coalesce(display_name, subject)) as label from users
          where org_id = $1 and disabled_at is null and (id = any($3::text[]) or lower(coalesce(display_name, subject)) = any($2::text[]))`,
        [orgId, names, [...byAddress.values()]],
      )
    : [];
  const owners = new Map(
    (await db.query<{ id: string; owner_user_id: string | null }>('select id, owner_user_id from workspaces where id = any($1::text[])', [[...new Set(rows.map((r) => r.workspace_id))]])).map((w) => [w.id, w.owner_user_id]),
  );
  const apart = await writersKeptApart(db, orgId, rows);
  let admins: string[] | undefined;
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const writers = apart.get(r.id)?.writers;
    const may = (id: string): boolean => !writers?.has(id);
    const want = new Set(r.deciders.map((d) => d.trim().toLowerCase()));
    const wantIds = new Set([...want].flatMap((d) => byAddress.get(normalAddress(d) ?? '') ?? []));
    const named = [...new Set(people.filter((u) => wantIds.has(u.id) || want.has(u.label)).map((u) => u.id))].filter(may);
    if (named.length) {
      out.set(r.id, named);
      continue;
    }
    const owner = owners.get(r.workspace_id);
    if (owner && may(owner)) out.set(r.id, [owner]);
    else out.set(r.id, (admins ??= (await db.query<{ id: string }>('select id from users where org_id = $1 and is_admin and disabled_at is null', [orgId])).map((u) => u.id)).filter(may));
  }
  return out;
}

/** A proposed record that waits on a person, as My work lists it. */
export interface WaitingRecord {
  readonly ref: string;
  readonly title: string;
  readonly workspace: string;
  /** The record's page, from the hub's root. */
  readonly url: string;
  readonly updated: string;
  readonly amends: readonly string[];
  readonly supersedes: string | null;
}

/** The most proposed records read to find those that wait on a person. */
const RECORD_SCAN = 500;

/** The proposed records that wait on the person, in workspaces they can open, newest first. */
export async function recordsWaitingOn(ctx: AppContext, p: Principal, limit: number): Promise<{ rows: WaitingRecord[]; total: number }> {
  const open = (await accessibleWorkspaces(ctx.dbRead, p)).map((w) => w.id);
  if (!open.length) return { rows: [], total: 0 };
  const candidates = await ctx.dbRead.query<Ruled>(
    `select d.id, d.deciders, r.workspace_id from decisions d join decision_registries r on r.id = d.registry_id
      where d.org_id = $1 and d.status = 'proposed' and r.workspace_id = any($2::text[]) order by d.updated_at desc limit ${RECORD_SCAN}`,
    [p.orgId, open],
  );
  const rulers = await rulersOf(ctx.dbRead, p.orgId, candidates);
  const mine = candidates.filter((c) => rulers.get(c.id)?.includes(p.userId)).map((c) => c.id);
  const order = new Map(mine.map((id, i) => [id, i]));
  const placed = (await placedByIds(ctx.dbRead, p.orgId, mine.slice(0, limit))).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const rows = (await present(ctx, p, placed)).map((d) => ({
    ref: d.ref,
    title: d.title,
    workspace: d.workspace,
    url: recordUrl(d.workspace, d.ref),
    updated: d.updatedOn,
    amends: d.amends.map((a) => a.ref),
    supersedes: d.supersedes?.ref ?? null,
  }));
  return { rows, total: mine.length };
}

/** What a record changes, in a few words: `amends ORC-0048, supersedes ORC-0012`. */
export function changesOf(r: Pick<WaitingRecord, 'amends' | 'supersedes'>): string {
  return [...(r.amends.length ? [`amends ${r.amends.join(', ')}`] : []), ...(r.supersedes ? [`supersedes ${r.supersedes}`] : [])].join(', ');
}

export const RulingSchema = z.union([
  z.object({ accept: z.literal(true), note: z.string().trim().min(1).max(500).optional() }).strict(),
  z.object({ decline: z.string().trim().min(1, 'say why it is declined').max(500) }).strict(),
]);
export type Ruling = z.infer<typeof RulingSchema>;

/** Whether the person may rule on the record now: it is proposed and waits on them, and a person, not an agent, asks. */
export async function mayRule(db: Db, p: Principal, row: PlacedRow): Promise<boolean> {
  if (row.status !== 'proposed' || isAgent(p)) return false;
  return (await rulersOf(db, p.orgId, [row])).get(row.id)?.includes(p.userId) ?? false;
}

/** Of these records, the ids of the proposed ones the reader may accept or decline, so a list can show the controls on their rows. */
export async function ruleableIds(db: Db, p: Principal, ids: readonly string[]): Promise<Set<string>> {
  if (isAgent(p) || !ids.length) return new Set();
  const rows = await db.query<Ruled>(
    `select d.id, d.deciders, r.workspace_id from decisions d join decision_registries r on r.id = d.registry_id
      where d.org_id = $1 and d.status = 'proposed' and d.id = any($2::text[])`,
    [p.orgId, [...ids]],
  );
  const rulers = await rulersOf(db, p.orgId, rows);
  return new Set(rows.filter((r) => rulers.get(r.id)?.includes(p.userId)).map((r) => r.id));
}

/** Accepts a proposed record, or declines it with a note, as one of the people it waits on. */
export async function ruleDecision(ctx: AppContext, p: Principal, ref: string, input: unknown): Promise<Decision> {
  const parsed = RulingSchema.safeParse(input);
  if (!parsed.success) throw badRequest('send accept: true (with an optional note), or decline: why it is declined');
  const ruling = parsed.data;
  const { row } = await requireDecision(ctx, p, ref, 'viewer');
  const at = refOf(row);
  if (isAgent(p)) throw forbidden(`ruling on ${at} stays with people: an agent never accepts or declines a decision; tell the person it waits on`);
  if (row.status !== 'proposed') throw new HttpError(409, `${at} is ${row.status}, not proposed; only a proposed record is accepted or declined`);
  if (!(await mayRule(ctx.db, p, row))) {
    const apart = (await writersKeptApart(ctx.db, p.orgId, [row])).get(row.id);
    if (apart?.writers.has(p.userId)) throw forbidden(`${at} waits on someone who did not write it: the estate's rule for ${apart.kind} scopes keeps who rules apart from who wrote the proposal (standard#rulings.${apart.kind}.separate)`);
    throw forbidden(`${at} waits on its decision makers (${row.deciders.join(', ')}), and you are not one of them on this hub`);
  }
  const accept = 'accept' in ruling;
  const message = accept ? `accepted${ruling.note ? `: ${ruling.note}` : ''}` : `declined: ${ruling.decline}`;
  const d = await updateDecision(ctx, p, at, { status: accept ? 'accepted' : 'declined', message }, 'viewer');
  ctx.metrics.decisionRulings.add(1, { outcome: accept ? 'accepted' : 'declined' });
  ctx.log.info('decision.ruled', { id: row.id, ref: at, outcome: accept ? 'accepted' : 'declined' });
  return d;
}
