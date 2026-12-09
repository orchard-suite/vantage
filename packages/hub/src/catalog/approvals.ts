/**
 * What waits on a person in Vantage, as records of the estate's approvals
 * kind (VAN-3021): a proposal for its owner, an exception asked of a
 * steward, an open conflict for its stewards, an edition waiting for its
 * steward, and an item waiting on a review. Each record leaves the catalog
 * on the push after it is decided, here or there. Deciding one from the
 * catalog calls `decideApproval` as the person who acted, through the same
 * code a decision on the hub takes, so every rule holds.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { scopeKey, scopeName, type Manifest } from '../standards/model.ts';
import { move } from '../tracking/write.ts';
import { wholeException, rewriteException } from '../standards/exception-write.ts';
import { conflictText, ruleConflict, RULINGS } from '../standards/conflicts.ts';
import { conflictOf } from '../standards/repo.ts';
import { publishEdition } from '../standards/publish.ts';
import { personOf } from '../standards/steward.ts';
import type { ApprovalKind } from './kinds.ts';
import type { Entity } from './inventory.ts';

/** How a person is named in the estate's approvals kind: a template over their email. */
export interface ApprovalsSetting {
  readonly blueprint: string;
  /** `{email}` stands for the person's email; the default names them by it. */
  readonly person: string;
}

/** Every approval key Vantage writes starts so, apart from the catalog's own and other systems'. */
export const APPROVAL_KEY = 'vantage';

const ROOT = "coalesce(k.definition ->> 'root', k.definition ->> 'base', '')";
const email = (steward: string | null | undefined): string | undefined => {
  const s = steward?.trim().toLowerCase().replace(/^person:/, '');
  return s && s.includes('@') && !s.includes(':') ? s : undefined;
};

interface Wait {
  readonly kind: ApprovalKind;
  readonly ref: string;
  readonly title: string;
  readonly reason: string;
  readonly by: string | undefined;
  readonly at: Date;
  readonly approvers: readonly string[];
  readonly url: string;
}

