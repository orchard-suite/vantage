/**
 * The preview hub's badges (preview-hub.ts calls it, last): a season of what
 * Ada, Sam, Bob, and Cy did, as the badge pass keeps it, then the pass
 * itself, so every badge, share, and first here is worked out as a real
 * hub's is. Ada has seen all of hers and takes news of the next on her own
 * page, so no task or picture of the guide has a card of news over it,
 * whatever she earns while they are made. Sam and Bob looked some days ago,
 * and what they earned since is new to them. Cy has not looked yet. It also
 * says where each person sits, who they report to, what to ask them, and what they build in, for
 * the People list and their profiles.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { badgePass } from '../packages/hub/src/badges/pass.ts';
import { judge } from '../packages/hub/src/badges/judge.ts';
import { settle } from '../packages/hub/src/badges/settle.ts';
import { noteLooked, noteTold } from '../packages/hub/src/badges/news.ts';
import { FIRSTS } from '../packages/hub/src/badges/firsts.ts';
import { createLogger } from '../packages/hub/src/log.ts';
import { writePrefs } from '../packages/hub/src/prefs/repo.ts';

type Counts = Readonly<Record<string, number>>;
const DAY = 86_400_000;

/** How many of each deed each did, and which firsts; the days run back from now. */
const ADA: Counts = { proven: 502, made: 214, page: 38, diagram: 27, deck: 7, decided: 25, restored: 1, rule: 4, 'asked-well': 31, feedback: 18, 'plan-done': 12, sent: 64, 'handed-out': 14, night: 10, 'quiz-right': 21, word: 12, 'sprout-asked': 1, 'sprout-kept': 40, 'job-set-up': 1, 'job-ran': 60, point: 27, 'checked-in': 8, 'made-real': 6, epic: 3, crew: 4, 'linked-to': 9, 'hands-on': 4, 'answered-request': 32, 'type-answered': 3, 'wrote-to-asker': 12, 'case-closed': 11, 'asked-team': 4, 'made-right': 1, 'help-page': 2 };
const SAM: Counts = { proven: 88, made: 61, page: 160, diagram: 4, deck: 11, decided: 6, feedback: 3, 'sprout-asked': 1, 'sprout-kept': 12, point: 160, 'asked-well': 5, 'quiz-right': 6, helped: 2 };
const BOB: Counts = { proven: 54, made: 12, page: 3, night: 11, 'handed-out': 22, sent: 51, feedback: 1, 'sprout-asked': 1, 'sprout-kept': 3 };
const CY: Counts = { proven: 9, made: 4, page: 1, decided: 1 };
/** What Sam and Bob did since they last looked: enough for a few new levels and badges each. */
const SAM_SINCE: Counts = { feedback: 22, diagram: 21, restored: 1 };
const BOB_SINCE: Counts = { page: 22, 'quiz-right': 1, restored: 1 };

