/** The showcase net (VAN-3143): a done item with pieces is owed one page, a loose single item only with a picture; the job fires once per item when the work rests, and a person's page wins. */
import { describe, expect, test } from 'bun:test';
import type { Principal } from '../auth/principal.ts';
import type { HttpError } from '../http.ts';
import { linkCommits } from '../tracking/commits.ts';
import { findItem } from '../tracking/access.ts';
import { find, get } from '../tracking/read.ts';
import { showcase } from '../tracking/showcase.ts';
import { showcasesOf } from '../tracking/showcases.ts';
import { tick } from '../tracking/tick.ts';
import { itemPart } from '../text/items.ts';
import { undoRun } from '../tracking/undo.ts';
import { attach, hold, link, move, note, put } from '../tracking/write.ts';
import { recentRuns } from '../desk/acts.ts';
import { deliveriesOf } from '../desk/delivery.ts';
import { seeded } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { SHOWCASE_RETRY_MINUTES, showcasePass } from './showcase.ts';
import { endsPass } from './ends.ts';
import { forgetRuns } from './meter.ts';

const KINDS = 'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item, parts: [SW, PLAN] }\nviews: []\n';
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const REPO = 'github.com/acme/shop';
const PAGE = '<!doctype html><title>Prices</title><p>Prices now answer from a cache.</p>';
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const minutes = (n: number): Date => new Date(Date.now() + n * 60_000);

async function world() {
  const s = await seeded();
  const { t, ada } = s;
  const p = ada.principal;
  for (const yaml of [WORK, KINDS]) expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const install = await installJob(t.ctx, p, { workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'showcase' } });
  await switchInstall(t.ctx, p, install.id, true);
  let n = 0;
  const key = (): string => `k${(n += 1)}`;
  /** Finishes an item: a work item by its holder, a roadmap item on a person's word unless its proof already shipped it. */
  const finish = async (item: string): Promise<void> => {
    if ((await findItem(t.ctx, p, item)).item.class === 'done') return;
    if ((await findItem(t.ctx, p, item)).kind.address.endsWith('/shop-plan')) return void (await move(t.ctx, p, item, { to: 'reported', note: 'done' }, key()));
    await move(t.ctx, p, item, { to: 'doing' }, key());
    await hold(t.ctx, p, item, 'me', key());
    await move(t.ctx, p, item, { to: 'done' }, key());
  };
  const card = async (item: string) => {
    const [c] = await get(t.ctx, p, [item]);
    if (!c || !('card' in c)) throw new Error('no card');
    return c.card;
  };
  const fires = () => t.ctx.db.query<{ run: string; key: string; cause: { showcase: { item: string; version: string } }; event: { data: { trigger: Record<string, unknown> } } }>("select run, key, cause, event from job_fires where key like 'showcase:%' order by at, id");
  /** The job's agent, acting under a run the install fired. */
  const job = (run: string): Principal => ({ ...asPerson(p), run, surface: 'mcp', agent: { id: 'tidy-up', label: 'Tidy up' }, background: { kind: 'routine', ref: install.id } });
  const page = (item: string, who: Principal, name = 'showcase.html') => attach(t.ctx, who, item, { name, contentType: 'text/html', body: new TextEncoder().encode(PAGE) }, key());
  const due = async (): Promise<string[]> => (await find(t.ctx, p, { showcase: 'due' })).rows.map((r) => r.key).sort();
  return { ...s, p, install, key, finish, fires, job, page, due, card };
}