/** Everything in one organization that waits for a person to decide it. */
async function waitsOf(db: Db, orgId: string, hub: string): Promise<Wait[]> {
  const out: Wait[] = [];
  const team = "w.kind = 'team' and w.disabled_at is null";
  const itemUrl = (ws: string, key: string): string => `${hub}/w/${encodeURIComponent(ws)}/work/${encodeURIComponent(key)}`;
  const owner = "case i.owner_kind when 'user' then (select u.email from users u where u.id = i.owner_id) end";
  const asker = '(select u.email from users u where u.id = i.asker_id)';

  const proposals = await db.query<{ key: string; title: string; ws: string; owner: string | null; asker: string | null; created_at: Date }>(
    `select i.key, i.title, w.slug as ws, ${owner} as owner, ${asker} as asker, i.created_at from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where i.org_id = $1 and ${team} and ${ROOT} = 'proposal' and i.class = 'not-started' order by i.key`,
    [orgId],
  );
  for (const r of proposals) out.push({ kind: 'vantage proposal', ref: r.key, title: `${r.key} ${r.title}`, reason: `Accept or decline the plan change ${r.key}: ${r.title}. Its diff is at ${r.key}#diff.`, by: email(r.asker), at: r.created_at, approvers: r.owner ? [r.owner] : [], url: itemUrl(r.ws, r.key) });

  const reviews = await db.query<{ key: string; title: string; ws: string; state: string; owner: string | null; asker: string | null; state_since: Date }>(
    `select i.key, i.title, w.slug as ws, i.state, ${owner} as owner, ${asker} as asker, i.state_since from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and ${team} and ${ROOT} not in ('proposal', 'request') and i.class <> 'done'
        and exists (select 1 from jsonb_array_elements(k.definition -> 'moves') m where m ->> 'from' = i.state and coalesce((m ->> 'approval')::boolean, false)) order by i.key`,
    [orgId],
  );
  for (const r of reviews) out.push({ kind: 'vantage review', ref: r.key, title: `${r.key} ${r.title}`, reason: `${r.key} waits in ${r.state} for a review: ${r.title}.`, by: email(r.asker), at: r.state_since, approvers: r.owner ? [r.owner] : [], url: itemUrl(r.ws, r.key) });

  const exceptions = await db.query<{ number: number; scope: string; reason: string; ends: string | null; asked_by: string | null; asked_at: Date; steward: string | null }>(
    "select e.number, e.scope, e.reason, e.ends::text as ends, e.asked_by, e.asked_at, s.steward from standard_exceptions e left join scopes s on s.org_id = e.org_id and s.id = e.scope where e.org_id = $1 and e.state = 'requested' order by e.number",
    [orgId],
  );
  for (const e of exceptions) {
    const name = scopeName(e.scope);
    out.push({ kind: 'vantage exception', ref: String(e.number), title: `exceptions/${e.number} in ${name}`, reason: `Grant or refuse exceptions/${e.number} in ${name}${e.ends ? ` until ${e.ends}` : ''}: ${e.reason}`, by: email(e.asked_by), at: e.asked_at, approvers: email(e.steward) ? [email(e.steward)!] : [], url: `${hub}/program/${encodeURIComponent(name)}` });
  }

  const conflicts = await db.query<{ number: number; scope: string; why: string; filed_by: string | null; filed_at: Date; stewards: { steward: string | null }[] }>("select number, scope, why, filed_by, filed_at, stewards from standard_conflicts where org_id = $1 and kind = 'lines' and state = 'open' order by number", [orgId]);
  for (const c of conflicts) {
    const name = scopeName(c.scope);
    out.push({ kind: 'vantage conflict', ref: String(c.number), title: `conflicts/${c.number} in ${name}`, reason: `Rule on conflicts/${c.number} in ${name} (${RULINGS.join(', ')}): ${c.why}`, by: email(c.filed_by), at: c.filed_at, approvers: c.stewards.flatMap((s) => (email(s.steward) ? [email(s.steward)!] : [])), url: `${hub}/program/${encodeURIComponent(name)}` });
  }

  const editions = await db.query<{ scope: string; version: number; manifest: Manifest; built_at: Date }>("select scope, version, manifest, built_at from standard_editions where org_id = $1 and state = 'pending' order by scope", [orgId]);
  for (const e of editions) {
    const name = scopeName(e.scope);
    out.push({ kind: 'vantage edition', ref: `${name}@${e.version}`, title: `${e.manifest.name || name}: edition ${e.version}`, reason: `Edition ${e.version} of the standard for ${name} waits for its steward to publish it.`, by: undefined, at: e.built_at, approvers: email(e.manifest.steward) ? [email(e.manifest.steward)!] : [], url: `${hub}/program/${encodeURIComponent(name)}` });
  }
  return out;
}

/** The kind of an approval key and what it names, or undefined when the key is not one of Vantage's. */
export function parseApprovalKey(key: string): { org: string; kind: ApprovalKind; ref: string } | undefined {
  const m = /^vantage\/([^/]+)\/(proposal|exception|conflict|edition|review)\/(.+)$/.exec(key);
  return m ? { org: m[1]!, kind: `vantage ${m[2]}` as ApprovalKind, ref: m[3]! } : undefined;
}

/** The records one organization writes into the estate's approvals kind. */
export async function approvalsOf(db: Db, orgId: string, hub: string, setting: ApprovalsSetting): Promise<Entity[]> {
  const org = (await db.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]?.slug;
  if (!org) return [];
  const person = (e: string): string => setting.person.replaceAll('{email}', e);
  return (await waitsOf(db, orgId, hub)).map((w) => ({
    blueprint: setting.blueprint,
    key: `${APPROVAL_KEY}/${org}/${w.kind.slice('vantage '.length)}/${w.ref}`,
    title: w.title,
    fields: { source: 'vantage', kind: w.kind, decision: 'pending', reason: w.reason, ...(w.by ? { requested_by: w.by } : {}), requested_at: w.at.toISOString(), url: w.url },
    relations: { requester: w.by ? person(w.by) : null, approvers: [...new Set(w.approvers)].sort().map(person) },
  }));
}

