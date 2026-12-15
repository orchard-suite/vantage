import { describe, expect, test } from 'bun:test';
import { parse } from 'yaml';
import { agent } from '../mcp/testing.ts';
import { world } from '../testing.ts';
import { withStepSprout } from '../flow/write.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { stepJob } from '../tracking/plan-ready.ts';

const KIND = 'title: Team work\nkind:\n  prefix: TW\n  name: Team work\n  base: agentic-work\nviews: []\n';

/** An author's personal space with the Team work kind. */
const team = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await (await agent(t, me.headers)).call('vantage_write', { writes: [{ address: `${ws}/team-work`, text: KIND }] });
  return { headers: me.headers, orgId: me.principal.orgId, ws };
});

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
    const t = await team();
    const { ws } = t.made;
    const me = { headers: t.made.headers, principal: { orgId: t.made.orgId } };
    const hub = await agent(t, me.headers);
    const k = (await kindNamed(t.ctx.db, me.principal.orgId, 'TW'))!;
    const v = (await t.ctx.db.query<{ version: string }>('select head_version_id as version from documents where id = $1', [k.document_id]))[0]!.version;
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
    await hub.call('vantage_read', { addresses: [`${ws}/team-work`] });
    const bad = await hub.attempt('vantage_write', { writes: [{ address: `${ws}/team-work`, text: KIND.replace('views: []', '  sprout:\n    nowhere: { button: X }\nviews: []') }] });
    expect(bad.text).toContain('nowhere');
  });
});
