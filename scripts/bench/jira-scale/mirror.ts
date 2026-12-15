/**
 * Mirror sync throughput (VAN-3076), through the hub's real connector door:
 * the bench stands in for the identity provider (a JWKS it serves, tokens it
 * signs) and for the pool's run, so every ticket and file goes the way a
 * jira-mirror connector's would. It sends each file to the drop, pushes the
 * tickets in the slices a run sends, and times until the worker has written
 * them; then it changes some of them and times the incremental pass.
 */
import { randomBytes } from 'node:crypto';
import { hubFiles, splitBatch, type Batch, type Ticket } from '../../../packages/connectors/src/index.ts';
import { silentLogger } from '../../../packages/hub/src/log.ts';
import { servedIssuer, type ServedIssuer } from '../../../packages/hub/src/testing.ts';

export { servedIssuer as benchIssuer };
import type { Db } from '../../../packages/hub/src/db/db.ts';
import type { Person } from '../../scenario/door.ts';
import { fileBytes, tickets, type Plan, type Project } from './tickets.ts';

export const BENCH_AUDIENCE = 'api://vantage-bench';
const CLIENT = 'bench-jira-mirror';

export interface MirrorThroughput {
  readonly tickets: number;
  readonly comments: number;
  readonly files: number;
  readonly fileBytes: number;
  readonly fileSeconds: number;
  readonly pushes: number;
  /** From the first push to the last ticket written. */
  readonly ticketSeconds: number;
  readonly changed: number;
  readonly changeSeconds: number;
}

const MAPPING = (key: string): string => `
state: Status
states:
  ${key}: { To Do: open, In Progress: doing, In Review: review, Done: done, "Won't Do": dropped }
owner: Assignee
labels:
  Priority: ~
  Issue Type: ~
  Labels: ~
`;

/** Waits until every ingest job queued for the connector is written; answers the seconds since `from`. */
async function written(db: Db, sourceId: string, from: number): Promise<number> {
  for (;;) {
    const [r] = await db.query<{ open: number; failed: number }>("select count(*) filter (where state in ('queued', 'running'))::int as open, count(*) filter (where state = 'failed')::int as failed from jobs where kind = 'ingest' and payload->>'sourceId' = $1", [sourceId]);
    if (r!.failed) throw new Error(`${r!.failed} pushes of the mirror failed`);
    if (!r!.open) return (performance.now() - from) / 1000;
    await Bun.sleep(250);
  }
}

/** Mirrors one generated project into a new workspace and times it, then times a pass that changes `changes` of its tickets. */
export async function mirrorSync(hubUrl: string, lead: Person, db: Db, issuer: ServedIssuer, plan: Plan, project: Project, pool: Uint8Array, changes: number): Promise<MirrorThroughput> {
  const ws = await lead.call<{ slug: string; id: string }>('POST', '/workspaces', { name: project.name });
  await lead.call('POST', `/workspaces/${ws.slug}/documents`, { yaml: `title: ${project.name}\nkind:\n  prefix: ${project.key}\n  name: ${project.name}\n  base: work-item\nviews: []\n` });
  const sourceId = `bench-mirror-${randomBytes(4).toString('hex')}`;
  await db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config, approval) values ($1, 'default', 'Jira mirror', 'jira-mirror', $2, 'jira', $3, $4, 'approved')", [sourceId, ws.id, CLIENT, JSON.stringify({ url: 'https://tracker.example.com', project: project.key, email: 'bot@example.com', token: 'https://vault.example.com/secrets/jira' })]);
  await lead.call('PUT', `/workspaces/${ws.slug}/mirror`, { connector: 'jira', kind: project.key, mapping: MAPPING(project.key) });
  const auth = `Bearer ${await issuer.sign(CLIENT)}`;
  const base = `${hubUrl}/api/v1/connector/${sourceId}`;

  // Files first, as a run sends them, each named by its hash.
  const drop = hubFiles((url, init = {}) => fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), authorization: auth } }), `${base}/files`, silentLogger);
  const all = [...tickets(plan, project)];
  const f0 = performance.now();
  let fileBytesSent = 0;
  const sent: Ticket[] = [];
  for (const t of all) {
    const attachments: Ticket['attachments'] = [];
    for (const f of t.files) {
      const sha = await drop.put(new Blob([fileBytes(f, pool)]).stream(), f.contentType);
      fileBytesSent += f.size;
      attachments.push({ ...t.attachments.find((a) => a.id === f.id)!, sha256: sha });
    }
    const { files: _files, ...wire } = t;
    sent.push({ ...wire, attachments });
  }
  const fileSeconds = (performance.now() - f0) / 1000;

  const push = async (batch: Batch): Promise<number> => {
    const slices = splitBatch(batch);
    for (const s of slices) {
      const res = await fetch(`${base}/batches`, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(s) });
      if (res.status !== 202) throw new Error(`push refused: ${res.status} ${(await res.text()).slice(0, 200)}`);
    }
    return slices.length;
  };
  const batch = (ts: readonly Ticket[]): Batch => ({ source: 'jira', observed: new Date().toISOString(), partial: true, entities: [], relations: [], tickets: [...ts] });
  const t0 = performance.now();
  const pushes = await push(batch(sent));
  const ticketSeconds = await written(db, sourceId, t0);

  // The incremental pass: some tickets move on and gain a comment, as a later run reads them.
  const moved = sent.slice(0, changes).map((t) => ({ ...t, updated: new Date().toISOString(), fields: { ...t.fields, Status: { type: 'choice' as const, values: ['Done'] } }, comments: [...t.comments, { id: `${t.key}-later`, at: new Date().toISOString(), text: 'Shipped in the bench.' }] }));
  const c0 = performance.now();
  await push(batch(moved));
  const changeSeconds = await written(db, sourceId, c0);
  return { tickets: sent.length, comments: sent.reduce((n, t) => n + t.comments.length, 0), files: all.reduce((n, t) => n + t.files.length, 0), fileBytes: fileBytesSent, fileSeconds, pushes, ticketSeconds, changed: moved.length, changeSeconds };
}
