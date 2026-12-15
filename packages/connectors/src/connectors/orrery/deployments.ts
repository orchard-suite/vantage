/**
 * Deployments from an Orrery catalog (VAN-3059): each deployment that ended
 * of the blueprint (`sw_deployment` by default) the catalog recorded within
 * the window, as the commit it ran, the repository that commit is in, the
 * environment, and when it finished. The repository is its `app`
 * relation's `repo_url`, where the revision lives, else its `service`
 * relation's `repository_url` (an infrastructure apply is recorded so,
 * VAN-3171 point 6), else the deployment's
 * own `repository` relation, its key's first segment mapped to a host by
 * `hosts` (`github/acme/shop` is github.com/acme/shop; a segment with a dot
 * is a host already); the
 * environment is its `environment_name`, else its app's `environment`
 * relation. A repository is named host/owner/name, as the git connector
 * names it. A deployment whose repository or environment
 * cannot be read is left out and counted. The binding's `tiers` maps each
 * environment's name to the tier a delivery path names (VAN-3171), once;
 * a name it does not map is sent with no tier, and the hub lists it on
 * the run. A deployment whose own `url` is a run of the catalog's actions
 * carries who approved that run, read from its `it_approval` record, so a
 * gate whose role the approver holds is met by it (VAN-3171 point 5).
 */
import { z } from 'zod';
import type { Deployment } from '../../batch.ts';
import { fetchJsonTagged, type ConnectorContext } from '../../connector.ts';
import type { OrreryEntity, OrreryRef } from './entity.ts';
import { orreryEntityId } from './entity.ts';

export const OrreryDeploymentsSchema = z
  .object({
    blueprint: z.string().min(1).default('sw_deployment').describe('The blueprint deployments are recorded as'),
    days: z.number().int().min(1).max(365).default(30).describe('How far back to read, by when each finished'),
    hosts: z
      .record(z.string(), z.string().min(1))
      .default({ github: 'github.com', gitlab: 'gitlab.com' })
      .describe("A repository key's first segment to the host the git connector names it under; a self-hosted forge sets its own"),
    tiers: z
      .record(z.string().min(1).max(100), z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, 'a tier is lower case letters, digits, and dashes'))
      .default({})
      .describe('Each environment name the catalog uses to the tier a delivery path names: { prod: production, uat: test }. A name that is a tier already needs no entry'),
  })
  .strict();

export type OrreryDeployments = z.output<typeof OrreryDeploymentsSchema>;

interface Page {
  entities: OrreryEntity[];
  total: number;
}

const SHA = /^[0-9a-f]{40,64}$/;

/** host/owner/name from a repository entity's key: its first segment is a forge, mapped by hosts, or a host when it has a dot. */
export function repositoryFromKey(key: string, hosts: Readonly<Record<string, string>>): string | undefined {
  const [first, ...rest] = key.split('/');
  if (!first || rest.length < 2) return undefined;
  const host = first.includes('.') ? first : hosts[first];
  return host ? `${host}/${rest.join('/')}` : undefined;
}

/** host/owner/name from a repository URL, https or ssh, with or without `.git`; undefined when it is not one. */
export function repositoryOf(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const ssh = /^git@([^:]+):(.+?)(?:\.git)?\/?$/.exec(url);
  if (ssh) return `${ssh[1]}/${ssh[2]}`;
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\.git$/, '').replace(/^\/+|\/+$/g, '');
    return path.split('/').length >= 2 ? `${u.host}/${path}` : undefined;
  } catch {
    return undefined;
  }
}

type Read = (blueprint: string, fields: readonly string[], filter?: Record<string, unknown>) => Promise<OrreryEntity[]>;

/** Every entity of a blueprint that matches the filter, page by page, with only these fields. */
function reader(ctx: ConnectorContext<{ pageSize: number }>, base: string, headers: Record<string, string>): Read {
  return async (blueprint, fields, filter) => {
    const out: OrreryEntity[] = [];
    for (let offset = 0; ; ) {
      const q = new URLSearchParams({ blueprint, limit: String(ctx.config.pageSize), offset: String(offset), fields: fields.join(',') });
      if (filter) q.set('filter', JSON.stringify(filter));
      const page = (await fetchJsonTagged<Page>(ctx, `${base}/v1/entities?${q}`, { headers })).body;
      out.push(...page.entities);
      offset += page.entities.length;
      if (page.entities.length === 0 || offset >= page.total) return out;
    }
  };
}

/** The tier a binding maps an environment's name to, its keys read in any case. */
export function tierOf(tiers: Readonly<Record<string, string>>, name: string): string | undefined {
  for (const [k, v] of Object.entries(tiers)) if (k.toLowerCase() === name) return v;
  return undefined;
}

/** The entities of a blueprint with these keys, a page of keys at a time. */
async function readKeys(read: Read, blueprint: string, fields: readonly string[], keys: readonly string[]): Promise<OrreryEntity[]> {
  const out: OrreryEntity[] = [];
  for (let i = 0; i < keys.length; i += KEYS_PER_READ) out.push(...(await read(blueprint, fields, { field: '$key', op: 'in', value: keys.slice(i, i + KEYS_PER_READ) })));
  return out;
}

