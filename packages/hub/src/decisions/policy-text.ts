/**
 * Ruling policies as text at `policies` (VAN-2016): every layer that sets
 * one, by the names people and agents use (a scope's id, a workspace's
 * slug), and the deputies in force. Read and changed with the five verbs
 * like every other thing (VAN-5002); the REST route and the pages call the
 * same `changePolicies`.
 *
 * Who changes a layer: an admin any; a scope's steward that scope's; a
 * workspace's owner that workspace's. A layer under a locked one is never
 * set. A person sets their own deputies; an admin anyone's. An agent acting
 * in a session for one of them may write what its person may, except
 * deputies; an agent under a standing delegation writes none of it.
 * Every save keeps an audit entry with what each layer was before, and
 * answers, like a dry run, who gains and who loses the right to rule.
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { audit, type Surface } from '../audit.ts';
import { badRequest, forbidden } from '../http.ts';
import { sha256 } from '../crypto.ts';
import { dayOf } from '../day.ts';
import { actsFor } from '../standards/steward.ts';
import { lineage } from '../scopes/repo.ts';
import { boundAgent } from '../tracking/standing.ts';
import { personNamed, scopeOwner, workspaceScope } from './owner.ts';
import { authorityOf } from './authority.ts';
import { chainOf, heldChain, policyRows, setLayerPolicy, type Layer } from './policy.ts';
import { PolicySchema, type Policy } from './policy-schema.ts';
import { whoOf } from './write.ts';
import { overrides } from '../roles.ts';

/** The address of every ruling policy and deputy. */
export const POLICIES = 'policies';

const DeputySchema = z
  .object({
    for: z.string().trim().min(1).describe('The ruler, by an address of theirs'),
    deputy: z.string().trim().min(1).describe('Who rules in their place, by an address of theirs'),
    until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'until is YYYY-MM-DD').describe('The last day the deputy rules for them'),
  })
  .strict();

export const PoliciesDocSchema = z
  .object({
    estate: PolicySchema.optional(),
    kinds: z.record(z.string().min(1), PolicySchema).optional().describe('By the kind of a record\'s own scope: program, team, department'),
    scopes: z.record(z.string().min(1), PolicySchema).optional().describe('By scope id'),
    workspaces: z.record(z.string().min(1), PolicySchema).optional().describe('By space slug'),
    deputies: z.array(DeputySchema).max(500).optional(),
  })
  .strict();
export type PoliciesDoc = z.output<typeof PoliciesDocSchema>;
type Deputy = z.output<typeof DeputySchema>;

interface Known {
  /** Workspace slug to id, and back. */
  readonly bySlug: Map<string, string>;
  readonly byId: Map<string, string>;
  readonly scopes: Map<string, { kind: string; steward: string | null }>;
  readonly kinds: Set<string>;
}

async function known(db: Db, orgId: string): Promise<Known> {
  const ws = await db.query<{ id: string; slug: string }>("select id, slug from workspaces where org_id = $1 and kind = 'team' and disabled_at is null", [orgId]);
  const scopes = await db.query<{ id: string; kind: string; steward: string | null }>('select id, kind, steward from scopes where org_id = $1', [orgId]);
  return {
    bySlug: new Map(ws.map((w) => [w.slug, w.id])),
    byId: new Map(ws.map((w) => [w.id, w.slug])),
    scopes: new Map(scopes.map((s) => [s.id, { kind: s.kind, steward: s.steward }])),
    kinds: new Set(scopes.map((s) => s.kind)),
  };
}