describe('which done items are owed a showcase', () => {
  test('an item with pieces is owed one; its single pieces are told there; a loose single item only with a picture', async () => {
    const s = await world();
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices answer fast' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Cache the price list', parent: 'SW-1' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Empty the cache on a change', parent: 'SW-1' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Fix the footer link' }, s.key());
    for (const k of ['SW-2', 'SW-4']) await s.finish(k);
    expect(await s.due()).toEqual([]);

    // Its last part finishes, so its proof ships it: the item with pieces is owed a page.
    await s.finish('SW-3');
    expect((await findItem(s.t.ctx, s.p, 'SW-1')).item.state).toBe('shipped');
    expect(await s.due()).toEqual(['SW-1']);

    // An image that says nothing of what it shows may be a mockup or a report of a fault: it earns no page, and the files call it no picture.
    await attach(s.t.ctx, s.p, 'SW-4', { name: 'report.png', contentType: 'image/png', body: PNG }, s.key());
    expect(await s.due()).toEqual(['SW-1']);
    expect(await itemPart(s.t.ctx, s.p, 'SW-4', 'files')).not.toContain('picture:');

    // A loose item with a picture of what it changed is owed a small page.
    await attach(s.t.ctx, s.p, 'SW-4', { name: 'footer.png', contentType: 'image/png', body: PNG, shot: { screen: 'Footer', when: 'after', data: 'Demo shop' } }, s.key());
    expect(await s.due()).toEqual(['SW-1', 'SW-4']);
    expect((await s.t.ctx.db.query<{ shot: unknown }>("select shot from item_files where name = 'footer.png'"))[0]!.shot).toEqual({ screen: 'Footer', when: 'after', data: 'Demo shop' });
    expect(await itemPart(s.t.ctx, s.p, 'SW-4', 'files')).toEndWith('  picture: after, Footer (on Demo shop)');

    // A piece with a picture is still told in the page above it.
    await attach(s.t.ctx, s.p, 'SW-2', { name: 'cache.png', contentType: 'image/png', body: PNG }, s.key());
    expect(await s.due()).toEqual(['SW-1', 'SW-4']);
  });

  test('an item named as proof is a piece, and a piece of an item whose pieces have pieces is loose', async () => {
    const s = await world();
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'The shop sells abroad' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices show in euros', parent: 'SW-1' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Convert at the day rate' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Translate the checkout', parent: 'SW-1', body: '## Done when\n\n- The checkout reads in French.\n' }, s.key());
    await link(s.t.ctx, s.p, 'SW-2', { rel: 'proof', target: 'SW-3' }, s.key());
    await attach(s.t.ctx, s.p, 'SW-4', { name: 'checkout.png', contentType: 'image/png', body: PNG }, s.key());
    await tick(s.t.ctx, s.p, 'SW-4', { criterion: 1, picture: 'checkout.png' }, s.key());
    for (const k of ['SW-3', 'SW-4', 'SW-2', 'SW-1']) await s.finish(k);
    // SW-2 has a piece by proof; SW-1 has pieces, one with pieces of its own.
    // SW-4 sits beside a piece that has pieces, so it is loose: the picture that met its line is of the finished work and earns it a page.
    expect(await s.due()).toEqual(['SW-1', 'SW-2', 'SW-4']);
    expect(await itemPart(s.t.ctx, s.p, 'SW-4', 'files')).toEndWith('  picture: after, proves line 1');
  });
});