export async function seedBadges(t: TestApp, orgId: string, people: { readonly ada: string; readonly sam: string; readonly bob: string; readonly cy: string; readonly dee: string; readonly eve: string; readonly fay: string }): Promise<void> {
  const { db } = t.ctx;
  const log = createLogger('error');
  const now = Date.now();
  const did = async (user: string, counts: Counts, from: number, to: number, tag: string): Promise<void> => {
    const rows = Object.entries(counts).flatMap(([deed, n]) => Array.from({ length: n }, (_, i) => ({ deed, thing: `${tag}-${deed}-${i}`, at: new Date(to - ((to - from) * (n - 1 - i)) / Math.max(1, n) - ((i * 37) % 60) * 60_000) })));
    await db.query("insert into badge_deeds (org_id, user_id, deed, thing, at, until, day, source) select $1, $2, x.deed, x.thing, x.at, x.at, (x.at at time zone 'America/Chicago')::date, 'preview' from unnest($3::text[], $4::text[], $5::timestamptz[]) as x(deed, thing, at) on conflict do nothing", [orgId, user, rows.map((r) => r.deed), rows.map((r) => r.thing), rows.map((r) => r.at)]);
  };
  const firsts = (n: number, step: number): Counts => Object.fromEntries(FIRSTS.filter((_, i) => i % step === 0).slice(0, n).map((f) => [f.deed, 1]));
  // Practice reads the seeded world first; what it gave is thrown away, as an opening does.
  while (await badgePass(t.ctx, log));
  await db.query('delete from badge_awards where org_id = $1', [orgId]);
  await db.query("update badge_people set arrived_at = coalesce(arrived_at, now() - interval '100 days') where user_id = any($1::text[])", [Object.values(people)]);
  const looked = now - 4 * DAY;
  await did(people.ada, { ...firsts(30, 3), ...ADA }, now - 96 * DAY, looked - DAY, 'a');
  await did(people.sam, { ...firsts(20, 4), ...SAM }, now - 90 * DAY, looked - DAY, 's');
  await did(people.bob, { ...firsts(9, 9), ...BOB }, now - 60 * DAY, looked - DAY, 'b');
  await did(people.cy, { ...firsts(4, 11), ...CY }, now - 30 * DAY, looked - DAY, 'c');
  for (const id of Object.values(people)) await judge(db, orgId, id);
  await settle(db, orgId, true);
  await db.query("update badge_awards set given_at = least($2, earned_at + interval '1 minute') where org_id = $1", [orgId, new Date(looked)]);
  for (const id of [people.ada, people.sam, people.bob]) {
    await noteTold(db, id, new Date(looked));
    await noteLooked(db, id, new Date(looked));
  }
  await db.query("update badge_people set looked_at = $2, seen_at = $2, list_told_at = $2 where org_id = $1 and looked_at is not null", [orgId, new Date(looked)]);
  for (const [id, since] of [[people.sam, SAM_SINCE], [people.bob, BOB_SINCE]] as const) {
    await did(id, since, now - 2 * DAY, now - DAY / 2, 'n');
    await judge(db, orgId, id);
    // Given the day it was earned, so it came while they were away.
    await db.query("update badge_awards set given_at = greatest(earned_at, $3) where org_id = $1 and user_id = $2 and given_at > $3", [orgId, id, new Date(looked + DAY)]);
  }
  await db.query("update badge_orgs set state = 'on', opened_at = $2 where org_id = $1", [orgId, new Date(now - 90 * DAY)]);
  await db.query("update badge_list set at = now() - interval '90 days'");
  await settle(db, orgId, false);
  await noteTold(db, people.ada, new Date());
  await noteLooked(db, people.ada, new Date());
  await writePrefs(db, people.ada, { 'badges.show': 'page' });
  const place = [[people.ada, 'Head of store software', 'Store systems', 'North office'], [people.sam, 'Service designer', 'Store systems', 'North office'], [people.bob, 'Engineer', 'Payments', 'North office'], [people.cy, 'Store planner', 'Field', 'East office'], [people.dee, 'Store trainer', 'Field', 'East office'], [people.eve, 'Finance director', 'Payments', 'North office'], [people.fay, 'Data analyst', 'Store systems', 'West office']] as const;
  for (const [id, role, team, office] of place) await db.query('insert into person_roles (org_id, user_id, role, team, office) values ($1, $2, $3, $4, $5) on conflict (org_id, user_id) do update set role = excluded.role, team = excluded.team, office = excluded.office', [orgId, id, role, team, office]);
  // Eve leads Ada and Dee; Ada leads Sam, Bob, and Fay; Dee leads Cy.
  const line = [[people.ada, people.eve], [people.dee, people.eve], [people.sam, people.ada], [people.bob, people.ada], [people.fay, people.ada], [people.cy, people.dee]] as const;
  for (const [id, manager] of line) await db.query('insert into person_managers (org_id, user_id, manager_id) values ($1, $2, $3) on conflict do nothing', [orgId, id, manager]);
  // Ada's own page still waits for her words: the guide shows her writing them.
  const asks = [[people.sam, ['Refunds', 'Shelf labels']], [people.bob, ['Card readers']], [people.cy, ['Store layouts']], [people.dee, ['Opening a store']], [people.fay, ['Price data']]] as const;
  for (const [id, ask] of asks) await writePrefs(db, id, { 'profile.about': { text: '', ask: [...ask] } });
  const builds = [[people.sam, 'beacon'], [people.bob, 'payments'], [people.cy, 'atlas'], [people.dee, 'acme-handbook'], [people.fay, 'beacon'], [people.fay, 'comet']] as const;
  for (const [id, space] of builds) await db.query('insert into space_builders (org_id, workspace_id, user_id, last_at) select org_id, id, $2, now() from workspaces where org_id = $1 and slug = $3 on conflict do nothing', [orgId, id, space]);
}
