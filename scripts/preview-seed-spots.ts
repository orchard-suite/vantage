/**
 * The preview hub's dark spots (VAN-0004): the diagram of the till's code,
 * with a page about half of it and the commits behind it, and the hub's own
 * look at what is missing, so Beacon's Library shows its three shares and
 * Upkeep holds a card to answer. Runs last: the cards it files take
 * numbers, and the guide's pictures name items by theirs.
 */
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { darkSpot } from '../packages/hub/src/insights/detectors/dark-spot.ts';
import { runDetectors } from '../packages/hub/src/insights/run.ts';
import { ingestBatch } from '../packages/hub/src/sources/ingest.ts';
import { sourceById } from '../packages/hub/src/sources/repo.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

type Call = (method: string, path: string, body?: unknown) => Promise<unknown>;

/** How many commits the till has, and the name of its nth. */
const SALES = 24;
const sha = (name: string, n: number): string => `${name}${n}`.padStart(7, 'a');

const TILL = `title: Till and labels
docs: { kind: system, repository: github.com/acme/till }
nodes:
  - { name: Till, type: app }
  - { name: Price cache, type: cache }
  - { name: Label printer, type: service }
  - { name: Refund queue, type: queue }
  - { name: Sales ledger, type: database }
relations:
  - { from: till, to: price-cache, label: reads a price }
  - { from: till, to: refund-queue, label: sends a refund }
  - { from: till, to: sales-ledger, label: writes a sale }
  - { from: price-cache, to: label-printer, label: sends a new price }
evidence:
  - { to: till, files: [src/till/], commit: ${sha('b', SALES)} }
  - { to: price-cache, files: [src/prices/], commit: ${sha('b', SALES)} }
  - { to: sales-ledger, files: [src/ledger/], commit: ${sha('b', SALES)} }
views:
  - { id: parts, title: The parts of the till }
  - { id: guide, kind: doc, title: How the till works, file: pages/guide.md }
`;
const GUIDE = '## Sell something {#sell}\n\nThe [[till]] asks the [[price-cache]] for a price, and writes the sale to the [[sales-ledger]].\n';

export async function seedSpots(t: TestApp, call: Call, space: string, who: { readonly ada: string; readonly bob: string }): Promise<void> {
  await call('POST', `/workspaces/${space}/documents`, { name: 'Till and labels', yaml: TILL, assets: { 'pages/guide.md': GUIDE } });
  const { id } = (await call('POST', `/workspaces/${space}/connectors`, { name: 'Till code', slug: 'till-code', connector: 'push', clientId: 'c-till' })) as { id: string };
  const code = (repository: string, name: string, email: string, path: string, n: number) => ({
    repository,
    branch: 'main',
    head: sha(name, n),
    counted: true,
    commits: Array.from({ length: n }, (_, i) => ({ sha: sha(name, i + 1), at: new Date(Date.now() - (n - i) * 86_400_000).toISOString(), title: 'Keep a price', author: { email }, files: [{ path }] })),
  });
  const changes = [code('github.com/acme/till', 'b', who.bob, 'src/till/sell.ts', SALES), code('github.com/acme/labels', 'c', who.ada, 'src/print.ts', 6)];
  const observed = new Date();
  // Kept as the hub keeps a push, and not left to its worker, whose own look would find more than this seed is about.
  await ingestBatch(t.ctx, { source: (await sourceById(t.ctx.db, id))!, batch: { source: 'till-code', observed: observed.toISOString(), partial: true, entities: [], relations: [], changes }, trigger: 'push', startedAt: observed, jobId: null, who: 'connector-client:c-till' });
  const [at] = await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [space]);
  // This space's own cards alone: an area's would be filed in whichever list of insights is there first.
  await runDetectors(t.ctx, DEFAULT_ORG, 'net', [{ ...darkSpot, detect: (f) => darkSpot.detect(f).filter((x) => x.home?.workspaceId === at!.id) }]);
}
