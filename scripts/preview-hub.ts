/**
 * The preview hub: an in-process hub, its database on the machine's test
 * Postgres (`packages/hub/src/db/test-server.ts`), seeded with a believable
 * world from the fixture names, served on a port of your choosing, signed
 * in as Ada Example, an org admin. It never ships in the hub image: the
 * sign-in is this script's own, a proxy header it adds to every request.
 *
 *   bun scripts/preview-hub.ts 4400
 *
 * Then open http://localhost:4400. GRAMMAR.md (packages/hub/src/web) says
 * how to point Playwright at it and how a part adds the seed its pages need.
 * Everything is seeded through the hub's own API, so every write lands in
 * the event log as a person's or an agent's would. With
 * VANTAGE_CLOCK set, the whole preview stands on that clock and not the
 * machine's, and with PREVIEW_STANDS (JSON: `at`, and how many times `slow`er) it stands
 * nearly still there once it is seeded (preview-clock.ts).
 */
// First: what the other files read of the time as they load is read on the moved clock.
import { standAt } from './preview-clock.ts';
import { buildersIn, level, settle, workTime } from './preview-settle.ts';
import type { Clock } from '../packages/film/src/clock.ts';
import { asChanges } from '../packages/hub/src/tracking/kind-whole.ts';
import { shippedDef } from '../packages/hub/src/tracking/kinds.ts';
import { testApp, SAMPLE_YAML, type TestApp } from '../packages/hub/src/testing.ts';
import { createWorker } from '../packages/hub/src/worker/loop.ts';
import { createAgent } from '../packages/hub/src/auth/agents.ts';
import { createToken } from '../packages/hub/src/auth/tokens.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { setWorkspaceProgram } from '../packages/hub/src/scopes/repo.ts';
import { setTimeZone } from '../packages/hub/src/day.ts';
import { fileStep } from '../packages/hub/src/tracking/step-ask.ts';
import { seedDocuments } from './preview-seed-docs.ts';
import { rendererEndpoint, seedComments } from './preview-seed-comments.ts';
import { seedShared } from './preview-seed-shared.ts';
import { seedConflicts } from './preview-seed-conflicts.ts';
import { recordsEndpoint, seedRecords } from './preview-seed-records.ts';
import { seedRevision } from './preview-seed-revision.ts';
import { seedStandard } from './preview-seed-standard.ts';
import { seedTime, timeEndpoint } from './preview-seed-time.ts';
import { seedAgents } from './preview-seed-agents.ts';
import { JOBS_ENV, jobsEndpoint, seedJobs } from './preview-seed-jobs.ts';
import { dayEndpoint, seedDay } from './preview-seed-day.ts';
import { seedDays } from './preview-seed-days.ts';
import { CALLS_ENV, callsEndpoint } from './preview-seed-calls.ts';
import { seedJournal } from './preview-seed-journal.ts';
import { seedShowcases } from './preview-seed-showcases.ts';
import { SPROUT_ENV, startSprout } from './preview-seed-summary.ts';
import { seedSpots } from './preview-seed-spots.ts';
import { ASKS_RUN, seedAsks } from './preview-seed-asks.ts';
import { seedStarted } from './preview-seed-started.ts';
import { seedStops } from './preview-seed-stops.ts';
import { seedOwnDesk, seedEveryone, seedRequestList, seedPictures, seedStakeholder } from './preview-seed-pictures.ts';
import { DEPARTMENT_TEAMS, seedDepartment } from './preview-seed-department.ts';
import { seedPlans } from './preview-seed-plans.ts';
import { seedConnectors, seedDrift } from './preview-seed-connectors.ts';
import { seedStepChats } from './preview-seed-chats.ts';
import { seedSources } from './preview-seed-sources.ts';
import { seedChats } from './preview-seed-guide-chats.ts';
import { seedSet } from './preview-seed-set.ts';
import { seedTargets } from './preview-seed-targets.ts';
import { seedSproutAdmin } from './preview-seed-sprout-admin.ts';
import { seedRoom } from './preview-seed-room.ts';
import { seedCorrections, seedPersonas, seedSprout, seedSproutUse } from './preview-seed-sprout.ts';
import { seedYourSprout } from './preview-seed-your-sprout.ts';
import { seedWakes } from './preview-seed-wakes.ts';
import { reviewYaml, seedPack } from './preview-seed-pack.ts';
import { seedGoalLines } from './preview-seed-goals.ts';
import { seedSessions } from './preview-seed-sessions.ts';
import { seedPulse } from './preview-seed-pulse.ts';
import { guideEndpoint, seedGuide } from './preview-seed-guide.ts';
import { seedHandbook } from './preview-seed-handbook.ts';
import { seedPageFacts, seedPages } from './preview-seed-pages.ts';
import { dashboardsEndpoint, seedDashboards } from './preview-seed-dashboards.ts';
import { panelsEndpoint, seedPanels } from './preview-seed-panels.ts';
import { MONEY_ENV, moneyEndpoint, seedMoney } from './preview-seed-money.ts';
import { declareBuilders, SHED_ENV, seedLayers, seedPlaces, seedReads, seedToolUses, seedTrackerNames, shedEndpoint } from './preview-seed-shed.ts';
import { seedSpend } from './preview-seed-spend.ts';
import { seedSearches } from './preview-seed-searches.ts';
import { EPIC_RUNS, seedEpicPlan, seedEpics } from './preview-seed-epic.ts';
import { seedCrossing } from './preview-seed-crossing.ts';
import { seedBadges } from './preview-seed-badges.ts';
import { seedInsights } from './preview-seed-insights.ts';
import { seedHolds } from './preview-seed-holds.ts';
import { seedOrder } from './preview-seed-order.ts';
import { seedReturns } from './preview-seed-returns.ts';
import { seedChanged } from './preview-seed-changed.ts';
import { seedNotes } from './preview-seed-notes.ts';
import { seedMirror } from './preview-seed-mirror.ts';
import { seedClaims } from './preview-seed-claims.ts';
import { seedLinks } from './preview-seed-links.ts';
import { seedBoard } from './preview-seed-board.ts';
import { MAIL_ENV, mailEndpoint, seedSentNote } from './preview-seed-mail.ts';
import { deskEndpoint, seedDesk } from './preview-seed-desk.ts';
import { seedHelpAnswer, seedServiceDesk } from './preview-seed-service-desk.ts';
import { contactsEndpoint, seedContacts } from './preview-seed-contacts.ts';
import { seedSupport } from './preview-seed-support.ts';
import { approvalsEndpoint, seedApprovals } from './preview-seed-approvals.ts';
import { createHubApp, sproutParts } from '../packages/hub/src/web/app.ts';
import { holdStage, seedStage, STAGE_MODELS, type Stage } from './preview-agent.ts';
import { findChrome } from '../packages/renderer/src/index.ts';
import { serve as serveRenderer } from '../packages/renderer/src/server.ts';

const port = Number(process.argv[2] ?? 4400);
if (!Number.isInteger(port) || port <= 0) throw new Error('usage: bun scripts/preview-hub.ts <port>');

/** The person the browser signs in as. */
export const READER = { subject: 'ada', email: 'ada@example.com', name: 'Ada Example' } as const;

type Headers = Record<string, string>;

/** A call to the hub's API that must work; a refusal stops the seed with what the hub said. */
async function call(t: TestApp, headers: Headers, method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
}

/** A person: their own token, their display name, and their address. */
async function person(t: TestApp, subject: string, name: string, admin = false): Promise<{ headers: Headers; email: string; id: string; principal: Principal }> {
  const b = await t.bearer(subject, { admin });
  await t.ctx.db.query('update users set display_name = $2 where id = $1', [b.principal.userId, name]);
  return { headers: b.headers, email: `${subject}@example.com`, id: b.principal.userId, principal: b.principal };
}

