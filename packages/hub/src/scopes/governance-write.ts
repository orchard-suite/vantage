/**
 * A change to the governance the hub keeps (VAN-3091), from the Governance
 * screen, its API, or the `scopes` text. An admin changes any of it; a
 * scope's steward changes the hand-offs and links of their scope and those
 * under it. A dry run answers what the change would move (the lines that
 * come into or leave each scope, and the editions that change) by making
 * it and building every standard in a transaction that is then rolled
 * back. Saving makes it the same way and keeps it: the new editions
 * publish at once. Undoing a batch is one more batch.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { audit, type Surface } from '../audit.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { workspaceBySlug } from '../authz.ts';
import { knownAs } from '../auth/people.ts';
import { personOf } from '../standards/steward.ts';
import { rebuildStandards } from '../standards/publish.ts';
import { editionOf, latestEditions } from '../standards/repo.ts';
import { scopeKey } from '../standards/model.ts';
import { listScopes, withGovernance, type Scope } from './repo.ts';
import { scopeSetting } from './setting.ts';
import { checkGovernance } from './text.ts';
import { appendGovernance, changeText, fold, governanceEvents, moving, undoOf, type GovernanceChange, type GovernanceEvent } from './governance.ts';
import { can, overrides } from '../roles.ts';

/** The lines that come into and leave one scope's standard. */
export interface Move {
  readonly scope: string;
  readonly edition: number;
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

export interface GovernanceAnswer {
  readonly status: 'saved' | 'unchanged' | 'dry run';
  /** The batch it saved as, to undo it by. */
  readonly batch?: string;
  readonly changes: readonly string[];
  readonly moves: readonly Move[];
  /** How many editions it builds. */
  readonly editions: number;
}

class DryRun extends Error {
  constructor(readonly answer: GovernanceAnswer) {
    super('dry run');
  }
}

/** Whether the principal may change governance at a scope: whoever acts in the Organization room, or the steward of it or a scope above it. */
export async function mayGovern(ctx: Pick<AppContext, 'db'>, p: Principal, tree: readonly Scope[], scope: string): Promise<boolean> {
  return can(p, 'organization', 'act') || (!p.viewAs && (await scopesLed(ctx.db, p, tree)).includes(scope));
}

/** Every scope the person leads, as the steward of it or of one above it, in the tree's order; every scope for a Platform admin. Read even through an admin's View as, which changes nothing. */
export async function scopesLed(db: Db, p: Principal, tree: readonly Scope[]): Promise<string[]> {
  if (overrides(p)) return tree.map((s) => s.id);
  const theirs = new Set<string>();
  for (const name of new Set(tree.flatMap((s) => s.steward ?? []))) if (await knownAs(db, p.orgId, p.userId, name)) theirs.add(name);
  if (!theirs.size) return [];
  const byId = new Map(tree.map((s) => [s.id, s]));
  const leads = (id: string): boolean => {
    const seen = new Set<string>();
    for (let at = byId.get(id); at && !seen.has(at.id); at = at.parent !== undefined ? byId.get(at.parent) : undefined) {
      seen.add(at.id);
      if (at.steward !== undefined && theirs.has(at.steward)) return true;
    }
    return false;
  };
  return tree.map((s) => s.id).filter(leads);
}

/** A home binding is an admin's, on a scope of a kind that gets a home, to a workspace that scope owns (VAN-3093). */
async function checkHome(ctx: AppContext, p: Principal, chart: readonly Scope[], scope: string, slug: string | null): Promise<void> {
  if (!can(p, 'organization', 'act')) throw forbidden('only whoever acts in the Organization room binds a home space');
  if (slug === null) return;
  const s = chart.find((x) => x.id === scope)!;
  const kinds = (await scopeSetting(ctx.db, p.orgId)).homes ?? [];
  if (!kinds.includes(s.kind)) throw badRequest(`scope ${scope} is ${s.kind === '' ? 'of no kind' : `a ${s.kind}`}, and the tree gives a home to ${kinds.join(', ') || 'no kind'} (homes: in scopes)`);
  const ws = await ctx.db.query<{ scope: string | null }>("select scope from workspaces where org_id = $1 and slug = $2 and kind = 'team'", [p.orgId, slug]);
  if (!ws[0]) throw badRequest(`no team space ${slug} to be the home of ${scope}`);
  if (ws[0].scope !== scope) throw badRequest(`space ${slug} belongs to ${ws[0].scope ?? 'the whole estate'}; a home is a space its scope owns, so name it under \`workspaces:\` as \`${slug}: ${scope}\` first`);
}

/** The changes from one tree's governance to another's, for the scopes both hold. */
export function governanceChanges(now: readonly Scope[], next: readonly Scope[]): GovernanceChange[] {
  const was = new Map(now.map((s) => [s.id, s]));
  const out: GovernanceChange[] = [];
  for (const s of next) {
    const before = was.get(s.id);
    const held = before?.topics ?? {};
    for (const topic of new Set([...Object.keys(held), ...Object.keys(s.topics)])) {
      const a = held[topic];
      const b = s.topics[topic];
      if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) out.push({ what: 'topic', scope: s.id, topic, grant: b ?? null });
    }
    if ((before?.rulesFrom ?? null) !== (s.rulesFrom ?? null)) out.push({ what: 'rules_from', scope: s.id, from: s.rulesFrom ?? null });
    if ((before?.home ?? null) !== (s.home ?? null)) out.push({ what: 'home', scope: s.id, workspace: s.home ?? null });
  }
  return out;
}

