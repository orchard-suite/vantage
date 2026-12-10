/**
 * The preview hub's connectors and drift (VAN-5048 point 4): a dozen
 * connectors across the workspaces, most reading fine, two failing for a
 * day or more, one waiting for approval, one stopped, and one that never
 * read; a document whose boxes disagree with what was read; and one
 * publication. Reads are written as the runner would record them.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { recordRun } from '../packages/hub/src/sources/repo.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const HOUR = 3_600_000;

/** name, kind, workspace, approval, then each read as hours ago and whether it failed. */
const CONNECTORS: readonly (readonly [string, string, string, 'approved' | 'pending' | 'stopped', readonly (readonly [number, string?])[]])[] = [
  ['Shop repo', 'github', 'beacon', 'approved', [[2], [8], [14]]],
  ['Checkout repo', 'github', 'beacon', 'approved', [[1], [7]]],
  ['Shop board', 'jira', 'beacon', 'approved', [[3, 'jira answered 401: the token was revoked'], [9, 'jira answered 401: the token was revoked'], [27, 'jira answered 401: the token was revoked'], [33]]],
  ['Shop cluster', 'kubernetes', 'beacon', 'approved', [[1], [2], [3]]],
  ['Comet repo', 'github', 'comet', 'approved', [[4], [10]]],
  ['Comet cloud', 'azure', 'comet', 'approved', [[5, 'the subscription answered 403 for Microsoft.Web/sites'], [11]]],
  ['Comet edge', 'cloudflare', 'comet', 'pending', []],
  ['Platform catalog', 'orrery', 'platform', 'approved', [[1], [6]]],
  ['Platform cluster', 'kubernetes', 'platform', 'approved', [[2], [3]]],
  ['Platform repo', 'github', 'platform', 'approved', [[6]]],
  ['Payments cloud', 'azure', 'payments', 'stopped', [[70]]],
  ['Payments board', 'jira', 'payments', 'approved', []],
];

export async function seedConnectors(t: TestApp, call: Call, ada: { readonly id: string; readonly headers: Record<string, string> }): Promise<void> {
  const spaces = new Map((await t.ctx.db.query<{ id: string; slug: string }>('select id, slug from workspaces where org_id = $1', [DEFAULT_ORG])).map((w) => [w.slug, w.id]));
  let n = 0;
  for (const [name, kind, space, approval, reads] of CONNECTORS) {
    const id = `pv-${name.toLowerCase().replace(/\s+/g, '-')}`;
    await t.ctx.db.query("insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, every_minutes, enabled, approval, created_by) values ($1, $2, $3, $4, $1, $5, '{}', 'preview-client', 60, true, $6, $7)", [id, DEFAULT_ORG, spaces.get(space), name, kind, approval, ada.id]);
    for (const [ago, error] of [...reads].reverse()) {
      const started = new Date(Date.now() - ago * HOUR);
      await recordRun(t.ctx.db, { id: `${id}-${n++}`, orgId: DEFAULT_ORG, source_id: id, job_id: null, trigger: 'push', status: error ? 'failed' : 'ok', started_at: started, finished_at: new Date(started.getTime() + 40_000), counts: error ? {} : { entities: 40 + (n % 7) * 9, relations: 12 + (n % 5) * 4 }, warnings: [], error: error ?? null });
    }
  }
  await call(ada.headers, 'POST', '/workspaces/beacon/publications', { name: 'To the wiki', document: 'beacon-map', formats: ['png'], target: 'webhook', config: { url: 'https://wiki.example.com/in' } });
}

/** Drift on two of Beacon's documents, written after the worker's last pass, which would write its own report over it. */
export async function seedDrift(t: TestApp): Promise<void> {
  await t.ctx.db.query(
    `insert into drift_reports (org_id, document_id, version_id, report, counts)
     select d.org_id, d.id, d.head_version_id, '{}', $2::jsonb from documents d join workspaces w on w.id = d.workspace_id
      where w.slug = 'beacon' and d.org_id = $1 and d.name not ilike '%kind%' order by d.created_at limit 2
     on conflict (document_id) do update set counts = excluded.counts`,
    [DEFAULT_ORG, JSON.stringify({ declaredNotObserved: 2, observedNotDeclared: 3, factMismatch: 1 })],
  );
}