describe('the showcase trigger', () => {
  test('starts only a workspace job', async () => {
    const s = await world();
    expect((await refusal(installJob(s.t.ctx, s.p, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], trigger: { on: 'showcase' } }))).message).toContain('only a workspace job');
  });

  test('fires once for an item when the work under it rests, never on its own verdict, and again when a piece finishes', async () => {
    const s = await world();
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices answer fast' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Cache the price list', parent: 'SW-1' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Empty the cache on a change', parent: 'SW-1' }, s.key());
    await s.finish('SW-2');
    await s.finish('SW-1');
    expect((await s.t.ctx.db.query("select 1 from jobs where kind = 'job-showcase' and state = 'queued'")).length).toBe(1);

    // The work has not rested yet: nothing fires, and the pass comes back.
    await showcasePass(s.t.ctx, s.p.orgId);
    expect(await s.fires()).toEqual([]);

    await showcasePass(s.t.ctx, s.p.orgId, minutes(31));
    await showcasePass(s.t.ctx, s.p.orgId, minutes(32));
    const [fire, ...more] = await s.fires();
    expect(more).toEqual([]);
    expect(fire!.cause.showcase).toEqual({ item: 'SW-1', version: '1.0' });
    expect(fire!.event.data.trigger).toEqual({ on: 'showcase', item: 'SW-1', version: '1.0' });

    // Its run attaches the page and gives the verdict: the item is owed nothing, and nothing fires.
    const run = s.job(fire!.run);
    await s.page('SW-1', run);
    const made = await showcase(s.t.ctx, run, 'SW-1', { file: 'showcase.html', sentence: 'Prices now answer from a cache.' }, s.key());
    expect(made.line).toContain('SW-1 has its showcase: ');
    expect(made.line).toContain('/api/v1/items/SW-1/files/');
    expect(await s.due()).toEqual([]);
    expect((await find(s.t.ctx, s.p, { showcase: 'made' })).rows.map((r) => r.key)).toEqual(['SW-1']);
    await showcasePass(s.t.ctx, s.p.orgId, minutes(120));
    expect((await s.fires()).length).toBe(1);
    expect((await s.card('SW-1')).showcase).toContain('made by the showcase job, edition 1: Prices now answer from a cache.');

    // A piece finishes under it: a new edition is owed, once the work rests again.
    await s.finish('SW-3');
    expect(await s.due()).toEqual(['SW-1']);
    await showcasePass(s.t.ctx, s.p.orgId, minutes(200));
    expect((await s.fires()).at(-1)!.cause.showcase).toEqual({ item: 'SW-1', version: '2.0' });
  });

  test('a new release under the item owes a new edition', async () => {
    const s = await world();
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices answer fast' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Cache the price list', parent: 'SW-1' }, s.key());
    await s.finish('SW-2');
    await s.finish('SW-1');
    await showcasePass(s.t.ctx, s.p.orgId, minutes(31));
    const run = s.job((await s.fires())[0]!.run);
    await s.page('SW-1', run);
    await showcase(s.t.ctx, run, 'SW-1', { file: 'showcase.html', sentence: 'Prices answer from a cache.' }, s.key());
    await linkCommits(s.t.ctx, s.p.orgId, [{ repository: REPO, branch: 'main', head: 'a'.repeat(40), commits: [{ sha: 'a'.repeat(40), at: '2026-11-02T10:00:00Z', title: 'cache prices', files: [{ path: 'src/cache.ts' }], work: ['SW-2'], meets: [], release: { tag: 'v1.0.0', at: '2026-11-03T09:00:00Z' } }] }], new Date().toISOString());
    expect(await s.due()).toEqual(['SW-1']);
    // The release is its piece's: the item's own card names it, as the list does, so a page written from the card names the list's release.
    expect((await s.card('SW-1')).proof).toContain('1 item (1 done), newest release shop v1.0.0;');
    expect((await showcasesOf(s.t.ctx, s.p)).rows.map((r) => `${r.key} ${r.release}`)).toEqual(['SW-1 shop v1.0.0']);
    await showcasePass(s.t.ctx, s.p.orgId, minutes(120));
    expect((await s.fires()).at(-1)!.cause.showcase).toEqual({ item: 'SW-1', version: '1.1' });
  });

  test("a run's page is no delivery: a finished run tells nobody, what else it wrote is delivered, and a failed run still tells", async () => {
    const s = await world();
    const { db } = s.t.ctx;
    for (const n of [1, 2, 3]) {
      await put(s.t.ctx, s.p, { kind: 'PLAN', title: `Outcome ${n}` }, s.key());
      await put(s.t.ctx, s.p, { kind: 'SW', title: `Part of outcome ${n}`, parent: `SW-${2 * n - 1}` }, s.key());
      await s.finish(`SW-${2 * n}`);
      await s.finish(`SW-${2 * n - 1}`);
    }
    const notices = () => db.query<{ title: string; body: string }>("select title, body from notifications where kind = 'job' order by created_at, id");
    const delivered = async () => (await deliveriesOf(s.t.ctx, s.p, await recentRuns(s.t.ctx, s.p, 14, 50))).map((d) => d.words);
    /** Fires the next owed item, lets its run act, and ends the run as the runtime reports it. */
    const runOf = async (at: number, state: 'done' | 'failed', act: (run: Principal, item: string) => Promise<void>): Promise<void> => {
      await db.query("delete from jobs where kind = 'job-showcase'");
      await showcasePass(s.t.ctx, s.p.orgId, minutes(at));
      const fire = (await s.fires()).at(-1)!;
      await act(s.job(fire.run), fire.cause.showcase.item);
      await db.query('update job_fires set sent_at = now() where run = $1', [fire.run]);
      s.net.runs = [[s.install.id, null, state, 0.2, new Date().toISOString(), fire.run]];
      forgetRuns();
      await endsPass(s.t.ctx, s.p.orgId);
    };
    const make = async (run: Principal, item: string): Promise<void> => {
      await s.page(item, run);
      await showcase(s.t.ctx, run, item, { file: 'showcase.html', sentence: 'It is here.' }, s.key());
    };

    // The page and its verdict: nothing on the Desk, and nobody told.
    await runOf(31, 'done', make);
    expect(await delivered()).toEqual([]);
    expect(await notices()).toEqual([]);

    // A note beside the page is delivered, and the page still is not.
    await runOf(33, 'done', async (run, item) => {
      await make(run, item);
      await note(s.t.ctx, run, item, 'One picture was left out: it showed no test data.', s.key());
    });
    expect(await delivered()).toEqual(['a note']);
    expect((await notices()).map((n) => n.body)).toEqual([expect.stringContaining('It made a note;')]);

    // A run that fails tells, page or not.
    await runOf(35, 'failed', make);
    expect((await notices()).map((n) => n.title)).toEqual(['tidy-up in Shop floor finished its run', 'tidy-up in Shop floor ended its run with work left']);
  });

  test('an install has one run out at a time, and the next item fires on the verdict, when the run ends, or when its time is up', async () => {
    const s = await world();
    const { db } = s.t.ctx;
    // Turned on, the job looks at once at what its workspace already owes.
    const waiting = async (): Promise<number> => (await db.query("select 1 from jobs where kind = 'job-showcase' and state = 'queued' and run_at <= now()")).length;
    expect(await waiting()).toBe(1);
    for (const n of [1, 2, 3]) {
      await put(s.t.ctx, s.p, { kind: 'PLAN', title: `Outcome ${n}` }, s.key());
      // One counter for the space: outcome n is SW-(2n-1), and its part the next.
      await put(s.t.ctx, s.p, { kind: 'SW', title: `Part of outcome ${n}`, parent: `SW-${2 * n - 1}` }, s.key());
      await s.finish(`SW-${2 * n}`);
      await s.finish(`SW-${2 * n - 1}`);
    }
    const fired = async (): Promise<string[]> => (await s.fires()).map((f) => `${f.cause.showcase.item} ${f.key.split(':').at(-1)}`);

    // Three items rest, and one fires: the longest at rest.
    await showcasePass(s.t.ctx, s.p.orgId, minutes(31));
    await showcasePass(s.t.ctx, s.p.orgId, minutes(32));
    expect(await fired()).toEqual(['SW-1 1']);

    // Its verdict frees the install at once.
    await db.query("delete from jobs where kind = 'job-showcase'");
    const run = s.job((await s.fires())[0]!.run);
    await s.page('SW-1', run);
    await showcase(s.t.ctx, run, 'SW-1', { file: 'showcase.html', sentence: 'Outcome one is here.' }, s.key());
    expect(await waiting()).toBe(1);
    await showcasePass(s.t.ctx, s.p.orgId, minutes(33));
    expect(await fired()).toEqual(['SW-1 1', 'SW-3 1']);

    // A run that ends with no verdict frees it too, and its item goes once more first.
    await db.query("delete from jobs where kind = 'job-showcase'");
    await db.query("update job_fires set sent_at = now() where key like 'showcase:%'");
    s.net.runs = [[s.install.id, null, 'failed', 0.2, new Date().toISOString(), (await s.fires())[1]!.run]];
    forgetRuns();
    await endsPass(s.t.ctx, s.p.orgId);
    expect(await waiting()).toBe(1);
    await showcasePass(s.t.ctx, s.p.orgId, minutes(34));
    await showcasePass(s.t.ctx, s.p.orgId, minutes(35));
    expect(await fired()).toEqual(['SW-1 1', 'SW-3 1', 'SW-3 2']);

    // That run's time runs out with no verdict: its item is left, and the next one fires.
    await showcasePass(s.t.ctx, s.p.orgId, minutes(34 + SHOWCASE_RETRY_MINUTES + 1));
    expect(await fired()).toEqual(['SW-1 1', 'SW-3 1', 'SW-3 2', 'SW-5 1']);
  });

  test('a run that gives no verdict is fired once more, and never a third time', async () => {
    const s = await world();
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices answer fast' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Cache the price list', parent: 'SW-1' }, s.key());
    await s.finish('SW-2');
    await s.finish('SW-1');
    await showcasePass(s.t.ctx, s.p.orgId, minutes(31));
    // Its run still has its time.
    await showcasePass(s.t.ctx, s.p.orgId, minutes(40));
    expect((await s.fires()).length).toBe(1);
    await showcasePass(s.t.ctx, s.p.orgId, minutes(31 + SHOWCASE_RETRY_MINUTES + 1));
    expect((await s.fires()).map((f) => f.key.split(':').at(-1))).toEqual(['1', '2']);
    await showcasePass(s.t.ctx, s.p.orgId, minutes(600));
    expect((await s.fires()).length).toBe(2);
    expect((await s.t.ctx.db.query("select 1 from jobs where kind = 'job-showcase' and state = 'queued' and run_at > now() + interval '300 minutes'")).length).toBe(0);
  });
});