/** Each scope's standard before and after, as the lines that moved. */
async function movesOf(tx: Db, orgId: string, before: Awaited<ReturnType<typeof latestEditions>>['published'], built: readonly { scope: string; version: number; state: string }[]): Promise<Move[]> {
  const out: Move[] = [];
  for (const b of built) {
    if (b.state !== 'published') continue;
    const key = scopeKey(b.scope);
    const now = await editionOf(tx, orgId, key, b.version);
    const was = new Set((before.get(key)?.body.lines ?? []).map((l) => l.ref));
    const is = new Set((now?.body.lines ?? []).map((l) => l.ref));
    const added = [...is].filter((r) => !was.has(r)).sort();
    const removed = [...was].filter((r) => !is.has(r)).sort();
    if (added.length || removed.length) out.push({ scope: b.scope, edition: b.version, added, removed });
  }
  return out;
}

/**
 * Makes a batch of changes, or with `dryRun` says what it would move and
 * keeps nothing. Each change is checked on the tree as it would stand,
 * and the principal must govern each scope a change names.
 */
export async function changeGovernance(ctx: AppContext, p: Principal, changes: readonly GovernanceChange[], surface: Surface, opts: { readonly dryRun?: boolean; readonly undoes?: string } = {}): Promise<GovernanceAnswer> {
  if (p.viewAs) throw forbidden('viewing as another person only reads');
  const events = await governanceEvents(ctx.db, p.orgId);
  const state = fold(events);
  const todo = moving(state, changes);
  if (!todo.length) return { status: 'unchanged', changes: [], moves: [], editions: 0 };
  const chart = await listScopes(ctx.db, p.orgId, (await scopeSetting(ctx.db, p.orgId)).source);
  for (const c of todo) {
    if (!chart.some((s) => s.id === c.scope)) throw badRequest(`no scope ${c.scope} in the tree; vantage_outline scopes lists them`);
    if (!(await mayGovern(ctx, p, chart, c.scope))) throw forbidden(`only an admin, or the steward of ${c.scope} or a scope above it, changes who governs there`);
  }
  const after = fold([...events, ...todo.map((change) => ({ change }))]);
  const tree = chart.map((s) => withGovernance(s, after));
  const byId = new Map(tree.map((s) => [s.id, s]));
  for (const s of tree) checkGovernance(s, byId);
  for (const c of todo) if (c.what === 'home') await checkHome(ctx, p, chart, c.scope, c.workspace);
  for (const c of todo) if (c.what === 'topic' && c.grant?.workspace !== undefined && !(await workspaceBySlug(ctx.db, p.orgId, c.grant.workspace))) throw badRequest(`scope ${c.scope} hands topic ${c.topic} to space ${c.grant.workspace}, which is not there`);
  const who = await personOf(ctx.db, p);
  const said = todo.map(changeText);
  try {
    const answer = await ctx.db.transaction(async (tx) => {
      const { published } = await latestEditions(tx, p.orgId);
      const batch = await appendGovernance(tx, p.orgId, who, surface, todo, opts.undoes);
      const built = await rebuildStandards(ctx, tx, p.orgId, who);
      const result: GovernanceAnswer = { status: opts.dryRun ? 'dry run' : 'saved', ...(opts.dryRun ? {} : { batch }), changes: said, moves: await movesOf(tx, p.orgId, published, built), editions: built.length };
      if (opts.dryRun) throw new DryRun(result);
      return result;
    });
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who, what: opts.undoes ? 'governance.undo' : 'governance.change', surface, target: 'governance', details: { batch: answer.batch, changes: said, ...(opts.undoes ? { undoes: opts.undoes } : {}) } });
    return answer;
  } catch (err) {
    if (err instanceof DryRun) return err.answer;
    throw err;
  }
}