/** An agent working for a person, with a token that names it, as the device flow would give one. */
async function agentFor(t: TestApp, userId: string, name: string, host: string): Promise<(run: string) => Headers> {
  const a = await createAgent(t.ctx.db, { orgId: DEFAULT_ORG, userId, name, client: 'claude-code', host });
  const { plaintext } = await createToken(t.ctx.db, { orgId: DEFAULT_ORG, userId, kind: 'personal', name: `${name} on ${host}`, agentId: a.id });
  return (run) => ({ authorization: `Bearer ${plaintext}`, 'x-vantage-run': run, 'x-vantage-agent': 'claude-code' });
}

const TITLES = [
  'A reader sees what waits on them the moment they sign in',
  'Agents report their spend against the budget a person set',
  'A scope hands a topic to an owning team',
  'Records that clash are found when they are written',
  'A diagram keeps its layout when a box is renamed',
  'The Floor shows every agent at work with its step and time',
  'A person steers a run without stopping it',
  'Imported tickets keep their links, their comments, and the person who filed them',
  'The palette finds any item by the first letters of its key',
  'Create takes a title first and asks the rest after',
  'Boards open by state and remember the reader\'s display',
  'A deck exports to slides that open in any tool',
  'Mirrors of a tracker stay read only',
  'A standard is built from accepted records that bind',
  'Exceptions to a standard expire on their own',
  'A run that stops keeps its place for a resume',
  'Search reads every record a reader may open',
  'Approvals wait in one queue, never in chat',
  'An agent page lists what it holds and its runs',
  'The phone shows one review card at a time',
  'Docs, diagrams, and decks share one tree',
  'A key never breaks across two lines',
  'The Room groups a space by who holds what',
  'Delegation hands an item to a person\'s agents',
  'Sign in works behind the estate\'s proxy',
  'Time reads in the reader\'s own zone',
  'A page header carries one mark and one line under it',
  'The hub emits telemetry from its first release',
  'Every view of a kind shares one list engine',
  'A record review shows the line it adds to the standard',
  'Questions to a person wait in their queue',
  'An item\'s parent names the item, never a kind',
  'Settings keep one nav for every screen',
  'The preview hub seeds a believable world',
];

