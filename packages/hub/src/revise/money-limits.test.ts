import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bare, testUser } from '../testing.ts';

/** The limit tables, the revisions, and the view as a hub kept them when limits were counted in tokens. */
const BEFORE = `
drop view ai_use;
drop view sprout_turns;
alter table sprout_turn_rows rename to sprout_turns;
alter table revisions drop column cost_usd;
alter table sprout_turns drop column limit_hit;
alter table ai_limits drop constraint ai_limits_person_below_org, drop column daily_usd, drop column monthly_usd, drop column org_monthly_usd,
  add column daily_tokens integer, add column monthly_tokens integer, add column org_monthly_tokens bigint;
alter table ai_user_limits drop column daily_usd, drop column monthly_usd, add column daily_tokens integer, add column monthly_tokens integer;
create view ai_use as
  select org_id, requested_by as user_id, model, kind, state = 'accepted' as accepted,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at
    from revisions
  union all
  select org_id, user_id, model, 'sprout', false,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at
    from sprout_turns;
`;

test('a hub that counted limits in tokens moves to money: old use is priced once, a token limit becomes a dollar for each million, and a person sits below the organization', async () => {
  const { ctx } = await bare();
  const db = ctx.db;
  const [ada, bob, cy] = await Promise.all(['ada', 'bob', 'cy'].map(async (s) => (await testUser(ctx, s)).principal));
  const org = ada!.orgId;
  await db.exec(BEFORE);
  const revision = (id: string, model: string, input: number, output: number, read: number, write: number) =>
    db.query("insert into revisions (id, org_id, requested_by, comment_ids, model, state, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens) values ($1, $2, $3, '{}', $4, 'accepted', $5, $6, $7, $8)", [id, org, ada!.userId, model, input, output, read, write]);
  await revision('r-new', 'claude-opus-5-5-20261101', 1_000_000, 100_000, 2_000_000, 0);
  await revision('r-old', 'claude-opus-5-20260601', 1_000_000, 0, 0, 100_000);
  await revision('r-unknown', 'harbor-large', 100_000, 10_000, 0, 0);
  await revision('r-none', 'claude-sonnet-5-5', 0, 0, 0, 0);
  // Two and a half million tokens a day; a person's month at the organization's own number.
  await db.query('insert into ai_limits (org_id, daily_tokens, monthly_tokens, org_monthly_tokens) values ($1, 2500000, 40000000, 40000000)', [org]);
  await db.query('insert into ai_user_limits (org_id, user_id, daily_tokens, monthly_tokens) values ($1, $2, 1, 10000000), ($1, $3, null, 90000000), ($1, $4, 300000, null)', [org, ada!.userId, bob!.userId, cy!.userId]);

  await db.exec(readFileSync(join(import.meta.dir, '../../migrations/0147_money_limits.sql'), 'utf8'));

  const costs = await db.query<{ id: string; cost_usd: string }>('select id, cost_usd from revisions order by id');
  expect(Object.fromEntries(costs.map((r) => [r.id, Number(r.cost_usd)]))).toEqual({
    // Each at its own list price: the longest start of the model's id.
    'r-new': 4 + 2 + 0.4,
    'r-old': 5 + 0.625,
    // A model the list does not name counts at the dearest rates.
    'r-unknown': 1 + 0.5,
    'r-none': 0,
  });
  expect((await db.query('select daily_usd, monthly_usd, org_monthly_usd from ai_limits'))[0]).toEqual({ daily_usd: '2.50', monthly_usd: '20.00', org_monthly_usd: '40.00' });
  const people = await db.query<{ user_id: string; daily_usd: string | null; monthly_usd: string | null }>('select user_id, daily_usd, monthly_usd from ai_user_limits');
  expect(Object.fromEntries(people.map((p) => [p.user_id, [p.daily_usd, p.monthly_usd]]))).toEqual({
    // A limit under a cent's worth of tokens rounds up to a cent.
    [ada!.userId]: ['0.01', '10.00'],
    // A person's own month above the organization's comes down to half of it.
    [bob!.userId]: [null, '20.00'],
    [cy!.userId]: ['0.30', null],
  });
  expect((await db.query<{ n: string }>('select sum(cost_usd)::text as n from ai_use'))[0]!.n).toBe('13.525000');
  await db.close();
});

test('an organization with a limit and no limit for each person gets one, at half', async () => {
  const { ctx } = await bare();
  const { principal } = await testUser(ctx, 'ada');
  await ctx.db.exec(BEFORE);
  await ctx.db.query('insert into ai_limits (org_id, org_monthly_tokens) values ($1, 5000)', [principal.orgId]);
  await ctx.db.exec(readFileSync(join(import.meta.dir, '../../migrations/0147_money_limits.sql'), 'utf8'));
  // Five thousand tokens is a cent; an organization's limit is at least two, so a person's fits under it.
  expect((await ctx.db.query('select daily_usd, monthly_usd, org_monthly_usd from ai_limits'))[0]).toEqual({ daily_usd: null, monthly_usd: '0.01', org_monthly_usd: '0.02' });
  await ctx.db.close();
});