export interface Decision {
  readonly decision: 'approve' | 'decline';
  readonly note?: string | undefined;
  /** For a conflict: change, narrow, or exception. */
  readonly ruling?: string | undefined;
}

/** A header line set to a value in a text's front matter, added when the header lacks it. */
function withHeader(text: string, name: string, value: string): string {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!m) throw badRequest('the text has no header to set');
  const lines = m[1]!.split('\n').filter((l) => !l.startsWith(`${name}:`));
  return `---\n${[...lines, `${name}: ${JSON.stringify(value)}`].join('\n')}\n---\n${text.slice(m[0].length)}`;
}

/**
 * Decides one approval as the person `p`, by the act it stands for: accept
 * or decline a proposal, grant or refuse an exception, rule on a conflict,
 * publish an edition, or pass a review. Each refuses what the hub refuses
 * there; an agent is refused every one.
 */
export async function decideApproval(ctx: AppContext, p: Principal, key: string, d: Decision): Promise<string> {
  const k = parseApprovalKey(key);
  const org = (await ctx.db.query<{ slug: string }>('select slug from orgs where id = $1', [p.orgId]))[0]?.slug;
  if (!k || k.org !== org) throw badRequest(`${key} is not an approval of this organization; its key is vantage/<organization>/<proposal|exception|conflict|edition|review>/<ref>`);
  const note = d.note?.trim() || undefined;
  if (k.kind === 'vantage proposal') {
    const answer = d.decision === 'approve' ? await move(ctx, p, k.ref, { to: '', accept: true, note }, undefined) : await move(ctx, p, k.ref, { to: 'declined', note: note ?? 'Declined in the catalog.' }, undefined);
    return answer.line;
  }
  if (k.kind === 'vantage review') {
    if (d.decision === 'decline') throw badRequest(`a review is declined on ${k.ref} itself, by the move its lifecycle gives; open it on the hub`);
    const to = (await ctx.db.query<{ to: string }>(
      "select m ->> 'to' as to from item_keys x join items i on i.id = x.item_id join item_kinds k on k.id = i.kind_id, jsonb_array_elements(k.definition -> 'moves') m where x.org_id = $1 and x.key = $2 and m ->> 'from' = i.state and coalesce((m ->> 'approval')::boolean, false) limit 1",
      [p.orgId, k.ref],
    ))[0]?.to;
    if (!to) throw badRequest(`${k.ref} no longer waits on a review`);
    return (await move(ctx, p, k.ref, { to, note }, undefined)).line;
  }
  if (k.kind === 'vantage exception') {
    const n = Number(k.ref);
    const now = await wholeException(ctx, p, n);
    return (await rewriteException(ctx, p, n, withHeader(now.text, 'state', d.decision === 'approve' ? 'granted' : 'revoked'), 'api')).message;
  }
  if (k.kind === 'vantage conflict') {
    if (d.decision === 'decline') throw badRequest(`a conflict is ruled, never declined: approve it with a ruling (${RULINGS.join(', ')}) and a note`);
    if (!d.ruling) throw badRequest(`a ruling names one of ${RULINGS.join(', ')}`);
    if (!note) throw badRequest('a ruling carries a note: what changes, which line narrows, or which exception stands');
    const c = await conflictOf(ctx.db, p.orgId, Number(k.ref));
    if (!c) throw badRequest(`no conflicts/${k.ref}`);
    const text = withHeader(withHeader(await conflictText(ctx.db, p.orgId, c), 'ruling', d.ruling), 'note', note);
    return (await ruleConflict(ctx, p, c.number, text, 'api')).message;
  }
  if (d.decision === 'decline') throw badRequest('an edition is built from its records and published or left to wait; change a record to change it');
  const name = k.ref.slice(0, k.ref.lastIndexOf('@'));
  return publishEdition(ctx, p, scopeName(scopeKey(name)), await personOf(ctx.db, p));
}