async function seed(t: TestApp): Promise<Stage> {
  const ada = await person(t, READER.subject, READER.name, true);
  const sam = await person(t, 'sam', 'Sam Sample');
  const bob = await person(t, 'bob', 'Bob');
  const cy = await person(t, 'cy', 'Cy');
  const dee = await person(t, 'dee', 'Dee');

  // The scope tree: Acme, its technology department, the Platform team, and the programs it builds.
  const beacon = (await call(t, ada.headers, 'POST', '/workspaces', { name: 'Beacon' })) as { slug: string; id: string };
  const comet = (await call(t, ada.headers, 'POST', '/workspaces', { name: 'Comet' })) as { slug: string; id: string };
  const ember = (await call(t, ada.headers, 'POST', '/workspaces', { name: 'Ember' })) as { slug: string; id: string };
  const platform = (await call(t, ada.headers, 'POST', '/workspaces', { name: 'Platform' })) as { slug: string };
  const payments = (await call(t, sam.headers, 'POST', '/workspaces', { name: 'Payments' })) as { slug: string };
  // The organization's own space and a department's team space: each heads its scope in the Spaces panel.
  const acme = (await call(t, ada.headers, 'POST', '/workspaces', { name: 'Acme' })) as { slug: string };
  const technology = (await call(t, ada.headers, 'POST', '/workspaces', { name: 'Technology' })) as { slug: string };
  await call(t, ada.headers, 'PUT', '/scopes', {
    source: 'hub',
    scopes: [
      // Acme hands its platform topic to the Platform team: Platform's lines on it bind everyone. A request about parcels goes to Beacon.
      { id: 'acme', name: 'Acme', kind: 'organization', topics: { platform: { owner: 'platform', steward: ada.email }, parcels: { owner: 'beacon', name: 'parcels and labels', applies: 'when a parcel goes out, or a label should print another way' } } },
      { id: 'technology', name: 'Technology', kind: 'department', parent: 'acme' },
      { id: 'platform', name: 'Platform', kind: 'team', parent: 'technology', steward: ada.email },
      { id: 'payments', name: 'Payments', kind: 'team', parent: 'technology', steward: sam.email },
      ...DEPARTMENT_TEAMS.map((x) => ({ ...x, steward: ada.email })),
      { id: 'beacon', name: 'Beacon', kind: 'program', parent: 'platform', steward: ada.email },
      { id: 'comet', name: 'Comet', kind: 'program', parent: 'platform', steward: ada.email },
      { id: 'ember', name: 'Ember', kind: 'program', parent: 'platform', steward: ada.email },
    ],
    workspaces: { [acme.slug]: 'acme', [technology.slug]: 'technology', [beacon.slug]: 'beacon', [comet.slug]: 'comet', [ember.slug]: 'ember', [platform.slug]: 'platform', [payments.slug]: 'payments' },
  });
  for (const [ws, program] of [[beacon, 'beacon'], [comet, 'comet'], [ember, 'ember']] as const) await setWorkspaceProgram(t.ctx.db, DEFAULT_ORG, ws.id, program);
  for (const ws of [beacon.slug, comet.slug, platform.slug]) for (const who of [sam, bob, cy, dee]) await call(t, ada.headers, 'POST', `/workspaces/${ws}/grants`, { role: 'author', subjectKind: 'user', subjectId: who.id });
  await call(t, sam.headers, 'POST', `/workspaces/${payments.slug}/grants`, { role: 'author', subjectKind: 'user', subjectId: ada.id });

  // A roadmap kind with items in every state, owned and held by people and agents. It walks the work item's states, so a move below can put an item in each of them.
  const shippedWork = await Bun.file(new URL('../packages/hub/kinds/work-item.vantage.yaml', import.meta.url)).text();
  const workStates = shippedWork.slice(shippedWork.indexOf('views:'));
  // Rules the hub runs (VAN-3176): on a move, on a time, and one a person presses.
  const rules = JSON.stringify([
    { id: 'free-waiting', name: 'Tell the work that waited', when: { on: 'moved', to: 'done' }, do: [{ on: 'waits', note: '{key} is done, so this can start.' }] },
    { id: 'chase-quiet', name: 'Chase work that went quiet', when: { at: '0 9 * * 1', find: 'state: doing -updated: -14d' }, do: [{ tell: { who: 'owner', say: '{key} has not moved in two weeks' } }] },
    { id: 'second-look', name: 'Ask for a second look', when: { press: 'Ask for a second look' }, if: 'state: doing', do: [{ file: { title: 'Look at {title}', set: { size: 'S' }, link: 'relates' } }, { note: 'Asked for a second look.' }] },
  ]);
  const kindYaml = `title: Beacon roadmap\nkind: { prefix: BCN, name: Beacon roadmap, base: roadmap-item, lifecycle: lifecycle, labels: [{ name: size, type: choice, title: Size, choices: [S, M, L, XL] }], parts: [BCD], rules: ${rules} }\n${workStates}`;
  await call(t, ada.headers, 'POST', `/workspaces/${beacon.slug}/documents`, { name: 'Beacon roadmap kind', yaml: asChanges(kindYaml, shippedDef('roadmap-item')) });
  await call(t, sam.headers, 'POST', `/workspaces/${payments.slug}/documents`, { name: 'Payments work kind', yaml: 'title: Payments work\nkind: { prefix: PAY, name: Payments work, base: work-item }\nviews: []\n' });
  const owners = [ada, sam, bob, cy, ada, dee];
  const keys: string[] = [];
  for (const [i, title] of TITLES.entries()) {
    // The three that will ask Ada a question are hers.
    const owner = i >= 24 && i < 27 ? ada : owners[i % owners.length]!;
    const r = (await call(t, ada.headers, 'PUT', '/items', { kind: 'BCN', title, owner: owner.email, ...(i === 4 ? { body: '## Done when\n- The build host draws the diagrams.' } : {}), labels: { size: ['S', 'M', 'L', 'XL'][i % 4] } })) as { key: string };
    keys.push(r.key);
  }
  // A kind of delivery parts under the roadmap's items, so the tree and the parts counts have something to show.
  await call(t, ada.headers, 'POST', `/workspaces/${beacon.slug}/documents`, { name: 'Beacon delivery kind', yaml: 'title: Beacon delivery\nkind: { prefix: BCD, name: Beacon delivery, base: work-item }\nviews: []\n' });
  const PARTS: readonly (readonly [number, string])[] = [[12, 'Find a clash when a record is written'], [12, 'Compare two records side by side'], [12, 'Settle a clash in one act'], [13, 'Draw the Floor card'], [13, 'Show spend against the budget'], [0, 'Write the first queue read']];
  const partKeys: string[] = [];
  for (const [parent, title] of PARTS) partKeys.push(((await call(t, ada.headers, 'PUT', '/items', { kind: 'BCD', title, parent: keys[parent], owner: ada.email })) as { key: string }).key);
  for (const title of ['Card refunds settle the same day','A failed charge retries on a schedule', 'Receipts carry the order key']) await call(t, sam.headers, 'PUT', '/items', { kind: 'PAY', title, owner: sam.email });
  const holders = [sam, bob, cy, dee];
  const start = async (key: string, who: { headers: Headers; email: string }): Promise<void> => {
    await call(t, who.headers, 'POST', `/items/${key}/hold`, { person: 'me' });
    await call(t, who.headers, 'POST', `/items/${key}/move`, { to: 'doing' });
  };
  // 0-11 stay open; 12-19 doing; 20-23 in review; 24-26 wait on Ada with a question; 27-31 done; 32-33 dropped.
  for (let i = 12; i < 34; i++) if (i < 32) await start(keys[i]!, holders[i % holders.length]!);
  for (let i = 20; i < 24; i++) await call(t, holders[i % holders.length]!.headers, 'POST', `/items/${keys[i]}/move`, { to: 'review', note: 'Ready for a look.' });
  const questions = ['Should the page keep showing the old rules until the new team writes its own?', 'Is a week the right window for the Floor\'s spend?', 'Do mirrors count toward the space\'s item total?'];
  // The first offers three choices with a pick, as most questions do; the others ask for a fact in words.
  await call(t, holders[0]!.headers, 'POST', `/items/${keys[24]}/move`, { ask: `**${questions[0]}**`, header: 'Should a team that takes over a topic keep its old rules?', why: 'A topic page lists its rules. When a new team takes the topic over, those rules were written by someone else.', asks: 'choice', choices: [{ label: 'Keep them', line: 'People see the old rules until the team writes its own.', pick: true, because: 'an empty page looks broken.' }, { label: 'Drop them', line: 'The page starts empty for the new team.' }, { label: 'Keep them a month', line: 'People see the old rules for 30 days. Then they go.' }] });
  const facts = [
    { header: 'How many days of agent spending should the Floor page show?', why: 'The Floor page shows what each agent has spent. An agent is building it, and needs to know how far back to count.' },
    { header: 'Should a copied page count as one more item in the space?', why: 'A space says how many items it holds. Some of its pages are copies of pages kept somewhere else.' },
  ];
  for (let i = 25; i < 27; i++) await call(t, holders[i % holders.length]!.headers, 'POST', `/items/${keys[i]}/move`, { ask: questions[i - 24], ...facts[i - 25]!, words: true, asks: 'yours' });
  // A step only Ada can do, as a card on the work it blocks (VAN-3188).
  await fileStep(t.ctx, ada.principal, keys[4]!, { steps: [{ title: 'Sign in to the diagram store on the build host', body: 'Open the build host, run the sign-in command, and finish the prompt in your browser.', needs: 'sign-in', because: 'Only you have the sign-in.', blocks: 1, unseen: 'Only the build host knows who is signed in.', verify: 'Try what the step was for, and see it work.' }] }, crypto.randomUUID());
  for (let i = 27; i < 32; i++) await call(t, holders[i % holders.length]!.headers, 'POST', `/items/${keys[i]}/move`, { to: 'done' });
  for (let i = 32; i < 34; i++) await call(t, ada.headers, 'POST', `/items/${keys[i]}/move`, { to: 'dropped', note: 'Folded into a larger item.' });
  for (const k of partKeys.slice(0, 3)) await start(k, ada);
  for (const k of partKeys.slice(0, 2)) await call(t, ada.headers, 'POST', `/items/${k}/move`, { to: 'done' });

  // Agents: one working now, one that finished, one that stopped before it finished.
  const vantage = await agentFor(t, ada.id, 'beacon', 'studio-mac');
  const comets = await agentFor(t, ada.id, 'comet', 'build-box');
  const triage = await agentFor(t, sam.id, 'triage', 'node-1');
  // The Map's lanes (VAN-3172): run-live works an order, so an order; run-walk took an item outside any order, so a walk-in.
  await call(t, vantage('run-live'), 'POST', `/items/${keys[0]}/hold`, { claim: 120, handout: { name: 'The first queue read', words: 'Take the next open Beacon item.', items: [keys[0], keys[15]] } });
  await call(t, vantage('run-live'), 'POST', `/items/${keys[0]}/move`, { to: 'doing' });
  await call(t, vantage('run-live'), 'POST', '/runs/beat', { seat: { machine: 'studio-mac', app: 't3', session: 'session-live', thread: 'thread-live' } });
  await call(t, vantage('run-walk'), 'POST', `/items/${keys[16]}/hold`, { claim: 120 });
  await call(t, vantage('run-walk'), 'POST', `/items/${keys[16]}/move`, { to: 'doing' });
  await call(t, vantage('run-walk'), 'POST', '/runs/beat', {});
  await call(t, comets('run-done'), 'POST', `/items/${keys[1]}/hold`, { claim: 60 });
  await call(t, comets('run-done'), 'POST', `/items/${keys[1]}/move`, { to: 'doing' });
  await call(t, comets('run-done'), 'POST', `/items/${keys[1]}/release`, { run: { summary: 'Finished the spend report.', proof: ['commit 4242abc'], seconds: 1500, cost: { amount: 1.84, currency: 'USD' } }, move: 'done' });
  // The same agent now works in Payments and holds nothing in Beacon: the Room says where it is.
  await call(t, comets('run-away'), 'POST', '/items/PAY-1/hold', { claim: 120 });
  await call(t, comets('run-away'), 'POST', '/items/PAY-1/move', { to: 'doing' });
  // Its session sits on a machine that listens for the hub, so Ada can write to it once it stops.
  await call(t, ada.headers, 'POST', '/listeners/beat', { machine: 'build-box', apps: ['t3'] });
  await call(t, comets('run-away'), 'POST', '/runs/beat', { seat: { machine: 'build-box', app: 't3', session: 'session-away', thread: 'thread-away' } });
  await call(t, triage('run-stopped'), 'POST', `/items/${keys[2]}/hold`, { claim: 60 });
  await call(t, triage('run-stopped'), 'POST', `/items/${keys[2]}/move`, { to: 'doing' });
  await call(t, triage('run-stopped'), 'POST', '/runs/end', {});
  await call(t, ada.headers, 'PUT', '/items', { item: keys[4], delegate: true });
  // The Floor: a run Ada steers, one she stopped that still beats, another finished with its cost, and a standing delegation.
  await call(t, ada.headers, 'POST', '/runs/run-live/steer', { text: 'Keep the old view until the new one ships.' });
  await call(t, vantage('run-paused'), 'POST', '/runs/beat', {});
  await call(t, vantage('run-paused'), 'POST', `/items/${keys[5]}/hold`, { claim: 120 });
  await call(t, vantage('run-paused'), 'POST', `/items/${keys[5]}/move`, { to: 'doing' });
  await call(t, vantage('run-paused'), 'POST', `/items/${keys[5]}/notes`, { text: 'The cards draw; the spend line is next.' });
  await call(t, ada.headers, 'POST', '/runs/run-paused/stop');
  await call(t, vantage('run-early'), 'POST', `/items/${keys[6]}/hold`, { claim: 60 });
  await call(t, vantage('run-early'), 'POST', `/items/${keys[6]}/release`, { run: { summary: 'Steering reaches the run as a note on its item.', proof: ['commit 7d1e0aa'], seconds: 2400, cost: { amount: 2.4, currency: 'USD' } } });
  const vantageId = (await t.ctx.db.query<{ id: string }>("select id from agents where name = 'beacon'"))[0]!.id;
  await call(t, ada.headers, 'POST', '/delegations', { agent: vantageId, scope: 'beacon', policy: ['file', 'link', 'order', 'status'], never: ['close'], ends: `${new Date().getUTCFullYear() + 1}-01-15` });
  // The runs that still work beat while the preview runs, as a bridge would.
  const beats = [...['run-live', 'run-walk', 'run-paused', 'sess-ask'].map((r) => vantage(r)), comets('run-away')];
  setInterval(() => void Promise.all(beats.map((as) => call(t, as, 'POST', '/runs/beat', {}).catch(() => undefined))), 15_000).unref?.();
  // Beacon runs one builder until an open item ends: the Schedule's held slot names it, and the cap lifts itself when it ships (VAN-3173).
  await call(t, ada.headers, 'PUT', '/steering', { text: `scopes:\n  platform:\n    programs:\n      beacon:\n        cap: 1\n        why: one chain until the audit lifts\n        until: ${keys[3]}\n` });
  // One of Ada's agents stopped before it finished: the Desk's Check and its Floor show it held for a resume.
  await call(t, comets('run-held'), 'POST', `/items/${keys[8]}/hold`, { claim: 60 });
  await call(t, comets('run-held'), 'POST', `/items/${keys[8]}/move`, { to: 'doing' });
  await call(t, comets('run-held'), 'POST', '/runs/end', {});
  // A roadmap change an agent proposes for Ada to accept in parts, and work of hers coming due.
  await call(t, ada.headers, 'POST', `/workspaces/${beacon.slug}/documents`, { name: 'Beacon proposals kind', yaml: 'title: Beacon proposals\nkind: { prefix: BCNP, name: Beacon proposals, base: proposal }\nviews: []\n' });
  const plan = `Move the Desk work up and split it.\n\n\`\`\`proposal\nreason: ${keys[9]} is the next thing people meet, and it is too large for one pass.\nevidence: [${keys[9]}#history]\nchanges:\n  - { id: c1, do: label, item: ${keys[9]}, label: priority, to: high }\n  - { id: c2, do: create, kind: BCN, title: The Desk groups what waits by what the reader must do, labels: { size: S, priority: high } }\n  - { id: c3, do: create, kind: BCN, title: The review stage draws a proposal on what it changes, labels: { size: M } }\n  - { id: c4, do: label, item: ${keys[10]}, label: size, to: S }\n\`\`\`\n`;
  await call(t, sam.headers, 'PUT', '/items', { kind: 'BCNP', title: `Move ${keys[9]} to now and split it into parts`, owner: ada.email, body: plan });
  // One that holds work up says so, and leads the Approve lane with its line (VANW-6609).
  const held = `The beta group cannot start until the Desk has a sign-in page.\n\n\`\`\`proposal\nreason: The beta group waits on a page to sign in from.\nholds: the beta group cannot start until this is accepted\nchanges:\n  - { id: c1, do: create, kind: BCN, title: People sign in to the Desk beta from one page, labels: { size: S, priority: high } }\n\`\`\`\n`;
  await call(t, sam.headers, 'PUT', '/items', { kind: 'BCNP', title: 'People in the beta group can sign in to the Desk', owner: ada.email, body: held });
  // Work Sam asked for that Cy finished: it waits in review for Ada, who owns it, to approve.
  const asked = (await call(t, sam.headers, 'PUT', '/items', { kind: 'BCN', title: 'A key chip opens its hover card on focus', owner: ada.email, labels: { size: 'S' } })) as { key: string };
  await start(asked.key, cy);
  await call(t, cy.headers, 'POST', `/items/${asked.key}/move`, { to: 'review', note: 'Ready for a look.' });
  const soon = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await call(t, ada.headers, 'PUT', '/items', { kind: 'BCN', title: 'The beta group gets the Desk first', owner: ada.email, labels: { due: soon, size: 'S' } });
  // What an answer frees (VAN-5024): open items wait on Ada's questions, and some work toward a milestone with a date.
  await call(t, ada.headers, 'POST', `/workspaces/${beacon.slug}/documents`, { name: 'Beacon milestones kind', yaml: 'title: Beacon milestones\nkind: { prefix: BCNM, name: Beacon milestones, base: milestone }\nviews: []\n' });
  const beta = (await call(t, ada.headers, 'PUT', '/items', { kind: 'BCNM', title: 'Desk beta', labels: { date: new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10) } })) as { key: string };
  for (const [waiter, on] of [[7, 24], [9, 24], [10, 7], [11, 25]] as const) await call(t, ada.headers, 'POST', `/items/${keys[waiter]}/links`, { rel: 'waits-on', target: keys[on] });
  // A step of an item that asks Ada a question: the act it needs lives on its parent, and two items wait on it.
  const step = (await call(t, ada.headers, 'PUT', '/items', { kind: 'BCD', title: 'Retry the warm build for the queue read', parent: keys[24], owner: ada.email, body: 'The build now starts from a warm copy of main, so a retry takes minutes. Open the failed run on its parent and press **Retry**; only the person who asked may retry it. Once it runs, the parent can be proven.' })) as { key: string };
  for (const waiter of [keys[24]!, keys[3]!, keys[4]!]) await call(t, ada.headers, 'POST', `/items/${waiter}/links`, { rel: 'waits-on', target: step.key });
  for (const k of [keys[9], keys[10]]) await call(t, ada.headers, 'POST', `/items/${k}/links`, { rel: 'toward', target: beta.key });
  // An agent asked Ada and let go of the item: the Desk reads it as stopped, with its last note.
  const drafted = (await call(t, ada.headers, 'PUT', '/items', { kind: 'BCN', title: 'Draft a reply to the newest message in the inbox', owner: ada.email, labels: { size: 'S' } })) as { key: string };
  await call(t, comets('run-asked'), 'POST', `/items/${drafted.key}/hold`, { claim: 60 });
  await call(t, comets('run-asked'), 'POST', `/items/${drafted.key}/move`, { to: 'doing' });
  await call(t, comets('run-asked'), 'POST', `/items/${drafted.key}/notes`, { text: 'Read the newest message. Saving the draft failed: the mail service answered 502.' });
  await call(t, comets('run-asked'), 'POST', `/items/${drafted.key}/move`, { ask: 'The mail tools failed, so I could not save the draft. Should I try again once they work, or leave it?', header: 'Try the draft again?', why: 'The reply waits on it.', asks: 'choice', choices: [{ label: 'Try again', line: 'Save the draft once the mail tools work.', pick: true, because: 'The reply is still wanted.' }, { label: 'Drop the draft', line: 'No reply goes out.' }] });
  await call(t, comets('run-asked'), 'POST', `/items/${drafted.key}/release`, {});
  // The days the Agents page draws: each run started hours ago and held its item for part of it, one waits on Ada, one ran overnight into today, one ran three days ago.
  await call(t, comets('run-away'), 'POST', '/runs/run-away/turn', { turn: 'person' });
  for (const [run, key, start, held, freed] of [['run-early', keys[6]!, 30, 29, 14], ['run-done', keys[1]!, 79, 78.5, 77], ['run-stopped', keys[2]!, 6, 5.5, 3], ['run-held', keys[8]!, 5, 4.5, 2], ['run-asked', drafted.key, 4.5, 4, 3.5], ['run-live', keys[0]!, 3.5, 3, 0], ['run-away', 'PAY-1', 2.5, 2, 0], ['run-paused', keys[5]!, 1.5, 1.2, 0]] as const) {
    const item = (await t.ctx.db.query<{ id: string }>('select id from item_rows where key = $1', [key]))[0]!.id;
    const move = async (type: string, hours: number): Promise<unknown> => t.ctx.db.query("update item_events set at = now() - make_interval(secs => $3) where item_id = $1 and type = $4 and (type = 'released' or data ->> 'run' = $2)", [item, run, hours * 3600, type]);
    await t.ctx.db.query('update runs set started_at = now() - make_interval(secs => $2) where id = $1', [run, start * 3600]);
    await move('claimed', held);
    if (!freed) continue;
    await move('released', freed);
    await t.ctx.db.query('update runs set last_at = now() - make_interval(secs => $2), seen_at = now() - make_interval(secs => $2) where id = $1', [run, freed * 3600]);
  }

  // Records: accepted ones, one that binds (the standard), two proposed that wait on Ada, and conflicts of every kind.
  await call(t, ada.headers, 'POST', `/workspaces/${beacon.slug}/registries`, { prefix: 'BEA', name: 'Beacon decisions' });
  await call(t, ada.headers, 'POST', `/workspaces/${comet.slug}/registries`, { prefix: 'CMT', name: 'Comet decisions' });
  const base = { category: 3, decidedOn: '2026-11-20', context: 'Why it was needed.', consequences: 'What follows.' };
  const record = async (who: Headers, prefix: string, extra: Record<string, unknown>): Promise<string> => ((await call(t, who, 'POST', `/registries/${prefix}/decisions`, { ...base, ...extra })) as { decision: { ref: string } }).decision.ref;
  await record(ada.headers, 'BEA', { title: 'Every release is signed',
    context: 'Last spring a store ran a release for two days that nobody had tested. No one could say who let it out, or what it held.',
    decision: 'A release carries a signed landing proof.\n\nA store never installs a release that has none.',
    design: 'The landing check signs the proof when its tests pass. The store reads the signature before it installs.',
    consequences: '### Benefits\n\n- A store can tell a tested release from any other.\n- Every release names the person who landed it.\n\n### Costs\n\n- A fix waits for the check, about four minutes.\n- A lost signing key stops every release until it is replaced.',
    alternatives: [{ option: 'Ask each store to test a release itself', rejected: 'Forty stores would do the same work, and a small store has nobody to do it.' }, { option: 'Write the tests that passed in an email', rejected: 'Nothing stops a release when the email is missing.' }],
    deciders: [ada.email], position: { line: 'Every release carries a signed landing proof', binding: 'must', binds: ['agents', 'systems'] } });
  const spend = await record(sam.headers, 'BEA', {
    title: 'Spend is shown against the budget a person set',
    status: 'proposed',
    context: 'Two programs went over their budget last month. Both heard of it from the bill.',
    decision: 'Each run shows its spend beside its budget.',
    consequences: '### Benefits\n\n- A person sees a costly run while it can still be stopped.\n\n### Costs\n\n- One more line on every run.',
    alternatives: [{ option: 'Send a report each month', rejected: 'The money is gone by then.' }],
    owner: ada.email,
    deciders: [ada.email],
    ask: { question: 'A run spends money, and today no one sees it against the budget they set until the month ends. Should each run show its spend beside its budget?', choices: [{ label: 'Yes, show it', line: 'Every run shows spend beside budget: one more line on each run.', decides: true, pick: true, because: 'Two budgets ran over last month unseen.' }, { label: 'No, monthly is enough', line: 'Nothing changes; spend shows at month end.' }] },
  });
  await record(bob.headers, 'CMT', { title: 'Comet keeps its own release train', status: 'proposed', decision: 'Comet releases on its own schedule.', owner: ada.email });
  await record(ada.headers, 'CMT', { title: 'Comet reads scopes from the hub', decision: 'Comet asks the hub for the scope tree.', deciders: [ada.email] });
  await seedConflicts((h, m, path, b) => call(t, h, m, path, b), ada);
  await seedRevision((h, m, path, b) => call(t, h, m, path, b), ada, vantage('run-revision'), beacon.slug);

  await seedStandard((h, m, path, b) => call(t, h, m, path, b), { ada: ada.headers, sam: sam.headers }, platform.slug);

  // Documents: a diagram, a page, and a deck; a star and favorites.
  const diagram = (await call(t, ada.headers, 'POST', `/workspaces/${beacon.slug}/documents`, { name: 'Beacon map', yaml: SAMPLE_YAML })) as { document: { id: string; slug: string } };
  await call(t, ada.headers, 'POST', `/workspaces/${beacon.slug}/documents`, { name: 'Beacon guide', yaml: 'title: Beacon guide\nviews:\n  - { id: guide, kind: doc, title: Beacon guide, file: pages/guide.md }\n', pages: { 'pages/guide.md': '# Beacon guide\n\nHow Beacon works, and who to ask.\n' } });
  await call(t, ada.headers, 'POST', `/workspaces/${comet.slug}/documents`, { name: 'Comet deck', yaml: 'title: Comet deck\nviews:\n  - { id: talk, kind: deck, title: Comet deck, file: pages/talk.md }\n', pages: { 'pages/talk.md': '## Comet\n\nWhere Comet stands.\n\n## Next\n\nWhat comes next.\n' } });
  await call(t, ada.headers, 'PUT', `/documents/${diagram.document.id}/star`);
  const docs = await seedDocuments((h, method, path, body) => call(t, h, method, path, body), { ada, sam, bob, cy }, { beacon: beacon.slug, comet: comet.slug, platform: platform.slug, payments: payments.slug });
  for (const id of docs.starred) await call(t, ada.headers, 'PUT', `/documents/${id}/star`);
  // Two mentions of Ada on the map: one asks her something, one only tells her.
  const map = `/workspaces/${beacon.slug}/documents/${diagram.document.slug}/comments`;
  await call(t, sam.headers, 'POST', map, { view: 'context', targets: ['shop-api'], text: `<@${ada.email}> should the Shop API box say which service answers it?` });
  await call(t, bob.headers, 'POST', map, { view: 'context', targets: ['orders-db'], text: `<@${ada.email}> I renamed the Orders DB box to match the code.` });
  await call(t, ada.headers, 'PUT', '/me/favorites', { mine: [beacon.slug, comet.slug] });

  // Settings: more runs that report a cost (Money), a token of Ada's own, and an empty team space she owns.
  await call(t, triage('run-priced'), 'POST', `/items/${keys[3]}/hold`, { claim: 60 });
  await call(t, triage('run-priced'), 'POST', `/items/${keys[3]}/release`, { run: { summary: 'Sorted the new tickets.', proof: [], seconds: 600, cost: { amount: 0.62, currency: 'USD' } } });
  await call(t, vantage('run-priced'), 'POST', `/items/${keys[5]}/hold`, { claim: 60 });
  await call(t, vantage('run-priced'), 'POST', `/items/${keys[5]}/release`, { run: { summary: 'Drafted the Floor card.', proof: ['commit 77ab01c'], seconds: 2400, cost: { amount: 3.15, currency: 'USD' } } });
  // A run that says nothing of its cost (Money's runs with no cost).
  await call(t, vantage('run-unpriced'), 'POST', `/items/${keys[5]}/hold`, { claim: 60 });
  await call(t, vantage('run-unpriced'), 'POST', `/items/${keys[5]}/release`, { run: { summary: 'Checked the Floor card again.', proof: [], seconds: 900 } });
  await call(t, ada.headers, 'POST', '/tokens', { name: 'Release pipeline', kind: 'personal', expiresInDays: 90 });
  // A house cap and a limit on one person's agents (Money), and a default for everyone (Preferences).
  await call(t, ada.headers, 'PUT', '/admin/limits', { house: { amount: 300, currency: 'USD' }, people: [{ person: sam.id, amount: 50, currency: 'USD' }] });
  await call(t, ada.headers, 'PUT', '/admin/prefs', { 'dates.clock': '24' });
  await call(t, ada.headers, 'POST', '/workspaces', { name: 'Atlas' });
  // One space put away and one deleted, which an admin can bring back (Data lifecycle).
  for (const [name, act] of [['Spring window', '/workspaces/spring-window/archive'], ['Old till trial', '/admin/workspaces/old-till-trial/disable']] as const) {
    await call(t, ada.headers, 'POST', '/workspaces', { name });
    await call(t, ada.headers, 'POST', act);
  }
  await seedTime(t, (h, m, path, b) => call(t, h, m, path, b), ada, keys);
  await seedJobs(t, (h, m, path, b) => call(t, h, m, path, b), ada, bob);
  await seedAgents(t, (h, m, path, b) => call(t, h, m, path, b), ada, sam);
  await seedDay(t, (h, m, path, b) => call(t, h, m, path, b), ada);
  await seedJournal(t, (h, m, path, b) => call(t, h, m, path, b), ada);
  await seedShowcases(t, (h, m, path, b) => call(t, h, m, path, b), ada, comet.slug);
  await seedConnectors(t, (h, m, path, b) => call(t, h, m, path, b), ada);
  // Her chief of staff's talk of the day before: what the hub woke it with, one question she answered among them.
  const sizes = (await call(t, ada.headers, 'PUT', '/items', { kind: 'BCN', title: 'The beta group sees sizes in its own units', owner: ada.email, labels: { size: 'S' } })) as { key: string; title: string };
  await call(t, comets('run-sizes'), 'POST', `/items/${sizes.key}/move`, { ask: '**Which units do the winter boxes use?** The size page can show one of the two.', header: 'Which units?', why: 'The page is built, and only the units are open.', asks: 'choice', choices: [{ label: 'Centimeters', line: 'The page shows centimeters.', pick: true, because: 'Every supplier sends them.' }, { label: 'Inches', line: 'The page shows inches.' }] });
  await call(t, ada.headers, 'POST', `/items/${sizes.key}/answer`, { option: 'Centimeters' });
  const named = (i: number) => ({ key: keys[i]!, title: TITLES[i]! });
  await seedWakes(t, { orgId: DEFAULT_ORG, userId: ada.id }, { shipped: [named(27), named(28)], stopped: named(3), yours: named(20), answered: { key: sizes.key, title: 'The beta group sees sizes in its own units' }, buried: named(24), open: { key: drafted.key, title: 'Draft a reply to the newest message in the inbox' }, step: named(4) });
  await seedSprout(t, { orgId: DEFAULT_ORG, userId: ada.id }, spend);
  await seedChats(t, { orgId: DEFAULT_ORG, userId: ada.id }, beacon.slug);
  await seedSources(t, { orgId: DEFAULT_ORG, userId: ada.id }, (path) => call(t, ada.headers, 'GET', path));
  await seedComments(t, (m, path, b) => call(t, ada.headers, m, path, b), { orgId: DEFAULT_ORG, userId: ada.id }, beacon.slug);
  await seedSproutUse(t, [ada, sam, bob, cy], [beacon.slug, comet.slug, platform.slug]);
  await seedCorrections(t, [ada, sam, bob, cy]);
  await seedPersonas(t, DEFAULT_ORG, ada.id, platform.slug);
  await seedLayers((m, path, b) => call(t, ada.headers, m, path, b));
  // Only a person signed in changes these, so they go as the browser's own calls do, never on her token.
  const press = (m: string, path: string, b?: unknown): Promise<Record<string, unknown>> => call(t, { 'x-forwarded-user': READER.subject, 'x-forwarded-email': READER.email, origin: `http://localhost:${port}` }, m, path, b);
  await seedYourSprout(t, ada.principal, press, platform.slug);
  await seedStarted((h, m, path, b) => call(t, h, m, path, b), vantage('run-started'), { machine: [keys[13]!, keys[14]!], agent: [keys[12]!], asked: drafted.key }, { headers: sam.headers, items: [keys[24]!, keys[25]!, 'PAY-2'] });
  await declareBuilders(t.ctx, DEFAULT_ORG);
  await seedPlans(t, (h, m, path, b) => call(t, h, m, path, b), ada, sam, vantage('run-plans'), beacon.slug);
  // Parts agents stopped on more than once, under the roadmap's last open item, filed last so every key above keeps its number.
  await seedStops(t, ada, async (title) => ((await call(t, ada.headers, 'PUT', '/items', { kind: 'BCD', title, parent: keys[11], owner: ada.email })) as { key: string }).key, `${keys[11]!} (${TITLES[11]!})`);
  // Ada's goals, last so the roadmap keeps its keys, each measured. Three run the year: two near its pace and one well behind it.
  // One runs three months from the first of this month, so its tick stands at its own period's pace, far from the year's (VAN-3159).
  await call(t, ada.headers, 'POST', `/workspaces/${beacon.slug}/documents`, { name: 'Beacon goals kind', yaml: `title: Beacon goals\nkind: { prefix: BGL, name: Beacon goals, base: goal, ${reviewYaml(new Date())} }\nviews: []\n` });
  const now = new Date();
  const year = now.getUTCFullYear();
  const dayAt = (month: number, day: number): string => new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  const season = { start: dayAt(now.getUTCMonth(), 1), end: dayAt(now.getUTCMonth() + 3, 0) };
  const goals: readonly (readonly [string, number, Record<string, string | number>])[] = [
    ['Every store reads prices from the cache', 92, { year }],
    ['Checkout answers in under a second', 85, { year }],
    ['Half the stores print their own labels', 40, { year }],
    ['Ten stores try the new shelf labels', 20, season],
  ];
  const goalKeys: string[] = [];
  for (const [i, [title, value, period]] of goals.entries()) {
    const goal = (await call(t, ada.headers, 'PUT', '/items', { kind: 'BGL', title, owner: ada.email, labels: { ...period, weight: 25 + i * 5, baseline: 0, target: 100 } })) as { key: string };
    // A year goal has a reading at each past month's end, so the heat map has months to color: the first ran ahead early, the third fell behind.
    const curve = [(f: number) => Math.sqrt(f), (f: number) => f, (f: number) => f * f][i];
    if (curve && 'year' in period) for (let m = 1; m <= now.getUTCMonth(); m++) await call(t, ada.headers, 'POST', `/items/${goal.key}/measure`, { value: Math.round(value * curve(m / (now.getUTCMonth() + 1))), note: `Month ${m} report.` });
    await call(t, ada.headers, 'POST', `/items/${goal.key}/measure`, { value, note: 'Read from the store report.' });
    goalKeys.push(goal.key);
  }
  await t.ctx.db.query("update item_events set at = make_timestamptz($1, substring(data->>'note' from 'Month (\\d+) report')::int, 1, 12, 0, 0, 'UTC') + interval '1 month' - interval '2 days' where item_id in (select id from item_rows where org_id = $2 and key = any($3::text[])) and type = 'measured' and data->>'note' like 'Month % report.'", [year, DEFAULT_ORG, goalKeys]);
  // A line of sight three goals long (VAN-2035): the three year goals under one for the company, and the season's goal under the labels goal, beside one of Sam's.
  const top = (await call(t, ada.headers, 'PUT', '/items', { kind: 'BGL', title: 'Every store sells at the right price', owner: ada.email, labels: { year } })) as { key: string };
  for (const [i, share] of [50, 30, 20].entries()) await call(t, ada.headers, 'POST', `/items/${goalKeys[i]}/links`, { rel: 'part-of', target: top.key, share });
  const crews = (await call(t, ada.headers, 'PUT', '/items', { kind: 'BGL', title: 'Train the store crews on the printers', owner: sam.email, labels: { ...season, baseline: 0, target: 12 } })) as { key: string };
  await call(t, ada.headers, 'POST', `/items/${crews.key}/measure`, { value: 3, note: 'Three crews trained.' });
  await call(t, ada.headers, 'POST', `/items/${goalKeys[3]}/links`, { rel: 'part-of', target: goalKeys[2], share: 60 });
  await call(t, ada.headers, 'POST', `/items/${crews.key}/links`, { rel: 'part-of', target: goalKeys[2], share: 40 });
  // The goals above and beside the team's, so the Goals place shows lines through every level of the scope tree (VAN-5054).
  await seedGoalLines((h, m, path, b) => call(t, h, m, path, b), { ada, sam, bob, cy, dee }, { acme: acme.slug, technology: technology.slug, platform: platform.slug, payments: payments.slug }, top.key, year);
  // The owner says how sure she is of each (VAN-3161): high needs no reason, the others say what is in the way.
  const sure: readonly (readonly [number, string, string?])[] = [[0, 'high'], [1, 'high'], [2, 'medium', 'The label printers ship two weeks late.'], [3, 'low', 'Four of the ten stores have no printer yet.']];
  for (const [i, level, note] of sure) await call(t, ada.headers, 'POST', `/items/${goalKeys[i]}/confidence`, { level, ...(note ? { note } : {}) });
  // One more with a number nobody measured yet, so her pack marks it to look at first (VAN-3161).
  await call(t, ada.headers, 'PUT', '/items', { kind: 'BGL', title: 'Two store managers mentor a new hire', owner: ada.email, labels: { year, weight: 10, baseline: 0, target: 2 } });
  // Two epics with their parts, for the page of work made of smaller parts (VAN-3181).
  const epics = await seedEpics(t, (h, m, path, b) => call(t, h, m, path, b), ada, vantage, payments.slug, platform.slug);
  await seedDepartment(t, (h, m, path, b) => call(t, h, m, path, b), ada, vantage('run-teams'), technology.slug);
  await seedOrder((h, m, path, b) => call(t, h, m, path, b), ada, ember.slug);
  await seedReturns((h, m, path, b) => call(t, h, m, path, b), ada, sam);
  await seedChanged(t, (h, m, path, b) => call(t, h, m, path, b), ada, 'ember');
  await seedDesk((h, m, path, b) => call(t, h, m, path, b), ada, bob, cy);
  beats.push(...EPIC_RUNS.map((r) => vantage(r)));
  // Work that has sat a while, so the Work tab's ages read as a real space's do: a spread of days in its state, some past a week.
  await t.ctx.db.query("update item_rows set state_since = now() - make_interval(days => (abs(hashtext(key)) % 21)) where class in ('in-progress', 'not-started')");
  // Filed over the last two weeks, each on or before the day it entered its state, so the Work tab's days read as a real space's do.
  await t.ctx.db.query("update item_rows set created_at = least(created_at, state_since, now() - make_interval(days => (abs(hashtext(key || 'filed')) % 14), hours => (abs(hashtext(key)) % 9)))");
  // A busy day, so the list folds today past its first rows as a real intake day does.
  await t.ctx.db.query("update item_rows set created_at = now() - make_interval(mins => 5 + (abs(hashtext(key || 'busy')) % 400)) where class = 'not-started' and abs(hashtext(key || 'busy')) % 3 = 0");
  await t.ctx.db.query('update item_rows set state_since = greatest(state_since, created_at)');
  // Filed by several people, one of them often, so the day sentences and Filed by read as a real team's do.
  await t.ctx.db.query("update item_rows set asker_id = case abs(hashtext(key || 'asker')) % 6 when 0 then $1 when 1 then $1 when 2 then $1 when 3 then $2 when 4 then $3 else asker_id end where key not like 'EMB-%' and asker_id is not null and title <> 'I cannot tell which rows are bugs'", [sam.id, bob.id, dee.id]);
  await t.ctx.db.query("update item_rows set updated_at = greatest(created_at, state_since, now() - make_interval(days => (abs(hashtext(key || 'touched')) % 6)))");
  // Runs started through the morning, so the day's timeline on Agents spreads them out.
  await t.ctx.db.query('update runs set started_at = least(started_at, now() - make_interval(mins => 20 + (abs(hashtext(id)) % 300)))');
  await seedSessions(t, (h, m, path, b) => call(t, h, m, path, b), { beacon: vantage, closer: await agentFor(t, ada.id, 'close-shipped', 'runtime') }, keys, 'ins_close');
  // No autovacuum runs in this database, so the planner is told once what the seed wrote: without it the analytics pass runs for many minutes.
  await t.ctx.db.query('analyze');
  await createWorker(t.ctx).drain();
  // After the worker gave Ada's space its task list: her review round asks her, with a pack drafted from the record.
  await seedPack(t, ada.principal, goalKeys);
  await seedDashboards((h, m, path, b) => call(t, h, m, path, b), { ada, sam }, { platform: platform.slug, payments: payments.slug });
  await seedDrift(t);
  // What the guide's pictures need, before the money below spends the house's cap and no agent may take an item.
  await seedPictures(t, (h, m, path, b) => call(t, h, m, path, b), { ada, bob, sam }, vantage, await agentFor(t, bob.id, 'claude', 'shop-laptop'), payments.slug);
  await seedPanels((h, m, path, b) => call(t, h, m, path, b), ada, platform.slug);
  // Nine people on the AI gateway this month, and Ada's and Cy's agent runs (Money).
  const [eve, fay, gus, hal] = await Promise.all([person(t, 'eve', 'Eve'), person(t, 'fay', 'Fay'), person(t, 'gus', 'Gus'), person(t, 'hal', 'Hal')]);
  const gateway = { ada, bob, cy, dee, sam, eve, fay, gus, hal };
  // Before the money: an agent past its cap takes no work.
  await seedAsks(t, (h, m, path, b) => call(t, h, m, path, b), ada, vantage(ASKS_RUN), beacon.slug);
  await seedMoney(t, (h, m, path, b) => call(t, h, m, path, b), gateway, { ada: comets, cy: await agentFor(t, cy.id, 'cy-agent', 'cy-mac') }, { busy: payments.slug, calm: platform.slug, admin: ada.headers });
  await seedSpend(t, (h, m, path, b) => call(t, h, m, path, b), ada, [ada, bob, cy], { platform: platform.slug, technology: technology.slug, programs: [beacon.slug, comet.slug] });
  await seedSearches(t, ada.principal, beacon.slug);
  await seedInsights((h, m, path, b) => call(t, h, m, path, b), ada, beacon.slug, { trouble: keys[8]!, size: keys[9]! });
  await seedGuide(t, (m, path, b) => call(t, ada.headers, m, path, b), ada.principal, beacon.slug, keys.slice(6, 10));
  // What the guide's films need that no page above holds.
  const sprout = await agentFor(t, ada.id, 'sprout', 'the runtime');
  const stage: Stage = { t, admin: ada.principal, call: (m, path, b) => call(t, sprout('run-stage'), m, path, b), decks: beacon.slug };
  await seedStage(stage);
  await seedHandbook(t, (m, path, b) => call(t, ada.headers, m, path, b), ada.principal);
  // Last: the items it files take numbers, and the guide's pictures name items by theirs.
  await seedStepChats(t, (m, path, b) => call(t, ada.headers, m, path, b), { orgId: DEFAULT_ORG, userId: ada.id }, beacon.slug);
  await seedSproutAdmin(t, (h, m, path, b) => call(t, h, m, path, b), press, ada, dee);
  await seedSet((h, m, path, b) => call(t, h, m, path, b), triage('run-set'), { bob: bob.headers, cy: cy.headers, dee: dee.headers }, { requests: `${beacon.slug}/beacon-requests`, work: `${beacon.slug}/beacon-builds-kind` }, ada.email);
  // A job Dee has and never turned on does what she asks for (VAN-3155 point 20).
  await call(t, dee.headers, 'PUT', '/items', { kind: `${beacon.slug}/beacon-requests`, title: 'Send me a summary of my day', labels: { type: 'question' }, body: 'I open three pages every morning to see what I have to do.' });
  await seedToolUses(t.ctx.db, DEFAULT_ORG);
  await seedPlaces(t.ctx.db, DEFAULT_ORG);
  await seedReads(t.ctx, DEFAULT_ORG);
  await seedTrackerNames(t.ctx.db, DEFAULT_ORG);
  await seedRoom(t, { ada: ada.id, sam: sam.id, cy: cy.id, dee: dee.id });
  await seedBadges(t, DEFAULT_ORG, { ada: ada.id, sam: sam.id, bob: bob.id, cy: cy.id, dee: dee.id, eve: eve.id, fay: fay.id });
  await seedHolds(t, (h, m, path, b) => call(t, h, m, path, b), ada, { done: sam.email, open: bob.email, late: cy.email }, ember.slug);
  await seedTargets(t, (m, path, b) => call(t, ada.headers, m, path, b), ada.principal, beacon.slug);
  await seedShared(t, (h, m, path, b) => call(t, h, m, path, b), { ada, sam, bob }, beacon);
  await seedApprovals((h, m, path, b) => call(t, h, m, path, b), ada, comet.slug);
  // A rule Ada pressed, so an item's activity shows what it did.
  await call(t, ada.headers, 'POST', `/items/${keys[17]!}/rule`, { rule: 'second-look' });
  await seedStakeholder((h, m, path, b) => call(t, h, m, path, b), sam, bob, [cy, dee]);
  await seedRequestList((h, m, path, b) => call(t, h, m, path, b), sam, bob, eve);
  await seedEveryone((h, m, path, b) => call(t, h, m, path, b), sam);
  await seedSentNote(t, (m, path, b) => call(t, sam.headers, m, path, b), 'Count the stock without closing the store', 'lee@vendor.example');
  const [own] = await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [cy.id]);
  await seedOwnDesk((h, m, path, b) => call(t, h, m, path, b), own!.slug, cy, dee);
  await seedLinks((m, path, b) => call(t, ada.headers, m, path, b), beacon.slug, { item: 'BCN-10', record: 'BEA-3001', person: 'Sam Sample' });
  await seedBoard((m, path, b) => call(t, ada.headers, m, path, b), beacon.slug);
  await seedPages(t, (m, path, b) => call(t, ada.headers, m, path, b), beacon.slug);
  await seedPageFacts((m, path, b) => call(t, ada.headers, m, path, b), beacon.slug, { ada: ada.email, bob: bob.email, cy: cy.email });
  await seedClaims((m, path, b) => call(t, ada.headers, m, path, b), ada.email);
  await seedMirror(t, (h, m, path, b) => call(t, h, m, path, b), ada, ember.slug);
  await seedSpots(t, (m, path, b) => call(t, ada.headers, m, path, b), beacon.slug, { ada: ada.email, bob: bob.email });
  await seedServiceDesk(t, (h, m, path, b) => call(t, h, m, path, b), ada, { orgId: DEFAULT_ORG, userId: bob.id, principal: bob.principal }, triage('run-mail'));
  await seedNotes(t, (h, m, path, b) => call(t, h, m, path, b), { ada, bob, sam }, vantage, beacon.slug);
  await seedPulse(t, DEFAULT_ORG, sam.id);
  await seedRecords((h, m, path, b) => call(t, h, m, path, b), { ada, sam }, beacon.slug, 'BCB');
  await seedSupport(t, (h, m, path, b) => call(t, h, m, path, b), ada, { gus, fay, sam, hal }, { bob, cy, dee, eve }, await agentFor(t, fay.id, 'claude', 'desk-laptop'));
  // Last of all: their items take numbers after every one a picture names.
  await seedCrossing(t, (h, m, path, b) => call(t, h, m, path, b), ada);
  await seedEpicPlan(t, (h, m, path, b) => call(t, h, m, path, b), ada, epics);
  await seedHelpAnswer((h, m, path, b) => call(t, h, m, path, b), dee, triage('run-help'));
  await seedContacts(t);
  await seedDays(t, (h, m, path, b) => call(t, h, m, path, b), ada, vantage('run-days'), beacon.slug);
  return stage;
}