describe('the verdict', () => {
  test("a person's page wins, a removed page stays removed, and only finished work has one", async () => {
    const s = await world();
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices answer fast' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Cache the price list', parent: 'SW-1' }, s.key());
    await s.page('SW-1', s.p);
    expect((await refusal(showcase(s.t.ctx, s.p, 'SW-1', { file: 'showcase.html', sentence: 'Prices answer fast.' }, s.key()))).message).toContain('not done');
    await s.finish('SW-2');
    await s.finish('SW-1');
    await showcasePass(s.t.ctx, s.p.orgId, minutes(31));
    const run = s.job((await s.fires())[0]!.run);

    // A person makes the page by hand: the item is owed nothing, and the job is refused.
    await showcase(s.t.ctx, s.p, 'SW-1', { file: 'showcase.html', sentence: 'Prices answer fast.' }, s.key());
    expect(await s.due()).toEqual([]);
    await s.page('SW-1', run, 'job.html');
    expect((await refusal(showcase(s.t.ctx, run, 'SW-1', { file: 'job.html', sentence: 'The job says so.' }, s.key()))).message).toContain('a person made the showcase of SW-1');
    expect((await refusal(showcase(s.t.ctx, run, 'SW-1', { remove: true }, s.key()))).message).toContain('only a person');

    // A person removes it: none, and no job puts one back, even when a piece moves.
    const gone = await showcase(s.t.ctx, s.p, 'SW-1', { remove: true }, s.key());
    expect(gone.line).toContain('no job puts one back');
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Empty the cache on a change', parent: 'SW-1' }, s.key());
    await s.finish('SW-3');
    expect(await s.due()).toEqual([]);
    expect((await find(s.t.ctx, s.p, { showcase: 'none' })).rows.map((r) => r.key)).toEqual(['SW-1']);
    expect((await refusal(showcase(s.t.ctx, run, 'SW-1', { none: 'nothing to show' }, s.key()))).message).toContain('a person removed');
    expect((await s.card('SW-1')).showcase).toBe('none, by a person: removed by a person');

    // A verdict names one thing, and a page is an HTML file with its first sentence.
    expect((await refusal(showcase(s.t.ctx, s.p, 'SW-1', { file: 'showcase.html', none: 'both' }, s.key()))).message).toContain('one of file');
    expect((await refusal(showcase(s.t.ctx, s.p, 'SW-1', { file: 'showcase.html' }, s.key()))).message).toContain('first sentence');
    await attach(s.t.ctx, s.p, 'SW-1', { name: 'notes.txt', contentType: 'text/plain', body: new TextEncoder().encode('x') }, s.key());
    expect((await refusal(showcase(s.t.ctx, s.p, 'SW-1', { file: 'notes.txt', sentence: 'A page.' }, s.key()))).message).toContain('not a page');
  });
  test("undoing the job's run takes its page away, in the person's name, and no job puts one back", async () => {
    const s = await world();
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Prices answer fast' }, s.key());
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Cache the price list', parent: 'SW-1' }, s.key());
    await s.finish('SW-2');
    await showcasePass(s.t.ctx, s.p.orgId, minutes(31));
    const id = (await s.fires())[0]!.run;
    const run = s.job(id);
    await s.page('SW-1', run);
    await showcase(s.t.ctx, run, 'SW-1', { file: 'showcase.html', sentence: 'Prices answer from a cache.' }, s.key());
    await undoRun(s.t.ctx, s.p, id, { vouched: true }, s.key());
    expect((await s.card('SW-1')).showcase).toBe('none, by a person: removed by a person');
    expect(await s.due()).toEqual([]);
    await showcasePass(s.t.ctx, s.p.orgId, minutes(300));
    expect((await s.fires()).length).toBe(1);
  });
});

