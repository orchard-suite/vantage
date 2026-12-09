/** Sprout's use reaches the catalog by whole day, per person, workspace, model, and skill (ORC-0071 point 12). */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { dayOf, dayStart } from '../day.ts';
import { sproutUseOf } from './sprout-use.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

describe("Sprout's use in the catalog", () => {
  test('counts whole days only, by person, workspace, model, and skill, from what each turn kept', async () => {
    const t = await testApp();
    opened.push(t);
    const ada = await t.bearer('ada');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    const now = new Date();
    const yesterday = new Date(now.getTime() - 86_400_000);
    const turn = (id: string, at: Date, f: { model?: string; outcome?: string; limit?: string | null; workspace?: string | null; tools?: number; errors?: number; waited?: number | null }) =>
      t.ctx.db.query(
        `insert into sprout_turns (id, org_id, user_id, model, outcome, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, limit_hit, workspace_id, tools, tool_errors, waited_ms, created_at)
         values ($1, $2, $3, $4, $5, 100, 20, 1000, 50, 0.25, $6, $7, $8, $9, $10, $11)`,
        [id, ada.principal.orgId, ada.principal.userId, f.model ?? 'claude-opus-5-5', f.outcome ?? 'done', f.limit ?? null, f.workspace ?? null, f.tools ?? 0, f.errors ?? 0, f.waited ?? null, at],
      );
    await turn('t1', yesterday, { workspace: wsId, tools: 3, errors: 1, waited: 2000 });
    await turn('t2', yesterday, { outcome: 'stopped', limit: 'cost', waited: 4000, model: 'claude-sonnet-5-5' });
    await turn('t3', now, { workspace: wsId });
    // A turn in a restricted area counts for its person, never under the area's name.
    await t.ctx.db.query("insert into workspaces (id, org_id, kind, name, slug, owner_user_id, area_of) select 'area-1', org_id, 'area', 'Ada (restricted)', 'ada-restricted', owner_user_id, id from workspaces where org_id = $1 and kind = 'personal' limit 1", [ada.principal.orgId]);
    await turn('t4', yesterday, { workspace: 'area-1' });
    await t.ctx.db.query("insert into sprout_skill_uses (id, org_id, namespace, name, conversation_id, user_id, created_at) values ('u1', $1, 'estate', 'chief-of-staff', 'c1', $2, $3)", [ada.principal.orgId, ada.principal.userId, yesterday]);
    const day = dayOf(yesterday);
    const out = await sproutUseOf(t.ctx.db, ada.principal.orgId, now);
    const by = (b: string, name: string) => out.find((e) => e.fields['by'] === b && e.fields['name'] === name)?.fields;
    expect(out.every((e) => e.fields['day'] === day && e.fields['day_start'] === dayStart(yesterday).toISOString())).toBe(true);
    expect(by('person', 'ada@example.com')).toMatchObject({ turns: 3, tool_calls: 3, tool_errors: 1, input_tokens: 300, output_tokens: 60, cache_read_tokens: 3000, cache_write_tokens: 150, cost_usd: 0.75, wait_seconds: 3, wait_seconds_max: 4, cut_short: 1, stopped: 1, failed: 0 });
    expect(by('workspace', ws.slug)).toMatchObject({ turns: 1, tool_calls: 3 });
    expect(by('model', 'claude-sonnet-5-5')).toMatchObject({ turns: 1, cut_short: 1 });
    expect(by('skill', 'estate:chief-of-staff')).toEqual({ day, day_start: dayStart(yesterday).toISOString(), by: 'skill', name: 'estate:chief-of-staff', uses: 1 });
    expect(out.map((e) => e.blueprint)).toEqual(out.map(() => 'vantage_sprout_use'));
    expect(out.find((e) => e.fields['by'] === 'workspace' && !e.fields['name'])).toBeUndefined();
    expect(out.some((e) => e.fields['name'] === 'ada-restricted')).toBe(false);
  });
});
