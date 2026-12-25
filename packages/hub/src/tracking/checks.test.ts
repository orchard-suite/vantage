/** Named checks (VAN-3063, VAN-3064): a stage names a check, the http connector it names is handed the calls due, and an answer is an event that walks the item. */
import { describe, expect, test } from 'bun:test';
import { httpConnector } from '@vantage/connectors';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { servedConfig } from '../scopes/catalog.ts';
import { sourceById } from '../sources/repo.ts';
import { findItem } from './access.ts';
import { move, put } from './write.ts';
import { fileStep } from './step-ask.ts';
import { kindOf } from './kinds.ts';
import { parseDocumentText } from '@vantage/model';

const QA = `title: QA roadmap
kind:
  prefix: QA
  name: QA roadmap
  lifecycle: flow
  checks:
    signoff: { connector: qa, path: '/runs/{{key}}?at={{commit}}', read: $.status, pass: [passed] }
views:
  - id: flow
    kind: lifecycle
    title: How QA work moves
    states:
      - { id: planned, text: Planned, class: not-started }
      - { id: building, text: Building, class: in-progress }
      - { id: delivery, text: In delivery, class: in-progress }
      - { id: tested, text: Tested, class: in-progress, evidence: [{ check: signoff }] }
      - { id: shipped, text: Shipped, class: done, evidence: [{ release: '**' }] }
    moves:
      - { from: planned, to: building, label: work starts, who: [proof] }
      - { from: building, to: planned, label: work stops, who: [proof] }
      - { from: planned, to: delivery, label: report done, who: [author], needs: [note] }
      - { from: building, to: delivery, label: report done, who: [author], needs: [note] }
      - { from: delivery, to: tested, label: tested, who: [proof] }
      - { from: tested, to: shipped, label: released, who: [proof] }
`;
const SHOP = 'github.com/acme/shop';
const sha = (c: string): string => c.repeat(40);

const seed = world(
  async (t) => {
    const me = await t.bearer('author', { admin: true });
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: QA }) })).status).toBe(201);
    const git = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
    const qa = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'QA', slug: 'qa', connector: 'http', clientId: 'c-qa', config: { url: 'https://qa.example.test/api' } }) });
    expect(qa.status).toBe(201);
    return { me, git: git.body['id'] as string, qa: qa.body['id'] as string };
  },
  { connectors: [httpConnector] },
);

async function seeded() {
  const t = await seed({ connectors: [httpConnector] });
  const { me, git, qa } = t.made;
  const batch = async (source: string, client: string, body: Record<string, unknown>): Promise<string[]> => {
    const res = await t.json(`/api/v1/connector/${source}/batches`, { method: 'POST', headers: await t.connector(client), body: JSON.stringify({ partial: true, entities: [], ...body }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
    return (await t.ctx.db.query<{ warnings: string[] }>('select warnings from source_runs where source_id = $1 order by finished_at desc limit 1', [source]))[0]?.warnings ?? [];
  };
  const push = (c: string, at: string): Promise<string[]> => batch(git, 'c-git', { changes: [{ repository: SHOP, branch: 'main', head: sha(c), commits: [{ sha: sha(c), at, title: `change ${c}`, files: [{ path: `src/${c}.ts` }], work: ['AUTH-1'] }] }] });
  const answer = (pass: boolean, read: string, item = 'AUTH-1', check = 'signoff'): Promise<string[]> => batch(qa, 'c-qa', { checks: [{ item, check, pass, read }] });
  const served = async () => ((await servedConfig(t.ctx, (await sourceById(t.ctx.db, qa))!)) as { checks?: unknown[] }).checks ?? [];
  const state = async () => (await findItem(t.ctx, me.principal, 'AUTH-1')).item.state;
  return { t, me, push, answer, served, state };
}

describe('a stage names a check, and its answer walks the item (VAN-3063)', () => {
  test('an item reported done is handed to the check, a pass moves it on, and every answer is an event with what it read', async () => {
    const { t, me, push, answer, served, state } = await seeded();
    await put(t.ctx, me.principal, { kind: 'QA', title: 'Checkout takes a gift card', body: '## Done when\n- The build host builds.' }, 'r1');
    await push('a', '2026-11-01T10:00:00Z');
    // Nothing waits on the check while the work is not done.
    expect(await served()).toEqual([]);
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'delivery', note: 'built' }, 'r2');
    expect(await served()).toEqual([{ item: 'AUTH-1', check: 'signoff', path: `/runs/AUTH-1?at=${SHOP}@${sha('a')}`, method: 'GET', read: '$.status', pass: ['passed'], timeout: 10 }]);

    // A fail sends it back to where it came from, marked failed (VAN-3064); the old fail never sends it back again.
    await answer(false, 'failed');
    expect(await state()).toBe('planned');
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.failed).toMatchObject({ stage: 'tested', what: 'check signoff failed', check: 'signoff' });
    expect(await served()).toEqual([]);
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'delivery', note: 'fixed the gift card' }, 'r3');
    expect(await state()).toBe('delivery');
    // A newer pass clears the mark and moves it on.
    await answer(true, 'passed');
    expect(await state()).toBe('tested');
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.failed).toBeNull();

    const events = await t.ctx.db.query<{ data: { check: string; pass: boolean; read: string; connector: string } }>("select data from item_events where type = 'checked' order by position");
    expect(events.map((e) => e.data)).toEqual([
      { type: 'checked', check: 'signoff', pass: false, read: 'failed', connector: 'qa' },
      { type: 'checked', check: 'signoff', pass: true, read: 'passed', connector: 'qa' },
    ] as never);
    await t.ctx.db.close();
  });

  test('an answer for an item or a check the hub does not have is the run\'s warning, and changes nothing', async () => {
    const { t, me, answer } = await seeded();
    await put(t.ctx, me.principal, { kind: 'QA', title: 'Refunds go back to the card', body: '## Done when\n- The build host builds.' }, 'r1');
    expect(await answer(true, 'passed', 'AUTH-9')).toContain('check signoff answered for AUTH-9, which no item is');
    expect(await answer(true, 'passed', 'AUTH-1', 'smoke')).toContain('check smoke answered for AUTH-1, whose kind declares no such check');
    expect((await t.ctx.db.query("select 1 from item_events where type = 'checked'")).length).toBe(0);
    await t.ctx.db.close();
  });
});

