import { describe, expect, test } from 'bun:test';
import { parse } from 'yaml';
import { agent } from '../mcp/testing.ts';
import { pageModel, testApp } from '../testing.ts';
import { withStepSprout } from '../flow/write.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { stepJob } from '../tracking/plan-ready.ts';

const KIND = 'title: Team work\nkind:\n  prefix: TW\n  name: Team work\n  base: agentic-work\nviews: []\n';

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const hub = await agent(t, me.headers);
  await hub.call('vantage_write', { writes: [{ address: `${ws}/team-work`, text: KIND }] });
  return { t, me, ws, hub };
}

const versionOf = async (t: Awaited<ReturnType<typeof testApp>>, orgId: string): Promise<string> => {
  const k = (await kindNamed(t.ctx.db, orgId, 'TW'))!;
  const [row] = await t.ctx.db.query<{ version: string }>('select head_version_id as version from documents where id = $1', [k.document_id]);
  return row!.version;
};

describe("a kind's Sprout work at each step", () => {
  test('writing it keeps the rest of the document, and clearing it leaves no empty map', () => {
    const yaml = '# kept\n' + KIND;
    const set = withStepSprout(yaml, 'shaping', { button: ' Shape it ', instructions: 'Approve a plan that names its tests.' });
    expect(set).toContain('# kept');
    expect((parse(set) as { kind: { sprout: unknown } }).kind.sprout).toEqual({ shaping: { button: 'Shape it', instructions: 'Approve a plan that names its tests.' } });
    const cleared = withStepSprout(set, 'shaping', { button: '', instructions: '  ' });
    expect((parse(cleared) as { kind: Record<string, unknown> }).kind['sprout']).toBeUndefined();
  });

  test('a kind lays its button and its rules over the steps its base gives it, and refuses a step it has not', async () => {
    const { t, me, ws, hub } = await seeded();
    const v = await versionOf(t, me.principal.orgId);
    const saved = await t.json('/api/v1/kinds/TW/sprout/shaping', { method: 'PUT', headers: me.headers, body: JSON.stringify({ button: 'Shape it here', instructions: 'Approve a plan that names its tests.', expectedVersion: v }) });
    expect(saved.status).toBe(200);
    const def = (await kindNamed(t.ctx.db, me.principal.orgId, 'TW'))!.definition;
    expect(stepJob(def, 'shaping')).toMatchObject({ button: 'Shape it here', instructions: 'Approve a plan that names its tests.' });
    // The base's other steps keep their own buttons.
    expect(def.states.filter((s) => s.sprout).length).toBeGreaterThan(1);
    // A save from a stale version is a conflict; a step the kind lacks is not found.
    expect((await t.json('/api/v1/kinds/TW/sprout/shaping', { method: 'PUT', headers: me.headers, body: JSON.stringify({ button: 'Again', expectedVersion: v }) })).status).toBe(409);
    expect((await t.json('/api/v1/kinds/TW/sprout/nowhere', { method: 'PUT', headers: me.headers, body: JSON.stringify({ button: 'X', expectedVersion: v }) })).status).toBe(404);
    // The document itself is refused when it names a step the kind has not.
    const bad = await hub.attempt('vantage_write', { writes: [{ address: `${ws}/team-work`, text: KIND.replace('views: []', '  sprout:\n    nowhere: { button: X }\nviews: []') }] });
    expect(bad.text).toContain('nowhere');
  });

  test("the flow page shows each step's Sprout work, who ends it, and lets only an author save", async () => {
    const { t, me, ws } = await seeded();
    const page = await pageModel(t, `/w/${ws}/flow/team-work`, me.headers, 'flow');
    const sprout = page.view.sprout!;
    expect(sprout.author).toBe(true);
    expect(sprout.version).not.toBeNull();
    const shaping = sprout.steps.find((s) => s.state === 'shaping')!;
    expect(shaping.instructions).toBe('');
    expect(shaping.ends).toContain('Plan approved by the agent, so Sprout makes it on a ready plan.');
    await t.json(`/api/v1/workspaces/${ws}`, { method: 'PATCH', headers: me.headers, body: JSON.stringify({ settings: { steps: { plan: 'person' } } }) });
    const strict = await pageModel(t, `/w/${ws}/flow/team-work`, me.headers, 'flow');
    expect(strict.view.sprout!.steps.find((s) => s.state === 'shaping')!.ends).toContain('Plan approved by a person, so Sprout asks before it.');
  });
});
