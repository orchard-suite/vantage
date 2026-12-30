/**
 * The preview hub's AI spend on dashboards (VAN-5072): four people in the
 * Platform team, what two of its programs' builders spent beside what the
 * Money seed spent, a dashboard of the Platform space for its team lead,
 * and one of the Technology space for the department above it.
 */
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { readGatewaySpend } from '../packages/hub/src/money/gateway-spend.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const WEEKS = 12;
const spend = (scope: string, what: string) => ({ spend: { scope, what } });

export async function seedSpend(t: TestApp, call: Call, ada: { readonly headers: Headers }, people: readonly { readonly id: string }[], spaces: { readonly platform: string; readonly technology: string; readonly programs: readonly string[] }): Promise<void> {
  const db = t.ctx.db;
  await db.query("insert into teams (id, org_id, name, slug, external_group) values ('team-platform-people', $1, 'Platform people', 'platform-people', 'Platform people')", [DEFAULT_ORG]);
  for (const p of people) await db.query("insert into team_members (org_id, team_id, user_id) values ($1, 'team-platform-people', $2)", [DEFAULT_ORG, p.id]);
  await db.query(`update scopes set groups = '{"Platform people"}' where org_id = $1 and id = 'platform'`, [DEFAULT_ORG]);
  for (const [n, slug] of spaces.programs.entries())
    for (let back = 0; back < WEEKS * 7; back += 2) {
      const id = `program-${slug}-${back}`;
      const usd = Math.round((62 - n * 34) * (1.4 + Math.sin(back / 5 + n)) * 100) / 100;
      await db.query("insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events) select org_id, $1, $3, agent_id, now() - $2 * interval '1 day', now() - $2 * interval '1 day', 0 from runs where agent_id is not null order by id limit 1", [id, back, people[back % people.length]!.id]);
      await db.query("insert into run_spend (org_id, run, at, usage, tokens, usd, spent, kind, workspace_id) select r.org_id, r.id, r.started_at, '[]'::jsonb, 1100, $2, $2, 'building', (select w.id from workspaces w where w.org_id = r.org_id and w.slug = $3) from runs r where r.id = $1", [id, usd, slug]);
    }
  // What the gateway counted beside what they reported, as the worker reads it.
  await readGatewaySpend(t.ctx, DEFAULT_ORG);
  await call(ada.headers, 'POST', '/dashboards', {
    name: 'Platform spend',
    workspace: spaces.platform,
    range: '90d',
    widgets: [
      { kind: 'panel', title: 'AI spend', subtitle: 'This month so far', width: '1/4', source: spend('platform', 'month') },
      { kind: 'section', title: 'AI spend', subtitle: 'What each program costs this month, beside its limit' },
      { kind: 'panel', title: 'By program', width: 'full', source: spend('platform', 'parts') },
      { kind: 'panel', title: 'Each week, by program', width: '2/3', source: spend('platform', 'weeks') },
      { kind: 'panel', title: 'Building or talking', subtitle: 'This month', width: '1/3', source: spend('platform', 'kinds') },
    ],
  });
  await call(ada.headers, 'POST', '/dashboards', {
    name: 'Department spend',
    workspace: spaces.technology,
    range: '90d',
    widgets: [
      { kind: 'section', title: 'AI spend', subtitle: 'What each department costs this month, and all of them together' },
      { kind: 'panel', title: 'By department', width: '2/3', source: spend('technology', 'parts') },
      { kind: 'panel', title: 'All departments', subtitle: 'This month so far', width: '1/3', source: spend('technology', 'month') },
      { kind: 'panel', title: 'Each week, by department', width: 'full', source: spend('technology', 'weeks') },
    ],
  });
}