const KEYS_PER_READ = 100;

/** A run of the catalog's own actions, by its id, from the address a deployment names. */
export function actionRunOf(url: unknown, web: string): string | undefined {
  if (typeof url !== 'string' || !url.startsWith(`${web}/actions/runs/`)) return undefined;
  const id = url.slice(web.length + '/actions/runs/'.length).split(/[/?#]/)[0];
  return id && /^[A-Za-z0-9_-]+$/.test(id) ? id : undefined;
}

/** Who approved the action run each deployment names, by the deployment's id: the approvers its `it_approval` record keeps, when it was approved. */
async function approvalsOf(read: Read, rows: readonly OrreryEntity[], web: string): Promise<Map<string, { by: string; at: string }[]>> {
  const runOf = new Map<string, string>();
  for (const d of rows) {
    const run = actionRunOf(d.fields.url, web);
    if (run) runOf.set(orreryEntityId(d), `orrery/run/${run}`);
  }
  const out = new Map<string, { by: string; at: string }[]>();
  if (!runOf.size) return out;
  const decided = new Map<string, { by: string; at: string }[]>();
  for (const a of await readKeys(read, 'it_approval', ['decision', 'approved_by', 'decided_by', 'decided_at'], [...new Set(runOf.values())])) {
    const at = a.fields.decided_at;
    if (a.fields.decision !== 'approved' || typeof at !== 'string' || Number.isNaN(Date.parse(at))) continue;
    const by = Array.isArray(a.fields.approved_by) && a.fields.approved_by.length ? a.fields.approved_by : [a.fields.decided_by];
    decided.set(a.key, by.filter((x): x is string => typeof x === 'string' && x.includes('@')).slice(0, 20).map((x) => ({ by: x.toLowerCase(), at: new Date(at).toISOString() })));
  }
  for (const [id, key] of runOf) {
    const by = decided.get(key);
    if (by?.length) out.set(id, by);
  }
  return out;
}

const first = (e: OrreryEntity, relation: string): OrreryRef | undefined => (e.relations[relation] ?? []).find((r) => !r.restricted);

/** The deployments in the window that ended, succeeded or failed, each with its repository and environment. */
export async function readDeployments(ctx: ConnectorContext<{ pageSize: number }>, base: string, headers: Record<string, string>, web: string, opts: OrreryDeployments): Promise<Deployment[]> {
  const read = reader(ctx, base, headers);
  const rows = await read(opts.blueprint, ['status', 'revision', 'deployed_at', 'environment_name', 'url'], { and: [{ field: 'status', op: 'in', value: ['succeeded', 'failed'] }, { field: 'deployed_at', op: 'within', value: `${opts.days}d` }] });
  // The apps and services deployments point at, by blueprint, for their repository and environment.
  const wanted = new Map<string, Set<string>>();
  for (const d of rows) {
    for (const r of [first(d, 'app'), first(d, 'service')]) if (r) wanted.set(r.blueprint, (wanted.get(r.blueprint) ?? new Set()).add(r.key));
  }
  const linked = new Map<string, OrreryEntity>();
  for (const [blueprint, keys] of wanted) {
    for (const e of await readKeys(read, blueprint, ['repo_url', 'repository_url'], [...keys])) linked.set(orreryEntityId(e), e);
  }
  const approvals = await approvalsOf(read, rows, web);
  const out: Deployment[] = [];
  let skipped = 0;
  for (const d of rows) {
    const repo = first(d, 'repository');
    const app = first(d, 'app');
    const appEntity = app ? linked.get(orreryEntityId(app)) : undefined;
    const service = first(d, 'service');
    const serviceEntity = service ? linked.get(orreryEntityId(service)) : undefined;
    // The app's source is where a deployment's revision lives; a repository relation can tie it to another by name.
    const repository = repositoryOf(appEntity?.fields.repo_url) ?? repositoryOf(serviceEntity?.fields.repository_url) ?? (repo && repositoryFromKey(repo.key, opts.hosts));
    const envRef = appEntity ? first(appEntity, 'environment') : undefined;
    const environment = (typeof d.fields.environment_name === 'string' && d.fields.environment_name) || envRef?.key;
    const sha = d.fields.revision;
    const at = d.fields.deployed_at;
    if (!repository || !environment || typeof sha !== 'string' || !SHA.test(sha) || typeof at !== 'string' || Number.isNaN(Date.parse(at))) {
      skipped++;
      continue;
    }
    const name = environment.toLowerCase();
    const tier = tierOf(opts.tiers, name);
    const approved = approvals.get(orreryEntityId(d));
    out.push({ id: orreryEntityId(d), repository, environment: name, ...(tier ? { tier } : {}), ...(approved?.length ? { approvals: approved } : {}), sha, at: new Date(at).toISOString(), status: d.fields.status === 'failed' ? 'failed' : 'succeeded', url: `${web}/entities/${encodeURIComponent(d.blueprint)}/${d.key.split('/').map(encodeURIComponent).join('/')}` });
  }
  ctx.log.info('orrery deployments read', { blueprint: opts.blueprint, days: opts.days, read: rows.length, kept: out.length, skipped });
  return out;
}
