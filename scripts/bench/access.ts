/**
 * Access at scale (VAN-2012, VAN-3049; ORC-1009). The check that hides a
 * restricted, unbundled, or sensitive document runs on every read, list,
 * count, and search. This bench seeds an organization of one size straight
 * into a database of its own on the Postgres server it is given, then
 * times each read through the hub's own functions, beside the same read
 * with no check, so the cost of the check shows on its own. The database
 * is dropped when the bench ends.
 *
 *   bun scripts/bench/access.ts --server postgres://postgres:pw@localhost:5432/postgres \
 *     [--size small|medium|large] [--runs 20] [--json out.json] [--keep]
 *
 * --keep leaves the database behind and names it, to look at a plan.
 *
 * The shape follows ORC-1009 per person: 700 documents each. Half as many
 * team workspaces as people, one in ten holding 10,000 documents and the
 * rest 222; every person a personal workspace of 100. One team workspace
 * in twenty restricts a folder and five documents, one in fifty marks a
 * folder sensitive, and there is a bundle for every ten people, holding a
 * workspace, a folder of a large workspace, a document, and sometimes a
 * page or another bundle. Two probe readers are added: one who is granted
 * the first large workspace, and one who reaches it only by a bundle.
 */
import { writeFileSync } from 'node:fs';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import type { Db } from '../../packages/hub/src/db/db.ts';
import { migrate } from '../../packages/hub/src/db/migrate.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { accessView, documentHidden, documentShown, hiddenIn } from '../../packages/hub/src/access/narrowing.ts';
import { listDocuments } from '../../packages/hub/src/documents/repo.ts';
import { searchDocuments, searchWorkspaceIds } from '../../packages/hub/src/search.ts';
import { joinedWorkspaceIds } from '../../packages/hub/src/bundles/repo.ts';
import type { Principal } from '../../packages/hub/src/auth/principal.ts';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string): string => {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is needed`);
  return v;
};
const SIZES = { small: 100, medium: 1_000, large: 10_000 } as const;
const size = opt('size', 'small');
if (!(size in SIZES)) throw new Error(`--size is one of ${Object.keys(SIZES).join(', ')}`);
const PEOPLE = SIZES[size as keyof typeof SIZES];
const RUNS = Number(opt('runs', '20'));
const log = (line: string): void => console.error(`${new Date().toISOString().slice(11, 19)} ${line}`);

const TEAMS = Math.max(8, PEOPLE / 20);
const TEAM_WS = PEOPLE / 2;
const BUNDLES = Math.max(10, PEOPLE / 10);

/** The whole organization, in SQL that makes each table in one statement. */
function seedSql(): string[] {
  const big = 'i % 10 = 1';
  const team = (k: string): string => `'tm' || ((${k}) % ${TEAMS} + 1)`;
  return [
    `insert into orgs (id, name, slug) values ('o', 'Acme', 'acme')`,
    `insert into users (id, org_id, subject, email) select 'u' || i, 'o', 's' || i, 'p' || i || '@example.com' from generate_series(1, ${PEOPLE}) i`,
    `insert into users (id, org_id, subject, email) values ('ua', 'o', 'sa', 'granted@example.com'), ('ub', 'o', 'sb', 'bundled@example.com')`,
    `insert into teams (id, org_id, name, slug) select 'tm' || i, 'o', 'Team ' || i, 'team-' || i from generate_series(1, ${TEAMS}) i`,
    `insert into teams (id, org_id, name, slug) values ('tmb', 'o', 'Probe', 'probe')`,
    `insert into team_members (org_id, team_id, user_id) select 'o', t, 'u' || i from generate_series(1, ${PEOPLE}) i, unnest(array[${team('i')}, ${team('i * 7 + 3')}]) t on conflict do nothing`,
    // The granted probe is in the first large workspace's author team; the bundled probe only in a team of its own.
    `insert into team_members (org_id, team_id, user_id) values ('o', ${team('3')}, 'ua'), ('o', 'tm1', 'ua'), ('o', 'tmb', 'ub')`,
    `insert into workspaces (id, org_id, kind, name, slug) select 'tw' || i, 'o', 'team', 'Team space ' || i, 'tw-' || i from generate_series(1, ${TEAM_WS}) i`,
    `insert into workspaces (id, org_id, kind, name, slug, owner_user_id) select 'pw' || i, 'o', 'personal', 'Personal ' || i, 'pw-' || i, 'u' || i from generate_series(1, ${PEOPLE}) i`,
    `insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id)
       select 'g' || i || '-' || k, 'o', 'tw' || i, case k when 0 then 'author' else 'viewer' end, 'team', ${team('i * 3 + k')}
         from generate_series(1, ${TEAM_WS}) i, generate_series(0, 2) k on conflict do nothing`,
    `insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) select 'go' || i, 'o', 'tw' || i, 'viewer', 'org', 'o' from generate_series(1, ${TEAM_WS}) i where i % 10 = 2`,
    `insert into folders (id, org_id, workspace_id, name, slug) select 'f' || i || '_' || k, 'o', 'tw' || i, 'Folder ' || k, 'folder-' || k from generate_series(1, ${TEAM_WS}) i, generate_series(1, 5) k`,
    `insert into folders (id, org_id, workspace_id, name, slug, parent_id) select 'f' || i || '_' || k, 'o', 'tw' || i, 'Folder ' || k, 'folder-' || k, 'f' || i || '_' || (k - 5) from generate_series(1, ${TEAM_WS}) i, generate_series(6, 10) k`,
    // One in eleven documents sits at the top; the rest in folders, half of them a level down.
    `insert into documents (id, org_id, workspace_id, name, slug, folder_id, search)
       select 'd' || i || '_' || n, 'o', 'tw' || i, 'Doc ' || n, 'doc-' || n, case when n % 11 = 0 then null else 'f' || i || '_' || (n % 11) end,
              to_tsvector('english', 'alpha' || (n % 2000) || ' beta' || ((n * 7) % 3000) || case when n % 10 = 0 then ' common' else '' end || case when n % 5000 = 7 then ' scarce' else '' end)
         from generate_series(1, ${TEAM_WS}) i, generate_series(1, case when ${big} then 10000 else 222 end) n`,
    `insert into documents (id, org_id, workspace_id, name, slug, search)
       select 'q' || i || '_' || n, 'o', 'pw' || i, 'Note ' || n, 'note-' || n, to_tsvector('english', 'alpha' || (n % 2000) || case when n % 10 = 0 then ' common' else '' end)
         from generate_series(1, ${PEOPLE}) i, generate_series(1, 100) n`,
    `insert into restrictions (org_id, workspace_id, target_kind, target_id, readers, set_by)
       select 'o', 'tw' || i, 'folder', 'f' || i || '_3', jsonb_build_array(jsonb_build_object('kind', 'team', 'id', ${team('i * 3 + 1')})), 'u1' from generate_series(1, ${TEAM_WS}) i where i % 20 = 1`,
    `insert into restrictions (org_id, workspace_id, target_kind, target_id, readers, set_by)
       select 'o', 'tw' || i, 'document', 'd' || i || '_' || n, jsonb_build_array(jsonb_build_object('kind', 'user', 'id', 'u' || (i % ${PEOPLE} + 1))), 'u1'
         from generate_series(1, ${TEAM_WS}) i, generate_series(1, 5) n where i % 20 = 1`,
    `insert into sensitive_marks (org_id, workspace_id, target_kind, target_id, set_by) select 'o', 'tw' || i, 'folder', 'f' || i || '_4', 'u1' from generate_series(1, ${TEAM_WS}) i where i % 50 = 1`,
    `insert into bundles (id, org_id, slug, name, audience, created_by)
       select 'b' || j, 'o', 'bundle-' || j, 'Bundle ' || j,
              case when j % 10 < 6 then jsonb_build_array(jsonb_build_object('kind', 'team', 'id', ${team('j')}))
                   when j % 10 < 8 then jsonb_build_array(jsonb_build_object('kind', 'user', 'id', 'u' || (j % ${PEOPLE} + 1)))
                   when j % 10 = 8 then '[{"kind":"org"}]'::jsonb else '[{"kind":"public"}]'::jsonb end, 'u1'
         from generate_series(1, ${BUNDLES}) j`,
    `insert into bundles (id, org_id, slug, name, audience, created_by) values ('bprobe', 'o', 'probe', 'Probe', '[{"kind":"team","id":"tmb"}]', 'u1')`,
    // Each bundle holds a small workspace, a folder of a large one, and a document of a third; some a page or another bundle.
    `insert into bundle_members (bundle_id, kind, target, workspace_id, added_by)
       select 'b' || j, 'workspace', 'tw' || w, 'tw' || w, 'u1' from generate_series(1, ${BUNDLES}) j, lateral (select ((j * 7) % ${TEAM_WS}) + 1 as w) x where w % 10 <> 1`,
    `insert into bundle_members (bundle_id, kind, target, workspace_id, added_by)
       select 'b' || j, 'folder', 'f' || w || '_2', 'tw' || w, 'u1' from generate_series(1, ${BUNDLES}) j, lateral (select 10 * (j % ${TEAM_WS / 10}) + 1 as w) x`,
    `insert into bundle_members (bundle_id, kind, target, workspace_id, added_by)
       select 'b' || j, 'document', 'd' || w || '_9', 'tw' || w, 'u1' from generate_series(1, ${BUNDLES}) j, lateral (select ((j * 13) % ${TEAM_WS}) + 1 as w) x`,
    `insert into bundle_members (bundle_id, kind, target, added_by) select 'b' || j, 'bundle', 'b' || (j + 1), 'u1' from generate_series(1, ${BUNDLES} - 1) j where j % 50 = 0`,
    `insert into bundle_members (bundle_id, kind, target, workspace_id, added_by) values ('bprobe', 'folder', 'f1_2', 'tw1', 'u1'), ('bprobe', 'document', 'd1_100', 'tw1', 'u1')`,
    // Pages for every document in a workspace a bundle or a restriction touches, where the check reads them.
    `insert into things (id, org_id, kind, home_id, name, workspace_id)
       select 'p' || d.id || '_' || k, 'o', 'page', d.id, 'pages/p' || k || '.md', d.workspace_id
         from documents d, generate_series(1, 2) k
        where d.workspace_id in (select workspace_id from bundle_members where workspace_id is not null union select workspace_id from restrictions)`,
    `insert into bundle_members (bundle_id, kind, target, workspace_id, added_by)
       select 'b' || j, 'page', 'pd' || w || '_20_1', 'tw' || w, 'u1' from generate_series(1, ${BUNDLES}) j, lateral (select 10 * (j % ${TEAM_WS / 10}) + 1 as w) x where j % 20 = 0`,
    `insert into bundle_people (bundle_id, user_id, kind) select 'b' || j, 'ub', 'joined' from generate_series(1, ${BUNDLES}) j where j % 10 >= 8 and j <= 200`,
    `insert into bundle_people (bundle_id, user_id, kind) values ('bprobe', 'ub', 'joined')`,
    `insert into bundle_people (bundle_id, user_id, kind) select 'b' || j, 'ua', 'joined' from generate_series(1, ${BUNDLES}) j where j % 10 >= 8 and j <= 200`,
  ];
}

interface Task {
  readonly name: string;
  /** The read through the hub's own function, with the check. */
  readonly checked: () => Promise<number>;
  /** The same read with no check, where one can be had. */
  readonly bare?: () => Promise<number>;
}

interface Timing { readonly p50: number; readonly p95: number; readonly max: number; readonly rows: number }

async function time(run: () => Promise<number>): Promise<Timing> {
  for (let i = 0; i < 2; i++) await run();
  const ms: number[] = [];
  let rows = 0;
  for (let i = 0; i < RUNS; i++) {
    const t = performance.now();
    rows = await run();
    ms.push(performance.now() - t);
  }
  ms.sort((a, b) => a - b);
  const pct = (p: number): number => ms[Math.min(ms.length - 1, Math.floor((p / 100) * ms.length))]!;
  return { p50: pct(50), p95: pct(95), max: ms[ms.length - 1]!, rows };
}

function reader(id: string, teams: string[]): Principal {
  return { userId: id, orgId: 'o', subject: id, admin: false, teamIds: teams, surface: 'api', via: 'none' };
}

function tasks(db: Db, a: Principal, b: Principal, aWorkspaces: string[]): Task[] {
  const count = (rows: unknown[]): number => rows.length;
  // The search the hub runs, over the same workspaces, with no check.
  const bareSearch = async (q: string): Promise<number> => {
    const ids = [...new Set([...(await searchWorkspaceIds(db, a)), ...(await joinedWorkspaceIds(db, a))])];
    return count(await db.query(
      `select d.id, d.slug, w.slug as wslug, d.name, d.form,
              ts_headline('english', coalesce(v.yaml, d.name), websearch_to_tsquery('english', $1), 'MaxFragments=1, MaxWords=12, MinWords=4') as headline,
              ts_rank(d.search, websearch_to_tsquery('english', $1)) as rank
         from documents d join workspaces w on w.id = d.workspace_id left join versions v on v.id = d.head_version_id
        where d.workspace_id = any($2::text[]) and d.search @@ websearch_to_tsquery('english', $1)
        order by rank desc, d.name limit 20`,
      [q, ids],
    ));
  };
  const outline = (check: boolean): string => `select workspace_id, count(*)::int as n from documents d${check ? ` ${accessView('$1', '$2', '$3')}` : ''} where workspace_id = any($1::text[])${check ? ` and ${documentShown('d')}` : ''} group by workspace_id`;
  return [
    { name: 'read one: granted, in a restricted folder two levels down', checked: async () => Number(await documentHidden(db, a, 'd1_8')), bare: async () => count(await db.query('select id from documents where id = $1', ['d1_8'])) },
    { name: 'read one: by a bundle, through a held folder', checked: async () => Number(await documentHidden(db, b, 'd1_7')), bare: async () => count(await db.query('select id from documents where id = $1', ['d1_7'])) },
    { name: 'read one: by a bundle, not held', checked: async () => Number(await documentHidden(db, b, 'd1_5')) },
    { name: 'list a large workspace: granted (10,000 documents)', checked: async () => count(await listDocuments(db, 'tw1', a)), bare: async () => count(await listDocuments(db, 'tw1')) },
    { name: 'list a large workspace: by a bundle', checked: async () => count(await listDocuments(db, 'tw1', b)) },
    { name: 'list a small workspace: granted (222 documents)', checked: async () => count(await listDocuments(db, 'tw3', a)), bare: async () => count(await listDocuments(db, 'tw3')) },
    { name: 'what a large workspace hides: by a bundle', checked: async () => (await hiddenIn(db, b, 'tw1')).documents.size },
    { name: `count each workspace: granted (${aWorkspaces.length} workspaces)`, checked: async () => count(await db.query(outline(true), [aWorkspaces, a.userId, [...a.teamIds]])), bare: async () => count(await db.query(outline(false), [aWorkspaces])) },
    { name: 'search a common word: granted', checked: async () => (await searchDocuments(db, a, 'common')).length, bare: () => bareSearch('common') },
    { name: 'search a scarce word: granted', checked: async () => (await searchDocuments(db, a, 'scarce')).length, bare: () => bareSearch('scarce') },
    { name: 'search a common word: by bundles', checked: async () => (await searchDocuments(db, b, 'common')).length },
  ];
}

const server = opt('server');
const name = `vantage_access_${size}_${Date.now().toString(36)}`;
const admin = connectPostgres(server, silentLogger, { max: 1 });
await admin.exec(`create database ${name}`);
const db = connectPostgres(Object.assign(new URL(server), { pathname: `/${name}` }).toString(), silentLogger, { max: 4 });
let out: { size: string; people: number; documents: number; seedSeconds: number; results: (Timing & { name: string; bare?: Timing })[] } | undefined;
try {
  await migrate(db, silentLogger);
  const started = performance.now();
  // Seeded with the hub's triggers off, as a restore would be: they feed the index and the catalog, which no read here touches.
  await db.transaction(async (tx) => {
    await tx.exec('set local session_replication_role = replica');
    for (const sql of seedSql()) await tx.exec(sql);
  });
  await db.exec('vacuum analyze');
  const seedSeconds = (performance.now() - started) / 1000;
  const documents = (await db.query<{ n: number }>('select count(*)::int as n from documents'))[0]!.n;
  log(`${size}: ${PEOPLE} people, ${documents} documents, seeded in ${Math.round(seedSeconds)} s`);

  const a = reader('ua', ['tm1', `tm${(3 % TEAMS) + 1}`]);
  const b = reader('ub', ['tmb']);
  const aWorkspaces = (await db.query<{ id: string }>(
    `select distinct w.id from workspaces w join grants g on g.workspace_id = w.id where (g.subject_kind = 'org') or (g.subject_kind = 'team' and g.subject_id = any($1::text[]))`,
    [[...a.teamIds]],
  )).map((r) => r.id);
  const results = [];
  for (const t of tasks(db, a, b, aWorkspaces)) {
    const checked = await time(t.checked);
    const bare = t.bare ? await time(t.bare) : undefined;
    results.push({ name: t.name, ...checked, ...(bare ? { bare } : {}) });
    log(`${t.name}: p50 ${checked.p50.toFixed(1)} ms${bare ? `, bare ${bare.p50.toFixed(1)} ms` : ''}`);
  }
  out = { size, people: PEOPLE, documents, seedSeconds, results };
  const n = (x: number): string => x.toFixed(1).padStart(8);
  console.log(`\n${size}: ${PEOPLE} people, ${documents} documents\n`);
  console.log(`${'read'.padEnd(62)} ${'rows'.padStart(6)} ${'p50 ms'.padStart(8)} ${'p95 ms'.padStart(8)} ${'bare p50'.padStart(8)}`);
  for (const r of results) console.log(`${r.name.padEnd(62)} ${String(r.rows).padStart(6)} ${n(r.p50)} ${n(r.p95)} ${r.bare ? n(r.bare.p50) : '       -'}`);
  if (args.includes('--json')) writeFileSync(opt('json'), JSON.stringify(out, null, 2));
} finally {
  await db.close();
  if (args.includes('--keep')) log(`kept database ${name}`);
  else await admin.exec(`drop database if exists ${name} with (force)`);
}
process.exit(0);