/** The layers and deputies as they stand. */
export async function policiesDoc(db: Db, orgId: string): Promise<PoliciesDoc> {
  const k = await known(db, orgId);
  const doc: { estate?: Policy; kinds: Record<string, Policy>; scopes: Record<string, Policy>; workspaces: Record<string, Policy>; deputies: Deputy[] } = { kinds: {}, scopes: {}, workspaces: {}, deputies: [] };
  for (const r of await policyRows(db, orgId)) {
    // Fields in the schema's order, however the store keeps them.
    const policy = PolicySchema.parse(r.policy);
    if (r.layer === 'estate') doc.estate = policy;
    else if (r.layer.startsWith('kind:')) doc.kinds[r.layer.slice(5)] = policy;
    else if (r.layer.startsWith('scope:')) doc.scopes[r.layer.slice(6)] = policy;
    else {
      const slug = k.byId.get(r.layer.slice(10));
      if (slug) doc.workspaces[slug] = policy;
    }
  }
  doc.deputies = await db.query<Deputy>(
    `select coalesce(lower(u.email), u.subject) as for, coalesce(lower(d2.email), d2.subject) as deputy, to_char(d.until, 'YYYY-MM-DD') as until
       from deputies d join users u on u.id = d.user_id join users d2 on d2.id = d.deputy_id
      where d.org_id = $1 and d.until >= current_date order by 1, 2`,
    [orgId],
  );
  return {
    ...(doc.estate ? { estate: doc.estate } : {}),
    ...(Object.keys(doc.kinds).length ? { kinds: doc.kinds } : {}),
    ...(Object.keys(doc.scopes).length ? { scopes: doc.scopes } : {}),
    ...(Object.keys(doc.workspaces).length ? { workspaces: doc.workspaces } : {}),
    ...(doc.deputies.length ? { deputies: doc.deputies } : {}),
  };
}

export const policiesText = (doc: PoliciesDoc): string => (Object.keys(doc).length ? stringify(doc, { lineWidth: 0 }) : '{}\n');

export async function policiesThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const text = policiesText(await policiesDoc(ctx.db, p.orgId));
  return { address: POLICIES, version: (await sha256(text)).slice(0, 16), text };
}