describe("a showcase run's reach", () => {
  const PARTS = 'title: Parts work\nkind: { prefix: PT, name: Parts work, base: work-item }\nviews: []\n';
  const VAULT = 'title: Vault work\nkind: { prefix: VT, name: Vault work, base: work-item }\nviews: []\n';

  /** A finished item in the shop with three pieces by proof: one beside it, one in another workspace at its level, one in a restricted workspace; and an item in that other workspace that is no piece. */
  async function spread() {
    const s = await world();
    const { t, ada } = s;
    for (const [name, slug, yaml] of [['Parts room', 'parts-room', PARTS], ['Vault', 'vault', VAULT]] as const) {
      expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name, slug }) })).status).toBe(201);
      expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    }
    await t.ctx.db.query("update workspaces set level = 'restricted' where slug = 'vault'");
    const made = async (kind: string, title: string): Promise<string> => (await put(t.ctx, s.p, { kind, title }, s.key())).key;
    const item = await made('PLAN', 'The shop sells abroad');
    const beside = await made('SW', 'Convert at the day rate');
    const piece = await made('PT', 'Stock the euro price tags');
    const stranger = await made('PT', 'Paint the parts room');
    const locked = await made('VT', 'Sign the bank contract');
    for (const target of [beside, piece, locked]) await link(t.ctx, s.p, item, { rel: 'proof', target }, s.key());
    for (const k of [beside, piece, locked, item]) await s.finish(k);
    const minted = await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'tidy-up', kind: 'automation', workspace: 'installs', role: 'author', agent: 'tidy-up' }) });
    expect(minted.status).toBe(201);
    /** The job's agent, signed in by its installs token for this install, under one run or none. */
    const agent = (run?: string) => (method: string, path: string, body?: unknown) =>
      t.json(`/api/v1${path}`, { method, headers: { authorization: `Bearer ${minted.body['token'] as string}`, 'x-vantage-install': s.install.id, 'idempotency-key': crypto.randomUUID(), ...(run ? { 'x-vantage-run': run } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { ...s, item, beside, piece, stranger, locked, agent };
  }

  test('the run reads the direct pieces of its item in a workspace at its level, and nothing else there', async () => {
    const s = await spread();
    await showcasePass(s.t.ctx, s.p.orgId, minutes(31));
    const fire = (await s.fires())[0]!;
    expect(fire.cause.showcase.item).toBe(s.item);
    const run = s.agent(fire.run);

    // Its own workspace as before, and the piece outside it: the card, and the card's own list of what proves the item.
    expect((await run('GET', `/items/${s.beside}`)).status).toBe(200);
    const read = await run('GET', `/items/${s.piece}`);
    expect(read.status).toBe(200);
    expect((read.body['card'] as { title: string }).title).toBe('Stock the euro price tags');
    const told = JSON.stringify((await run('GET', `/items/${s.item}`)).body);
    expect(told).toContain(s.piece);
    expect(told).not.toContain(s.locked);

    // Not an item there that is no piece, and not a piece in a workspace above its item's level.
    expect((await run('GET', `/items/${s.stranger}`)).status).toBe(404);
    expect((await run('GET', `/items/${s.locked}`)).status).toBe(404);
    // It reads the piece and never changes it.
    expect((await run('POST', `/items/${s.piece}/notes`, { text: 'seen' })).status).toBe(403);

    // The reach is the run's: the same token under no run, or under a run that is not this install's, reads only its workspace.
    expect((await s.agent()('GET', `/items/${s.piece}`)).status).toBe(404);
    expect((await s.agent('run_none')('GET', `/items/${s.piece}`)).status).toBe(404);
  });

  test('a run by hand that names its item reads the same pieces; one that names none does not', async () => {
    const s = await spread();
    const ask = (body: Record<string, unknown>) => s.t.json(`/api/v1/installs/${s.install.id}/run`, { method: 'POST', headers: s.ada.headers, body: JSON.stringify(body) });

    const plain = await ask({ ask: 'make the page again' });
    expect(plain.status).toBe(202);
    expect((await s.agent(plain.body['run'] as string)('GET', `/items/${s.piece}`)).status).toBe(404);

    const named = await ask({ ask: 'make the page again', item: s.item });
    expect(named.status).toBe(202);
    const fire = (await s.t.ctx.db.query<{ event: { data: { trigger: Record<string, unknown> } } }>('select event from job_fires where run = $1', [named.body['run']]))[0]!;
    expect(fire.event.data.trigger).toEqual({ on: 'hand', item: s.item, ask: 'make the page again' });
    const run = s.agent(named.body['run'] as string);
    expect((await run('GET', `/items/${s.piece}`)).status).toBe(200);
    expect((await run('GET', `/items/${s.locked}`)).status).toBe(404);

    // Its item is finished work in the job's own workspace, and only a job that finished work starts takes one.
    const open = (await put(s.t.ctx, s.p, { kind: 'SW', title: 'Print the price tags' }, s.key())).key;
    expect(JSON.stringify((await ask({ item: open })).body)).toContain('not finished work');
    expect(JSON.stringify((await ask({ item: s.piece })).body)).toContain('not finished work');
    const other = await installJob(s.t.ctx, s.p, { workspace: 'parts-room', template: 'tidy-up', trigger: { on: 'schedule', cron: '0 6 * * *' } });
    await switchInstall(s.t.ctx, s.p, other.id, true);
    const refused = await s.t.json(`/api/v1/installs/${other.id}/run`, { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ item: s.piece }) });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('takes no item');
  });
});

/** The principal with no system role: a job's run acts as a person, never as the Control room. */
function asPerson(p: Principal): Principal {
  const { system: _role, ...person } = p;
  return person;
}
