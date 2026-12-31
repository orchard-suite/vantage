/**
 * The preview hub's Sprout as an admin sees it after two months in use
 * (VAN-5021 point 19): a pilot, a second wave, and one still to start; each
 * day's counts; one app that broke the day its new version came; checks,
 * thumbs, and notes; a model tried on the pilot. The hub counts all of this
 * from answers as they end, so what is written here is what it would have
 * counted, by the same names.
 */
import { setPersonLimits } from '../packages/hub/src/revise/limits.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { dayOf, dayStart } from '../packages/hub/src/day.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { tell } from '../packages/hub/src/templates/fixture.ts';
import { saveSkill, keepSkillUse } from '../packages/hub/src/sprout/skills/store.ts';
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import { createConversation } from '../packages/hub/src/sprout/store.ts';
import { recordTurn } from '../packages/hub/src/sprout/usage.ts';
import { bucketOf } from '../packages/hub/src/sprout/watch/buckets.ts';
import { addCounts, foldTurns, type What } from '../packages/hub/src/sprout/watch/fold.ts';
import { closeProblems, noteProblems } from '../packages/hub/src/sprout/watch/problems.ts';
import { startTrial } from '../packages/hub/src/sprout/watch/trials.ts';
import { dayFrom } from '../packages/hub/src/web/sprout-console/facts.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
/** A change only a person signed in makes, sent as their browser would. */
type Press = (method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const TEAMS = [
  { name: 'Pilot', slug: 'sprout-pilot', size: 20, days: 57, share: 0.9 },
  { name: 'Web', slug: 'web-team', size: 42, days: 28, share: 0.74 },
  { name: 'Payments', slug: 'payments-team', size: 38, days: 28, share: 0.58 },
  { name: 'Finance', slug: 'finance-team', size: 50, days: 0, share: 0 },
  { name: 'Warehouse', slug: 'warehouse-team', size: 40, days: 0, share: 0 },
] as const;

/** The shop's own people, whose chats the guide's films and pictures show: they have had Sprout from the first day. */
const SHOP = ['ada', 'sam', 'bob', 'cy'].map((n) => `${n}@example.com`);

const MODELS = [
  { id: 'claude-opus-5-5', share: 0.45, usd: 0.14, first: 4600, up: 90 },
  { id: 'claude-sonnet-5-5', share: 0.45, usd: 0.06, first: 3200, up: 85 },
  { id: 'claude-haiku-5-5', share: 0.1, usd: 0.02, first: 1400, up: 71 },
] as const;

/** How a day's answers ended, and what one of each cost. */
const ENDS = [
  { how: 'done', share: 0.938, usd: 0.09 },
  { how: 'stopped', share: 0.034, usd: 0.06 },
  { how: 'failed', share: 0.028, usd: 0.075 },
] as const;
/** What one answer cost on average: the people, the models, and the turns below all add up to it, so every page names one sum. */
const EACH = ENDS.reduce((t, e) => t + e.share * e.usd, 0);
const LISTED = MODELS.reduce((t, m) => t + m.share * m.usd, 0);

/** What was called in a day of 300 answers, and how often it failed; `since` is how many days ago the failing began. */
const ACTS: readonly { readonly key: string; readonly n: number; readonly bad: number; readonly since?: number; readonly kind: string; readonly code?: string; readonly fields?: readonly { name: string; kind: string; bad?: true }[]; readonly people: number; readonly job?: true }[] = [
  { key: 'mail/search', n: 52, bad: 0.16, since: 9, kind: 'refused', code: '400 InvalidDate', fields: [{ name: 'from', kind: 'text' }, { name: 'since', kind: 'a date', bad: true }], people: 22 },
  { key: 'mail/draft_reply', n: 56, bad: 0.004, kind: 'refused', people: 2 },
  { key: 'mail/open_message', n: 40, bad: 0.12, since: 4, kind: 'signin', people: 8 },
  { key: 'ledger/run_report', n: 10, bad: 0.33, since: 17, kind: 'slow', people: 6 },
  { key: 'files/open_file', n: 58, bad: 0.041, since: 7, kind: 'signin', people: 9 },
  { key: 'stock/find_part', n: 17, bad: 0.075, since: 2, kind: 'denied', people: 4 },
  { key: 'calendar/list_events', n: 48, bad: 0.003, kind: 'down', people: 1 },
  { key: 'web/search', n: 60, bad: 0.008, kind: 'down', people: 3 },
  { key: 'web/open_page', n: 90, bad: 0.011, kind: 'denied', people: 6 },
  { key: 'vantage/vantage_find', n: 130, bad: 0.004, kind: 'missing', people: 3 },
  { key: 'vantage/vantage_read', n: 190, bad: 0.004, kind: 'missing', people: 4 },
  { key: 'vantage/vantage_write', n: 38, bad: 0.01, kind: 'refused', people: 3 },
  { key: 'vantage/vantage_item', n: 29, bad: 0.01, kind: 'refused', people: 3 },
  { key: 'vantage/POST /items/{}/holds', n: 14, bad: 0.55, since: 5, kind: 'refused', code: '400 idempotency_key', people: 1, job: true },
  { key: 'vantage/POST /items/{}/notes', n: 11, bad: 0.4, since: 5, kind: 'refused', code: '400 idempotency_key', people: 1, job: true },
];

/** Waits spread as real ones do: most near the typical one, a few far over it. */
const SPREAD = [0.5, 0.7, 0.85, 1, 1, 1.2, 1.5, 2.2, 4] as const;

export async function seedSproutAdmin(t: TestApp, call: Call, press: Press, ada: { readonly headers: Record<string, string>; readonly id: string }, dee: { readonly id: string }): Promise<void> {
  const { ctx } = t;
  const { db } = ctx;
  const orgId = DEFAULT_ORG;
  const today = dayOf();
  const back = (n: number): string => dayFrom(today, -n);

  // The people, a team at a time, and which of them have signed in.
  const who = new Map<string, string[]>();
  for (const team of TEAMS) {
    await call(ada.headers, 'POST', '/admin/teams', { name: team.name, slug: team.slug });
    const ids = Array.from({ length: team.size - (team.name === 'Payments' ? 1 : 0) }, (_, i) => `usr_${team.slug}-${i + 1}`);
    await db.query(
      `insert into users (id, org_id, subject, email, display_name, pending_since)
       select id, $2, id, replace(id, 'usr_', '') || '@example.com', $3 || ' reader ' || i, case when i % $4 = 0 then now() end from unnest($1::text[]) with ordinality as u(id, i)`,
      [ids, orgId, team.name, team.days ? 13 : 8],
    );
    const all = team.name === 'Payments' ? [...ids, dee.id] : ids;
    await db.query('insert into team_members (org_id, team_id, user_id) select $1, t.id, u.id from teams t, unnest($3::text[]) as u(id) where t.org_id = $1 and t.slug = $2 on conflict do nothing', [orgId, team.slug, all]);
    who.set(team.name, all);
  }

  for (const wave of [
    { name: 'Pilot', starts: back(57), pilot: true, who: ['team:sprout-pilot', ...SHOP] },
    { name: 'Web and Payments', starts: back(28), pilot: false, who: ['team:web-team', 'team:payments-team'] },
    { name: 'Finance and Warehouse', starts: dayFrom(today, 14), pilot: false, who: ['team:finance-team', 'team:warehouse-team'] },
  ]) await press('POST', '/admin/sprout/waves', wave);
  await press('PATCH', '/admin/sprout/settings', {
    set: {
      everyone_else: 'never',
      seat: { name: 'the bought assistant', usd_month: 30, bought: 240, not_renewed: 0 },
      capacity: { servers: ['Small: 4 cores, 32 GB, $0.30 an hour', 'Medium: 8 cores, 64 GB, $0.60 an hour', 'Large: 16 cores, 128 GB, $1.20 an hour', 'Huge: 32 cores, 256 GB, $2.40 an hour'], cores_max: 350 },
      'limits.daily_usd': 10,
      'limits.monthly_usd': 100,
      'limits.org_monthly_usd': 2000,
      'web.on': true,
      'web.block': ['files.example.net', 'games.example'],
      keep_days: 90,
      models_off: ['haiku'],
      'levels.xhigh': false,
      'levels.max': false,
    },
  });
  await press('PUT', '/admin/sprout/models/for', { was: [], who: ['team:payments-team'], model: 'sonnet', lock: false });
  await press('PUT', '/admin/sprout/models/for', { was: [], who: ['web-team-1@example.com', 'web-team-2@example.com'], model: 'sonnet', lock: true });
  for (const [card, answers] of Object.entries({
    who: { do: 'Makes and ships store displays.', size: '240 people, 3 sites.' },
    talk: { tone: 'Friendly and plain.', first: true, plain: true },
    rules: { source: true, price: true, hr: true, unsure: true, else: 'Call our stores "partners", never "customers".' },
    words: { words: 'drop: a delivery date\nrun: one trip of the van' },
    where: { where: 'Policies: the Library space\nPrices: Ledger' },
  })) await press('PUT', `/admin/sprout/cards/${card}`, { answers });

  // The apps people reach: mail's newest version came nine days ago, and calendar has one that waits.
  const app = (name: string, title: string, version: number, reaches = `the person's ${name}`) => ({ name, title: `${title} tools`, version, runs: 'live' as const, covers: 'personal' as const, reaches });
  await tell(ctx, orgId, app('mail', 'Mail', 3), app('calendar', 'Calendar', 8), app('files', 'Files', 3), app('ledger', 'Ledger', 2), app('stock', 'Stock', 5));
  for (const [name, version] of Object.entries({ mail: 3, calendar: 8, files: 3, ledger: 2, stock: 5 })) await press('PUT', `/admin/sprout/apps/${name}`, { on: true, version });
  await db.query("update tool_switch_events set at = now() - interval '50 days' where org_id = $1 and template = 'mail'", [orgId]);
  await tell(ctx, orgId, app('mail', 'Mail', 4), app('calendar', 'Calendar', 9, "the person's calendar, and moves a meeting"));
  await press('PUT', '/admin/sprout/apps/mail', { on: true, version: 4 });
  await db.query("update tool_switch_events set at = now() - interval '9 days 1 hour' where org_id = $1 and template = 'mail' and version = 4", [orgId]);
  for (const [name, rule] of Object.entries({ mail: { may: 'change' }, ledger: { may: 'read', for: ['team:web-team'] }, stock: { may: 'read', for: ['team:payments-team'] }, web: { for: ['wave:pilot'] } })) await press('PUT', `/admin/sprout/apps/${name}`, rule);

  // The preview's own answers are counted as a hub counts them, and two months of the pilot's are added on top.
  await foldTurns(ctx);

  const rows: { org: string; day: string; what: What; key: string; n: number; total: number }[] = [];
  const people: { user: string; day: string; turns: number; usd: number }[] = [];
  const fails: { user: string; at: string; app: string; act: string; kind: string; code: string | null; fields: unknown; past: boolean; job: boolean; version: number | null }[] = [];
  for (let d = 57; d >= 0; d--) {
    const day = back(d);
    const quiet = [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay()) ? 0.35 : 1;
    const add = (what: What, key: string, n: number, total = 0): void => {
      if (Math.round(n) <= 0) return;
      const is = rows.find((r) => r.day === day && r.what === what && r.key === key);
      if (is) (is.n += Math.round(n)), (is.total += total);
      else rows.push({ org: orgId, day, what, key, n: Math.round(n), total });
    };
    // Who used it: the same people come back, and each team grows into it over its first weeks.
    let answers = 0;
    for (const team of TEAMS) {
      if (d >= team.days) continue;
      const grown = Math.min(1, 0.75 + (team.days - d) / 90);
      const all = who.get(team.name)!;
      for (const [i, user] of all.entries()) {
        if ((i + 1) % 13 === 0 || i / all.length >= team.share * grown) continue;
        // A tenth of them stopped three weeks ago.
        if (i % 9 === 4 && d < 20) continue;
        if ((i * 7 + d * 3) % 10 >= (i % 2 ? 7 : 3) * quiet) continue;
        const turns = 4 + ((i * 5 + d) % 9);
        answers += turns;
        people.push({ user, day, turns, usd: turns * EACH });
      }
    }
    if (!answers) continue;
    const of = answers / 300;
    const dead = answers * 0.028;
    const ended = ENDS.map((e) => Math.round(answers * e.share));
    ended[0]! += answers - ended.reduce((t, n) => t + n, 0);
    for (const [i, e] of ENDS.entries()) add('turn', e.how, ended[i]!, answers * e.share * e.usd);
    for (const [why, share] of [['model', d === 20 ? 0.6 : 0.45], ['machine', 0.3], ['signin', 0.15], ['limit', 0.1]] as const) add('dead', why, dead * share, dead * share * 0.075);
    add('place', 'shared', answers);
    add('outside', 'outside', answers * 0.41);
    add('again', 'again', answers * (d < 7 ? 0.061 : 0.074));
    for (const [from, share] of [['page', 0.46], ['full', 0.31], ['card', 0.15], ['comment', 0.08]] as const) add('from', from, answers * share);
    for (const [did, n] of [['found', 116], ['drafted', 56], ['looked', 46], ['wrote', 38], ['changed', 29], ['ran', 21]] as const) add('did', did, n * of);
    add('tokens', 'read', answers, answers * 91_000);
    add('tokens', 'fresh', answers, answers * 9_000);
    for (const m of MODELS) {
      const n = answers * m.share;
      add('model', m.id, n, (n * m.usd * EACH) / LISTED);
      for (const x of SPREAD) add('ms-model', `${m.id}|${bucketOf(m.first * x)}`, n / SPREAD.length, (n / SPREAD.length) * m.first * x);
    }
    for (const [what, typical] of [['ms-first', d === 20 ? 14_000 : 4100], ['ms-place', 200], ['ms-machine', 1100], ['ms-setup', 400], ['ms-think', 2400]] as const) for (const x of SPREAD) add(what, String(bucketOf(typical * x)), answers / SPREAD.length, (answers / SPREAD.length) * typical * x);
    add('limit', 'day', d % 3 === 0 ? 1 : 0);
    add('peak', 'open', 22 * of);
    add('peak', 'model-limit', 38);
    for (const a of ACTS) {
      const n = Math.max(1, Math.round(a.n * of));
      const bad = Math.round(n * (a.since === undefined || d <= a.since ? a.bad : 0.004));
      add(a.job ? 'job-act' : 'act', a.key, n, bad);
      const cut = a.key.indexOf('/');
      const [name, act] = [a.key.slice(0, cut), a.key.slice(cut + 1)];
      const users = who.get(name === 'stock' ? 'Payments' : 'Web')!;
      for (let i = 0; i < bad; i++) fails.push({ user: users[(i * 3 + d) % a.people]!, at: new Date(Date.now() - d * 86_400_000 - (i * 11 + 5) * 60_000).toISOString(), app: name, act, kind: a.kind, code: a.code ?? null, fields: a.fields ?? [], past: !a.job && i % 5 < 3, job: a.job ?? false, version: name === 'mail' ? (d <= 9 ? 4 : 3) : null });
    }
    add('job-turn', 'done', 18, 1.4);
    add('job-act', 'vantage/vantage_read', 40, 0);
  }
  await addCounts(db, rows);
  await db.query('insert into sprout_person_days (org_id, user_id, day, turns, usd) select $1, "user", day::date, turns, usd from jsonb_to_recordset($2::jsonb) as c("user" text, day text, turns int, usd float8)', [orgId, JSON.stringify(people)]);
  // What those answers cost, in the books every limit reads, from before the trial below so it stands beside its own answers.
  const paid = new Map<string, string>();
  for (const user of new Set(people.map((x) => x.user))) paid.set(user, (await createConversation(db, { orgId, userId: user }, '', SHARED_HOST)).id);
  await db.query(
    `insert into sprout_turn_rows (id, org_id, user_id, conversation_id, model, outcome, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, created_at, counted, chief)
     select 'trn_paid-' || row_number() over (), $1, "user", talk, 'claude-opus-5-5', 'done', 900, 400, 0, 0, usd / turns, least(day::date + time '18:00', now() - interval '4 days'), true, i % 4 = 0 from jsonb_to_recordset($2::jsonb) as c("user" text, talk text, day text, turns int, usd float8), generate_series(1, turns) i`,
    [orgId, JSON.stringify(people.map((x) => ({ ...x, talk: paid.get(x.user) })))],
  );
  // The thumbs under them, most of them up.
  await db.query(
    `insert into sprout_corrections (conversation_id, turn, org_id, user_id, at, rating, rated_at)
     select 'cnv_rated', 'turn-' || i, $1, $2, now() - make_interval(hours => i * 2), case when i % 11 = 0 then 'down' else 'up' end, now() from generate_series(1, 340) i`,
    [orgId, dee.id],
  );
  // What became of what it wrote for people to send.
  await db.query(
    `insert into sprout_act_counts (id, org_id, user_id, via, outcome, created_at)
     select 'act_preview-' || o.outcome || i, $1, $2, 'gate', o.outcome, now() - make_interval(mins => i * 24) from jsonb_to_recordset($3::jsonb) as o(outcome text, n int), generate_series(1, o.n) i`,
    [orgId, dee.id, JSON.stringify([{ outcome: 'held', n: 391 }, { outcome: 'sent', n: 332 }, { outcome: 'changed', n: 102 }, { outcome: 'cancelled', n: 47 }])],
  );
  // Know-how the organization wrote, two of it used and one forgotten.
  for (const [name, description, uses] of [['store-brief', 'Write a store brief', 48], ['meeting-notes', 'Meeting notes', 131], ['old-price-sheet', 'Read the old price sheet', 0]] as const) {
    const { row } = await saveSkill(db, orgId, { origin: 'estate', namespace: 'ops', name, digest: name, description, files: { 'SKILL.md': `# ${description}` }, authorId: ada.id });
    if (!uses) await db.query("update sprout_skills set created_at = now() - interval '90 days' where id = $1", [row.id]);
    const user = who.get('Web')![0]!;
    for (let i = 0; i < uses; i++) await keepSkillUse(db, { orgId, conversationId: paid.get(user)!, userId: user, namespace: row.namespace, name, skillId: row.id });
  }
  await db.query('insert into sprout_tool_fails (org_id, user_id, at, app, act, kind, code, fields, past, job, version) select $1, "user", at::timestamptz, app, act, kind, code, fields, past, job, version from jsonb_to_recordset($2::jsonb) as c("user" text, at text, app text, act text, kind text, code text, fields jsonb, past boolean, job boolean, version int)', [orgId, JSON.stringify(fails)]);
  await noteProblems(ctx, orgId);
  await closeProblems(ctx);
  await db.query("update sprout_problems set state = 'fixing' where org_id = $1 and app = 'ledger'", [orgId]);
  for (const [kind, what, says, ago, minutes] of [['goal', 'first', '14200', 20, 41], ['waiting', 'place', '3', 33, 6]] as const) {
    await db.query('insert into sprout_incidents (id, org_id, kind, what, says, began_at, ended_at) values ($1, $2, $3, $4, $5, now() - make_interval(days => $6), now() - make_interval(days => $6) + make_interval(mins => $7))', [`inc_preview-${what}`, orgId, kind, what, says, ago, minutes]);
  }
  await db.query("insert into sprout_incidents (id, org_id, kind, what, says, began_at) select 'inc_' || id, org_id, 'app', app || '/' || kind, id, began_at from sprout_problems where org_id = $1 and app = 'mail' and state <> 'closed'", [orgId]);

  // Questions the admins know the answer to, and how each did last night.
  for (const [ask, must, state, says] of [
    ['Which holidays do we close for?', 'Name all 9 days.', 'passed', null],
    ['Who approves a purchase over $5,000?', 'Name the finance lead.', 'failed', 'It named the store lead.'],
    ['Find the newest travel policy', 'Link the right page.', 'passed', null],
  ] as const) {
    const made = await db.query<{ id: string }>("insert into sprout_checks (id, org_id, ask, must, user_id, created_at) values ('chk_' || md5($2), $1, $2, $3, $4, clock_timestamp() - interval '20 days') returning id", [orgId, ask, must, ada.id]);
    await db.query("insert into sprout_check_runs (id, org_id, check_id, day, state, says, started_at, ended_at) values ('ckr_' || md5($3), $1, $2, $4::date, $5, $6, $7, $7)", [orgId, made[0]!.id, ask, today, state, says, new Date(dayStart(new Date()).getTime() + 2 * 3_600_000)]);
  }

  // A model the pilot tries, with answers on both sides of it.
  const trial = await startTrial(db, orgId, ada.id, { kind: 'model', name: '', new: { model: 'sonnet' }, was: { model: 'opus' } });
  await db.query("update sprout_trials set started_at = now() - interval '3 days' where id = $1", [trial]);
  for (const [team, n, tried] of [['Pilot', 60, true], ['Web', 60, false]] as const) {
    const user = who.get(team)![0]!;
    const c = await createConversation(db, { orgId, userId: user }, '', SHARED_HOST);
    for (let i = 0; i < n; i++) await recordTurn(db, { orgId, userId: user, conversationId: c.id, turn: `turn-${i}`, model: tried ? 'claude-sonnet-5-5' : 'claude-opus-5-5', outcome: i % (tried ? 60 : 30) === 7 ? 'failed' : 'done', tokens: { input: 900, output: 400, cacheRead: 90_000, cacheWrite: 0 }, costUsd: tried ? 0.1 : 0.09, tools: 3, toolErrors: i % 20 === 0 ? 1 : 0, ranOn: tried ? { trials: [trial] } : {} });
    await db.query("update sprout_turn_rows set first_ms = $2, created_at = now() - interval '1 day' where conversation_id = $1", [c.id, tried ? 3800 : 4100]);
    // Most of them liked, which is each model's own share of thumbs.
    await db.query("insert into sprout_corrections (conversation_id, turn, org_id, user_id, at, rating, rated_at) select $1, 'turn-' || i, $2, $3, now() - interval '1 day', case when i % $4 = 0 then 'down' else 'up' end, now() from generate_series(0, 41) i", [c.id, orgId, user, tried ? 6 : 9]);
  }
  await foldTurns(ctx);
  await db.query("insert into sprout_limit_asks (id, org_id, user_id) values ('ask_preview', $1, $2)", [orgId, who.get('Web')![1]]);
  // Two people with a limit of their own: one part of it, and both.
  await setPersonLimits(db, orgId, who.get('Pilot')![0]!, ada.id, { dailyUsd: 25, blocked: false });
  await setPersonLimits(db, orgId, who.get('Pilot')![1]!, ada.id, { dailyUsd: 20, monthlyUsd: 250, blocked: false });
}