export function parsePoliciesText(text: string): PoliciesDoc {
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`${POLICIES} is not YAML: ${(err as Error).message}`);
  }
  const r = PoliciesDocSchema.safeParse(raw);
  if (!r.success) throw badRequest(`${POLICIES} does not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'text'}: ${i.message}`).join('; ')}`);
  return r.data;
}

/** Every layer a document sets, by its stored key; refuses a name the hub does not know. */
function layersOf(doc: PoliciesDoc, k: Known): Map<Layer, Policy> {
  const out = new Map<Layer, Policy>();
  if (doc.estate) out.set('estate', doc.estate);
  for (const [kind, x] of Object.entries(doc.kinds ?? {})) {
    if (!k.kinds.has(kind)) throw badRequest(`kinds.${kind}: no scope in the tree is of kind ${kind}; the kinds are ${[...k.kinds].join(', ') || 'none'}`);
    out.set(`kind:${kind}`, x);
  }
  for (const [id, x] of Object.entries(doc.scopes ?? {})) {
    if (!k.scopes.has(id)) throw badRequest(`scopes.${id}: no scope ${id} in the tree (vantage_outline scopes)`);
    out.set(`scope:${id}`, x);
  }
  for (const [slug, x] of Object.entries(doc.workspaces ?? {})) {
    const id = k.bySlug.get(slug);
    if (!id) throw badRequest(`workspaces.${slug}: no team space ${slug}`);
    out.set(`workspace:${id}`, x);
  }
  return out;
}

/** Refuses a ruler word that names nobody the hub knows, so a typo never leaves a record with no rulers. */
async function checkRulers(db: Db, orgId: string, layer: Layer, x: Policy): Promise<void> {
  for (const word of [...(x.rulers ?? []), ...(x.lines?.rulers ?? [])]) {
    if (word.startsWith('person:') && !(await personNamed(db, orgId, word.slice(7)))) throw badRequest(`${layer}: ${word} is nobody on this hub; name a person by an address they sign in with`);
    if (word.startsWith('team:')) {
      const name = word.slice(5);
      const team = await maybe<{ id: string }>(db, 'select id from teams where org_id = $1 and (lower(slug) = $2 or lower(name) = $2 or lower(external_group) = $2 or id = $3)', [orgId, name.toLowerCase(), name]);
      if (!team) throw badRequest(`${layer}: ${word} is no team on this hub; the Access page lists the teams`);
    }
  }
}

/** Whether a background run's agent holds a standing delegation in force; one that does never changes who rules. A session acts as its person (VAN-2020). */
export async function delegated(db: Db, p: Principal): Promise<boolean> {
  const bound = boundAgent(p);
  if (!bound) return false;
  return !!(await maybe(db, 'select 1 from standing_delegations where org_id = $1 and agent_id = $2 and revoked_at is null and ends >= $3::date limit 1', [p.orgId, bound, dayOf()]));
}

/** Refuses a change to a layer the caller may not set, or one a layer above it locks. */
async function mayChange(db: Db, p: Principal, layer: Layer, k: Known, held: Map<string, Policy>): Promise<void> {
  const chain: Layer[] = layer.startsWith('workspace:') ? await chainOf(db, p.orgId, layer.slice(10)) : layer.startsWith('scope:') ? await scopeChain(db, p.orgId, layer.slice(6)) : layer === 'estate' ? ['estate'] : [layer, 'estate'];
  const lock = heldChain(chain, held).lockedBy;
  if (lock && lock !== layer) throw forbidden(`${layer.startsWith('workspace:') ? `workspace:${k.byId.get(layer.slice(10)) ?? layer.slice(10)}` : layer} sits under ${lock}, which is locked; change it there, or unlock it`);
  if (overrides(p)) return;
  if (layer === 'estate' || layer.startsWith('kind:')) throw forbidden(`only an admin sets the policy at ${layer}`);
  if (layer.startsWith('scope:')) {
    if (!(await actsFor(db, p, k.scopes.get(layer.slice(6))?.steward ?? undefined))) throw forbidden(`only the steward of ${layer.slice(6)} or an admin sets its policy`);
    return;
  }
  const owner = await maybe<{ owner_user_id: string | null }>(db, 'select owner_user_id from workspaces where id = $1', [layer.slice(10)]);
  if (owner?.owner_user_id !== p.userId) throw forbidden(`only the owner of ${k.byId.get(layer.slice(10))} or an admin sets its policy`);
}

/** A scope's own chain: the scope and each above it, its kind, the estate. */
async function scopeChain(db: Db, orgId: string, scope: string): Promise<Layer[]> {
  const above = await lineage(db, orgId, scope);
  return [...above.map((s): Layer => `scope:${s.id}`), ...(above[0] ? [`kind:${above[0].kind}` as Layer] : []), 'estate'];
}

/** Who may rule a new record in each workspace that holds a registry, by slug, as the policies stand in `db`. */
async function rulersByWorkspace(db: Db, orgId: string): Promise<Map<string, Set<string>>> {
  const regs = await db.query<{ workspace_id: string; slug: string }>(
    'select distinct r.workspace_id, w.slug from decision_registries r join workspaces w on w.id = r.workspace_id where r.org_id = $1 and w.disabled_at is null order by w.slug',
    [orgId],
  );
  const rows = await Promise.all(
    regs.map(async (r, i) => ({ id: `preview-${i}`, deciders: [], workspace_id: r.workspace_id, owner: await scopeOwner(db, orgId, await workspaceScope(db, r.workspace_id)), promotion: null, status: 'proposed' as const, position: null })),
  );
  const authority = await authorityOf(db, orgId, rows);
  const labels = new Map((await db.query<{ id: string; label: string }>('select id, coalesce(lower(email), display_name, subject) as label from users where org_id = $1', [orgId])).map((u) => [u.id, u.label]));
  return new Map(regs.map((r, i) => [r.slug, new Set((authority.get(`preview-${i}`)?.rulers ?? []).map((id) => labels.get(id) ?? id))]));
}

/** Who gains and who loses the right to rule a new record, by workspace. */
function shift(before: Map<string, Set<string>>, after: Map<string, Set<string>>): string[] {
  const out: string[] = [];
  for (const [slug, now] of after) {
    const was = before.get(slug) ?? new Set();
    const gains = [...now].filter((x) => !was.has(x));
    const loses = [...was].filter((x) => !now.has(x));
    if (gains.length || loses.length) out.push(`${slug}: ${[gains.length ? `gains ${gains.join(', ')}` : '', loses.length ? `loses ${loses.join(', ')}` : ''].filter(Boolean).join('; ')}`);
  }
  return out;
}

export interface PolicyChange {
  readonly status: 'saved' | 'unchanged' | 'preview';
  readonly version: string;
  readonly message: string;
  /** Who gains and who loses the right to rule, one line per workspace. */
  readonly shift: readonly string[];
}

class Rollback extends Error {}

/** A value with its object keys in one order, so two policies compare by what they say, not how the store ordered them. */
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)])) : v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(sorted(a ?? null)) === JSON.stringify(sorted(b ?? null));
const deputyKey = (d: Deputy): string => `${d.for.toLowerCase()}>${d.deputy.toLowerCase()}`;

/** Saves the policies and deputies a document states, or with `dryRun` answers what saving would change and writes nothing. */
export async function changePolicies(ctx: AppContext, p: Principal, next: PoliciesDoc, surface: Surface, dryRun = false): Promise<PolicyChange> {
  if (await delegated(ctx.db, p)) throw forbidden(`an agent under a standing delegation never changes who rules; tell the person it acts for`);
  const k = await known(ctx.db, p.orgId);
  const now = await policiesDoc(ctx.db, p.orgId);
  const was = layersOf(now, k);
  const will = layersOf(next, k);
  const changed = [...new Set([...was.keys(), ...will.keys()])].filter((l) => !same(was.get(l), will.get(l)));
  const held = new Map<string, Policy>([...will]);
  for (const layer of changed) {
    await mayChange(ctx.db, p, layer, k, held);
    const x = will.get(layer);
    if (x) await checkRulers(ctx.db, p.orgId, layer, x);
  }
  const before = new Map((now.deputies ?? []).map((d) => [deputyKey(d), d]));
  const after = new Map((next.deputies ?? []).map((d) => [deputyKey(d), d]));
  const deputies = [...new Set([...before.keys(), ...after.keys()])].filter((key) => !same(before.get(key), after.get(key)));
  const resolved = new Map<string, { user: string; deputy: string; until: string }>();
  for (const key of deputies) {
    if (p.agent) throw forbidden('an agent never names a deputy; the person does, in their Preferences or here');
    const d = (after.get(key) ?? before.get(key))!;
    const user = await personNamed(ctx.db, p.orgId, d.for);
    const deputy = await personNamed(ctx.db, p.orgId, d.deputy);
    if (!user || !deputy) throw badRequest(`deputies: ${!user ? d.for : d.deputy} is nobody on this hub`);
    if (user === deputy) throw badRequest(`deputies: ${d.for} cannot be their own deputy`);
    if (!overrides(p) && user !== p.userId) throw forbidden(`deputies: only ${d.for} or an admin names their deputies`);
    if (after.has(key) && d.until < dayOf()) throw badRequest(`deputies: ${d.deputy} for ${d.for} ends ${d.until}, which has passed`);
    resolved.set(key, { user, deputy, until: d.until });
  }
  const version = (await sha256(policiesText(next))).slice(0, 16);
  const shown = (l: Layer): string => (l.startsWith('workspace:') ? `workspace:${k.byId.get(l.slice(10)) ?? l.slice(10)}` : l);
  const said = [...changed.map((l) => `${shown(l)} ${will.has(l) ? 'set' : 'cleared'}`), ...deputies.map((key) => `deputy ${key.replace('>', ' for ')} ${after.has(key) ? 'set' : 'ended'}`)];
  if (!said.length) return { status: 'unchanged', version, message: `unchanged: ${POLICIES} is still version ${version}`, shift: [] };
  const beforeRulers = await rulersByWorkspace(ctx.db, p.orgId);
  let moved: string[] = [];
  try {
    await ctx.db.transaction(async (tx) => {
      for (const layer of changed) await setLayerPolicy(tx, p.orgId, layer, will.get(layer) ?? {}, p.userId);
      for (const [key, d] of resolved) {
        if (after.has(key)) {
          await tx.query(
            'insert into deputies (org_id, user_id, deputy_id, until, set_by) values ($1, $2, $3, $4, $5) on conflict (org_id, user_id, deputy_id) do update set until = excluded.until, set_by = excluded.set_by, set_at = now()',
            [p.orgId, d.user, d.deputy, d.until, p.userId],
          );
        } else await tx.query('delete from deputies where org_id = $1 and user_id = $2 and deputy_id = $3', [p.orgId, d.user, d.deputy]);
      }
      moved = shift(beforeRulers, await rulersByWorkspace(tx, p.orgId));
      if (dryRun) throw new Rollback();
      await audit(tx, ctx.log, {
        orgId: p.orgId,
        who: whoOf(p),
        what: 'policy.change',
        surface,
        target: POLICIES,
        details: { changes: said, before: Object.fromEntries(changed.map((l) => [l, was.get(l) ?? null])), after: Object.fromEntries(changed.map((l) => [l, will.get(l) ?? null])), shift: moved },
      });
    });
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
    return { status: 'preview', version, message: `would save ${POLICIES}: ${said.join('; ')}${moved.length ? `; ${moved.join('; ')}` : '; nobody gains or loses the right to rule'}`, shift: moved };
  }
  ctx.metrics.policyChanges.add(changed.length + deputies.length);
  ctx.log.info('policy.changed', { changes: said.length });
  return { status: 'saved', version, message: `saved ${POLICIES} version ${version}: ${said.join('; ')}${moved.length ? `; ${moved.join('; ')}` : ''}`, shift: moved };
}

/** Changes one layer's policy, leaving the rest as they stand: what a page's form sends. */
export async function changeLayer(ctx: AppContext, p: Principal, at: { kind: 'estate' } | { kind: 'kind' | 'scope' | 'workspace'; name: string }, policy: Policy | null, surface: Surface, dryRun = false): Promise<PolicyChange> {
  const doc = await policiesDoc(ctx.db, p.orgId);
  const set = <T extends Record<string, Policy>>(map: T | undefined, name: string): Record<string, Policy> => {
    const out: Record<string, Policy> = { ...(map ?? {}) };
    if (policy && Object.keys(policy).length) out[name] = policy;
    else delete out[name];
    return out;
  };
  const next: PoliciesDoc =
    at.kind === 'estate'
      ? { ...doc, ...(policy && Object.keys(policy).length ? { estate: policy } : { estate: undefined }) }
      : at.kind === 'kind'
        ? { ...doc, kinds: set(doc.kinds, at.name) }
        : at.kind === 'scope'
          ? { ...doc, scopes: set(doc.scopes, at.name) }
          : { ...doc, workspaces: set(doc.workspaces, at.name) };
  return changePolicies(ctx, p, PoliciesDocSchema.parse(JSON.parse(JSON.stringify(next))), surface, dryRun);
}

/** The outline of `policies`: one line per layer that sets a policy, and the deputies. */
export function policiesOutline(doc: PoliciesDoc): string[] {
  const line = (at: string, x: Policy): string => `${at}  ${Object.entries(x).map(([k, v]) => `${k} ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join('; ')}`;
  const out = [
    ...(doc.estate ? [line('estate', doc.estate)] : []),
    ...Object.entries(doc.kinds ?? {}).map(([k, x]) => line(`kinds.${k}`, x)),
    ...Object.entries(doc.scopes ?? {}).map(([k, x]) => line(`scopes.${k}`, x)),
    ...Object.entries(doc.workspaces ?? {}).map(([k, x]) => line(`workspaces.${k}`, x)),
    ...(doc.deputies ?? []).map((d) => `deputies  ${d.deputy} for ${d.for} until ${d.until}`),
  ];
  return out.length ? out : ['no layer sets a ruling policy: every record waits on the people it names to decide it, else its owner, its space owner, or the admins (VAN-3197)'];
}