describe('a step names a check, and the connector it names ends it (VAN-3188)', () => {
  test('an open step is handed to its connector on every run, a pass ends it as the hub, and an answer that says the same again is kept once', async () => {
    const { t, me, answer, served } = await seeded();
    await put(t.ctx, me.principal, { kind: 'QA', title: 'Checkout takes a gift card', body: '## Done when\n- The build host builds.', owner: 'me' }, 'r1');
    await fileStep(t.ctx, me.principal, 'AUTH-1', { steps: [{ title: 'Turn the checkout flag on in the ops console', needs: 'sign-in', because: 'No tool signs in there as them.', body: 'Sign in with your own account, then do it there.', blocks: 1, check: { connector: 'qa', path: '/flags/checkout', read: '$.enabled', pass: ['true'], found: 'The checkout flag is on.' } }] }, 's1');
    const open = async () => (await findItem(t.ctx, me.principal, 'AUTH-1')).item.questions;
    const name = `step:${(await open())[0]!.id}`;
    expect(await served()).toEqual([{ item: 'AUTH-1', check: name, path: '/flags/checkout', method: 'GET', read: '$.enabled', pass: ['true'], timeout: 10 }]);
    await answer(false, 'false', 'AUTH-1', name);
    await answer(false, 'false', 'AUTH-1', name);
    expect((await open()).length).toBe(1);
    expect(await answer(true, 'true', 'AUTH-1', name)).toEqual([]);
    expect(await open()).toEqual([]);
    const events = await t.ctx.db.query<{ type: string; data: Record<string, unknown> }>("select type, data from item_events where type in ('checked', 'answered') order by position");
    expect(events.map((e) => [e.type, e.data['pass'] ?? e.data['text']])).toEqual([['checked', false], ['checked', true], ['answered', 'The checkout flag is on.']]);
    await t.ctx.db.close();
  });
});

describe('a kind declares the checks its stages name', () => {
  test('a stage that names a check the kind does not declare is refused when the kind is read', () => {
    const yaml = QA.replace('evidence: [{ check: signoff }]', 'evidence: [{ check: smoke }]');
    expect(() => kindOf(parseDocumentText(yaml).document!)).toThrow('state tested names check smoke, which kind QA roadmap does not declare');
    expect(kindOf(parseDocumentText(QA).document!)?.checks?.['signoff']?.connector).toBe('qa');
  });
});
