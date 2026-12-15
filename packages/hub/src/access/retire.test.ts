/** Narrowing retires (VAN-2033): each narrowed thing moves once into an area of its space with the same people cleared, and nobody gains or loses a read. */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { world, type TestApp } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { folderIn } from '../documents/folders.ts';
import { namedReaders, resolveTarget, type TargetName } from './narrowing.ts';
import { retireNarrowing } from './retire.ts';

const YAML = `title: Guide Book
views:
  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
  - id: plans
    kind: doc
    title: Plans
    file: pages/plans.md
`;
const GUIDE = '# Guide\n\nShoppers buy here.\n\n## Prices {#prices}\n\nThe margin is forty percent.\n\n## Returns {#returns}\n\nThirty days.\n';
const PLANS = '# Plans\n\nWe open a second store.\n';

/** A narrowing as the hub kept one before VAN-2033. */
async function narrow(ctx: AppContext, p: Principal, name: TargetName, readers: readonly string[]): Promise<void> {
  const t = await resolveTarget(ctx, p, name);
  const named = await namedReaders(ctx.db, p.orgId, readers);
  await ctx.db.query('insert into restrictions (org_id, workspace_id, target_kind, target_id, readers, set_by) values ($1, $2, $3, $4, $5, $6)', [p.orgId, t.workspace.id, t.kind, t.id, JSON.stringify(named), p.userId]);
}

/** A shop of four people (cy only views) with four documents, one filed under Plans / 2027. */
const shop = world(async (t: TestApp) => {
  const ada = await t.bearer('ada');
  const bo = await t.bearer('bo');
  const cy = await t.bearer('cy');
  const dee = await t.bearer('dee');
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bo@example.com', role: 'author' }, { who: 'cy@example.com', role: 'viewer' }, { who: 'dee@example.com', role: 'author' }] }) })).status).toBe(200);
  const make = async (name: string): Promise<string> => {
    const made = await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name, yaml: YAML.replace('Guide Book', name), pages: { 'pages/guide.md': GUIDE, 'pages/plans.md': PLANS } }) });
    expect(made.status).toBe(201);
    return (made.body['document'] as { slug: string }).slug;
  };
  const docs = { open: await make('Open Book'), contract: await make('Contract'), filed: await make('Filed Note'), guide: await make('Guide Book') };
  await t.ctx.db.transaction(async (tx) => {
    const space = (await tx.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
    const plans = await folderIn(tx, t.ctx.log, { orgId: ada.principal.orgId, who: ada.principal.userId, surface: 'api' }, space, null, 'Plans');
    const year = await folderIn(tx, t.ctx.log, { orgId: ada.principal.orgId, who: ada.principal.userId, surface: 'api' }, space, plans, '2027');
    await tx.query('update documents set folder_id = $2 where slug = $1', [docs.filed, year]);
  });
  return { ada, bo, cy, dee, docs };
});

async function hub() {
  const t = await shop();
  const { ada, bo, cy, dee } = t.made;
  return { t, ...t.made, a: await agent(t, ada.headers), b: await agent(t, bo.headers), c: await agent(t, cy.headers), d: await agent(t, dee.headers) };
}