/** The slide renderer, for the pictures and parts of HTML slides: the one whose address is given, else one of the preview's own, where the machine has a browser to draw with. */
const chrome = findChrome();
const RENDERER = process.env['SLIDE_RENDERER_URL'] ?? (chrome ? `http://127.0.0.1:${serveRenderer({ port: 0, chrome, browsers: 2 }).port}` : undefined);
const started = performance.now();
const t = await testApp({ env: { PUBLIC_URL: `http://localhost:${port}`, TIME_ZONE: 'America/Chicago', ...JOBS_ENV, ...CALLS_ENV, ...MONEY_ENV, ...SHED_ENV, ...SPROUT_ENV, ...MAIL_ENV, ...(RENDERER ? { SLIDE_RENDERER_URL: RENDERER } : {}) }, fetch: rendererEndpoint(RENDERER, recordsEndpoint(guideEndpoint(contactsEndpoint(deskEndpoint(approvalsEndpoint(shedEndpoint(moneyEndpoint(panelsEndpoint(callsEndpoint(dashboardsEndpoint(jobsEndpoint(dayEndpoint(mailEndpoint(timeEndpoint)))))))))))))) });
// The pages' own app offers the models a person may pick, which no credential here could list.
const app = createHubApp(t.ctx, { sprout: { ...sproutParts(t.ctx), models: async () => STAGE_MODELS } });
// The hub reads its days and times in the estate's zone, as main.ts sets it at start; the preview's is Central.
setTimeZone(t.ctx.config.TIME_ZONE);
const stage = await seed(t);
const stands = process.env['PREVIEW_STANDS'];
if (stands) {
  // What the worker makes of the seed is made before anyone looks, so the first picture and the last show the same hub.
  await t.ctx.db.query('analyze');
  await workTime(t.ctx);
  await settle(t.ctx, createWorker(t.ctx));
  await standAt(t.ctx.db, JSON.parse(stands) as Omit<Clock, 'from'>);
  // In one order from the first page on: who reads before the builders are in reads the order they leave.
  await level(t.ctx);
}
Bun.serve({
  port,
  idleTimeout: 0,
  fetch(req) {
    // The preview's own sign-in: every request is Ada's, as a proxy in front of the hub would say.
    const headers = new Headers(req.headers);
    if (!headers.has('x-forwarded-user') && !headers.has('authorization')) {
      headers.set('x-forwarded-user', READER.subject);
      headers.set('x-forwarded-email', READER.email);
    }
    return app.fetch(new Request(req, { headers }));
  },
});
// The worker keeps drawing what a page or an agent saves while the preview runs, as the hub's own worker would.
void createWorker(t.ctx).start();
await startSprout(t);
await holdStage(stage, `http://localhost:${port}`);
if (stands) {
  await buildersIn(t.ctx);
  await level(t.ctx);
}
console.log(`preview hub on http://localhost:${port}, signed in as ${READER.name}, seeded in ${Math.round(performance.now() - started)} ms`);