/** Undoes one batch: every key it touched goes back to what it held before, as one new batch. */
export async function undoGovernance(ctx: AppContext, p: Principal, batch: string, surface: Surface, opts: { readonly dryRun?: boolean } = {}): Promise<GovernanceAnswer> {
  const changes = undoOf(await governanceEvents(ctx.db, p.orgId), batch);
  if (!changes.length) throw new HttpError(404, `no governance change ${batch}; GET /api/v1/governance lists them`);
  return changeGovernance(ctx, p, changes, surface, { ...opts, undoes: batch });
}

/** One batch as the history shows it. */
export interface BatchView {
  readonly batch: string;
  readonly at: Date;
  readonly by: string;
  readonly changes: readonly string[];
  readonly undoes?: string;
}

/** Every batch, newest first. */
export function history(events: readonly GovernanceEvent[]): BatchView[] {
  const out = new Map<string, BatchView>();
  for (const e of events) {
    const had = out.get(e.batch);
    out.set(e.batch, { batch: e.batch, at: had?.at ?? e.at, by: e.by, changes: [...(had?.changes ?? []), changeText(e.change)], ...(e.undoes ? { undoes: e.undoes } : {}) });
  }
  return [...out.values()].reverse();
}

/** What an answer says in a line, for a text write. */
export function answerText(a: GovernanceAnswer): string {
  if (a.status === 'unchanged') return 'governance unchanged';
  const moved = a.moves.map((m) => `${m.scope}@${m.edition}${m.added.length ? ` gains ${m.added.join(', ')}` : ''}${m.removed.length ? `${m.added.length ? ',' : ''} loses ${m.removed.join(', ')}` : ''}`);
  return `${a.status === 'dry run' ? 'would change' : 'governance'}: ${a.changes.join('; ')}${moved.length ? `; ${moved.join('; ')}` : '; no line moves'}${a.batch ? `; undo with batch ${a.batch}` : ''}`;
}

/** What the Governance screen and its API read: the tree with each hand-off and rules_from link, the history, and what the reader may do. */
export interface GovernanceView {
  readonly scopes: readonly Scope[];
  readonly history: readonly BatchView[];
  /** The scopes the reader may change governance at; every scope for an admin, none for an org reader. */
  readonly governs: readonly string[];
  /** The scopes the reader leads, as their steward or an admin; the same as governs, except that an admin looking through someone's eyes changes none of them. */
  readonly leads: readonly string[];
  /** The kinds of scope that get a home, and whether the reader binds or makes one (an admin). */
  readonly homeKinds: readonly string[];
  readonly admin: boolean;
}

/** Opens to an admin, an org reader (read only), and a steward of any scope; anyone else is refused. */
export async function governanceView(ctx: AppContext, p: Principal): Promise<GovernanceView> {
  const setting = await scopeSetting(ctx.db, p.orgId);
  const scopes = await listScopes(ctx.db, p.orgId, setting.source);
  const leads = await scopesLed(ctx.db, p, scopes);
  if (!can(p, 'organization', 'read') && p.reader !== true && !leads.length) throw forbidden('governance opens to the system roles, org readers, and the stewards of the tree');
  return { scopes, history: history(await governanceEvents(ctx.db, p.orgId)), governs: p.viewAs ? [] : leads, leads, homeKinds: setting.homes ?? [], admin: can(p, 'organization', 'act') };
}