describe('narrowing retires into areas', () => {
  test('each narrowed thing lands in the area that clears its readers, and nobody gains or loses a read', async () => {
    const { t, ada, docs, a, b, c, d } = await hub();
    const p = ada.principal;
    await narrow(t.ctx, p, { address: `shop/${docs.open}` }, ['ada@example.com', 'bo@example.com', 'cy@example.com', 'dee@example.com']);
    await narrow(t.ctx, p, { address: `shop/${docs.contract}` }, ['ada@example.com', 'cy@example.com']);
    await narrow(t.ctx, p, { address: 'shop', folder: 'Plans' }, ['cy@example.com', 'ada@example.com']);
    await narrow(t.ctx, p, { address: `shop/${docs.guide}/pages/plans.md` }, ['ada@example.com', 'bo@example.com']);
    await narrow(t.ctx, p, { address: `shop/${docs.guide}/pages/guide.md#prices` }, ['ada@example.com', 'bo@example.com']);

    // Who reads each thing before.
    const reads = async (who: typeof a, address: string, word: string): Promise<boolean> => {
      const got = await who.attempt('vantage_read', { addresses: [address] });
      return !got.isError && got.text.includes(word);
    };
    const probe = async (contract: string, filed: string, plans: string, prices: string) => {
      const out: Record<string, boolean[]> = {};
      for (const [name, who] of Object.entries({ a, b, c, d })) out[name] = [await reads(who, contract, 'Contract'), await reads(who, filed, 'Filed Note'), await reads(who, plans, 'second store'), await reads(who, prices, 'forty')];
      return out;
    };
    const before = await probe(`shop/${docs.contract}`, `shop/${docs.filed}`, `shop/${docs.guide}/pages/plans.md`, `shop/${docs.guide}/pages/guide.md`);
    expect(before).toEqual({ a: [true, true, true, true], b: [false, false, true, true], c: [true, true, false, false], d: [false, false, false, false] });

    expect(await retireNarrowing(t.ctx)).toEqual({ lifted: 1, moved: 4, left: 0 });
    expect(await t.ctx.db.query('select 1 as x from restrictions')).toEqual([]);

    const areas = await t.ctx.db.query<{ slug: string; area_name: string; steward_user_id: string }>("select a.slug, a.area_name, a.steward_user_id from workspaces a join workspaces s on s.id = a.area_of where s.slug = 'shop' order by a.area_name");
    expect(areas.map((x) => [x.slug, x.area_name])).toEqual([['shop-legal', 'Legal'], ['shop-security', 'Security']]);
    expect(areas.every((x) => x.steward_user_id === p.userId)).toBe(true);
    // The document and the folder with the same readers share one area; the folder's path comes with it.
    const at = await t.ctx.db.query<{ slug: string; area: string; folder: string | null }>('select d.slug, w.slug as area, f.name as folder from documents d join workspaces w on w.id = d.workspace_id left join folders f on f.id = d.folder_id where d.slug = any($1::text[]) order by d.slug', [[docs.contract, docs.filed, docs.open]]);
    expect(at).toEqual([{ slug: docs.contract, area: 'shop-legal', folder: null }, { slug: docs.filed, area: 'shop-legal', folder: '2027' }, { slug: docs.open, area: 'shop', folder: null }]);
    // The page and the section are documents of their own in Security; where they stood is a link.
    const pages = await t.ctx.db.query<{ slug: string; name: string }>("select d.slug, d.name from documents d join workspaces w on w.id = d.workspace_id where w.slug = 'shop-security' order by d.name");
    expect(pages.map((x) => x.name)).toEqual(['Guide Book: Plans', 'Guide Book: Prices']);
    const prices = pages.find((x) => x.name.endsWith('Prices'))!.slug;
    const plans = pages.find((x) => x.name.endsWith('Plans'))!.slug;
    const guideNow = await a.call('vantage_read', { addresses: [`shop/${docs.guide}/pages/guide.md`] });
    expect(guideNow).toContain(`This section is in [Prices](/w/shop-security/${prices})`);
    expect(guideNow).not.toContain('forty');
    expect(guideNow).toContain('Thirty days.');
    expect(await d.call('vantage_read', { addresses: [`shop/${docs.guide}/pages/plans.md`] })).toContain(`This page is in [Guide Book: Plans](/w/shop-security/${plans})`);

    const after = await probe(`shop-legal/${docs.contract}`, `shop-legal/${docs.filed}`, `shop-security/${plans}/pages/page.md`, `shop-security/${prices}/pages/page.md`);
    expect(after).toEqual(before);
    // What was lifted reads for every member, as it did.
    expect(await d.call('vantage_read', { addresses: [`shop/${docs.open}`] })).toContain('Open Book');
  });

  test("the space's owner is told once, and a second run finds nothing to do", async () => {
    const { t, ada, docs } = await hub();
    await narrow(t.ctx, ada.principal, { address: `shop/${docs.contract}` }, ['ada@example.com', 'cy@example.com']);
    await narrow(t.ctx, ada.principal, { address: `shop/${docs.filed}` }, ['ada@example.com', 'bo@example.com']);
    expect(await retireNarrowing(t.ctx)).toEqual({ lifted: 0, moved: 2, left: 0 });
    expect(await retireNarrowing(t.ctx)).toEqual({ lifted: 0, moved: 0, left: 0 });
    const told = await t.ctx.db.query<{ title: string; body: string }>("select title, body from notifications where user_id = $1 and once_key like 'narrowing-retired:%'", [ada.principal.userId]);
    expect(told).toHaveLength(1);
    expect(told[0]!.title).toBe('What shop kept narrowed is in its areas now');
    expect(told[0]!.body).toContain(`shop/${docs.contract} is in shop-legal, shop's Legal area`);
    expect(told[0]!.body).toContain(`shop/${docs.filed} is in shop-security, shop's Security area`);
  });

  test("a narrowing in a person's own space that keeps a thing from nobody is lifted; one with nowhere to go stays", async () => {
    const { t, ada } = await hub();
    const home = (await t.ctx.db.query<{ slug: string; id: string }>("select slug, id from workspaces where owner_user_id = $1 and kind = 'personal'", [ada.principal.userId]))[0]!;
    const made = await t.json(`/api/v1/workspaces/${home.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Diary', yaml: YAML, pages: { 'pages/guide.md': GUIDE, 'pages/plans.md': PLANS } }) });
    const diary = (made.body['document'] as { slug: string }).slug;
    await narrow(t.ctx, ada.principal, { address: `${home.slug}/${diary}` }, ['ada@example.com']);
    await narrow(t.ctx, ada.principal, { address: `${home.slug}/${diary}/pages/plans.md` }, ['bo@example.com']);
    expect(await retireNarrowing(t.ctx)).toEqual({ lifted: 1, moved: 0, left: 1 });
    expect((await t.ctx.db.query<{ target_kind: string }>('select target_kind from restrictions'))).toEqual([{ target_kind: 'page' }]);
  });
});
