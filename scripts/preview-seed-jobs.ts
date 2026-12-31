/**
 * The preview hub's jobs and restricted area (VAN-5022, VAN-2024, VAN-3114):
 * a catalog with two templates and a job runtime, both stand-ins on the
 * preview's own network; Ada's restricted area; a classifier job that ran
 * by hand last night and moved a journal passage and two pages into it,
 * which wait on her Desk with the run's report; a day brief she picked times for; and Bob, whose
 * brief is on but waits for his next visit, since the runtime holds no
 * grant for him. Every write goes through the hub's API, the job's as its
 * run would make it.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { putSecret } from '../packages/hub/src/secrets.ts';
import { dayOf, instantOf } from '../packages/hub/src/day.ts';
import { tell, tellShelf } from '../packages/hub/src/templates/fixture.ts';
import { SHELF } from './preview-seed-shelf.ts';
import { GATE, MAIL_TEMPLATE } from './preview-seed-day.ts';
import { RUN_INSTALLS, agentRunAnswer } from './preview-seed-job-runs.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
type Person = { readonly headers: Record<string, string>; readonly email: string; readonly id: string };

const CATALOG = { url: 'https://catalog.example.com', token: 'catalog-ask', web: 'https://orrery.example.com' };
const RUNNER = { events: 'https://runtime.example.com/v1/events', token: 'job-runner', pages: 'https://runtime.example.com/', gate: GATE };

/** The environment the hub reads its catalog and job runtime from. */
export const JOBS_ENV = { CATALOG_ASK: JSON.stringify(CATALOG), JOB_RUNNER: JSON.stringify(RUNNER) } as const;

const TEMPLATES = [
  { name: 'classifier', title: 'Classifier', version: 3, owner: 'lead@example.com', runs: 'personal', tools: 'vantage at pages: person', holds: [{ tool: 'vantage', level: 'pages' }], model: 'claude-model', tested: 'passed', fits: 'personal', fence: 'own', settings: 'times: night 02:00' },
  { name: 'day-brief', title: 'Day brief', does: 'Sends you a summary of your day each morning', version: 1, owner: 'lead@example.com', runs: 'personal', tools: 'vantage at journal: person', holds: [{ tool: 'vantage', level: 'journal' }], model: 'claude-model', tested: 'passed', fits: 'personal', settings: 'times: morning 07:00, afternoon 13:00, end of day 17:00', work: 'each' },
  { name: 'weekly-status', title: 'Weekly status', version: 13, owner: 'lead@example.com', runs: 'workspace', tools: 'hub at write: hub', holds: [{ tool: 'hub', level: 'write' }], model: 'claude-model', tested: 'passed' },
  { name: 'nightly-review', title: 'Nightly review', version: 42, owner: 'lead@example.com', runs: 'workspace', tools: 'hub at work: hub', holds: [{ tool: 'hub', level: 'work' }], model: 'claude-model', tested: 'passed' },
  MAIL_TEMPLATE,
  { name: 'stock', title: 'Stock counts', version: 2, owner: 'lead@example.com', runs: 'live', covers: 'workspace', tested: 'passed', tools: 'stock at read: person', holds: [{ tool: 'stock', level: 'read' }] },
];

/** The people the runtime holds no grant for: their jobs wait for their next visit. */
const UNGRANTED = new Set(['bob@example.com']);

/** A stand-in for the catalog and the job runtime; anything else goes to the next stand-in. */
export function jobsEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === RUNNER.events) return Response.json({ state: 'queued' }, { status: 202 });
      const pass = /^https:\/\/runtime\.example\.com\/v1\/people\/([^/]+)\/pass$/.exec(url);
      if (pass) return Response.json({ held: !UNGRANTED.has(decodeURIComponent(pass[1]!)) });
      if (url.startsWith(`${CATALOG.url}/v1/query`)) {
        const asked = JSON.parse(String(init?.body ?? '{}')) as { sources?: { blueprint?: string }[]; columns?: string[] };
        return Response.json(asked.sources?.[0]?.blueprint === 'agent_run' ? agentRunAnswer(asked.columns ?? []) : { columns: [], rows: [] });
      }
      if (url.startsWith(`${CATALOG.url}/v1/ingest/`)) return Response.json(url.endsWith('/runs') ? { id: 'run-ingested' } : {});
      return next(input, init);
    },
    { preconnect: () => undefined },
  );
}

const DAY_TEXT = (pay: string) => `## The Desk work moves up\n\nI walked the Beacon roadmap with Sam this morning. The Desk was planned for March, but two teams wait on it, so we moved it ahead of the reports. Sam tells the reports team today.\n\n${pay}\n\n## The hover card was slow because it asked twice\n\nCy and I looked at why the hover card took so long to open. My agent found that it asked for the same person twice, once for the name and once for the picture. I chose to ask once and keep the answer. It opens at once now, and it ships tomorrow.\n`;
/** The small facts under today's page, as her journal job keeps them. */
const DAY_NOTES = [
  { subject: 'The Desk work moves up', who: 'me', text: 'walked the Beacon roadmap with Sam' },
  { subject: 'The Desk work moves up', who: 'me', text: 'moved the Desk from March to January, ahead of the reports' },
  { subject: 'The Desk work moves up', who: 'other', text: 'Sam tells the reports team today' },
  { subject: 'The hover card was slow because it asked twice', who: 'agent', text: 'timed 40 opens: 1.8 seconds each, 0.9 of it the second call' },
  { subject: 'The hover card was slow because it asked twice', who: 'me', text: 'chose to ask once and keep the answer for 5 minutes' },
  { subject: 'The hover card was slow because it asked twice', who: 'agent', text: 'timed it again after the change: 0.2 seconds' },
];
const PAY = '## Pay review\n\nMy raise comes through in January. Nobody on the team knows yet.';
const NOTES = `# Offsite plan\n\nTwo days in March, the whole Platform team.\n\n::: restricted\nThe budget is tight this year. Two people may move to Payments after it.\n:::\n\nThe agenda goes out next week.\n`;

export async function seedJobs(t: TestApp, call: Call, ada: Person, bob: Person): Promise<void> {
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, DEFAULT_ORG, CATALOG.token, 'preview-catalog');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, DEFAULT_ORG, RUNNER.token, 'preview-runner');
  await tell(t.ctx, DEFAULT_ORG, ...TEMPLATES);
  await tellShelf(t.ctx, DEFAULT_ORG, ...SHELF);
  const area = String((await call(ada.headers, 'PATCH', `/admin/users/${ada.id}`, { area: true }))['area']);
  const home = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [ada.id]))[0]!.slug;

  // Ada's journal for today, and two pages of hers, one with a restricted block.
  const day = dayOf();
  // The morning is written first; the rest of the day after lunch.
  await call(ada.headers, 'POST', '/text/write', { writes: [{ address: `~/journal/${day}`, text: DAY_TEXT(PAY).slice(0, DAY_TEXT(PAY).indexOf('\n## Pay')) }] });
  await call(ada.headers, 'POST', '/text/write', { writes: [{ address: `~/journal/${day}`, text: DAY_TEXT(PAY) }] });
  await call(ada.headers, 'POST', '/journal/notes', { day, notes: DAY_NOTES });
  const page = async (name: string, text: string) =>
    ((await call(ada.headers, 'POST', `/workspaces/${home}/documents`, { name, yaml: `title: ${name}\nviews:\n  - { id: page, kind: doc, title: ${name}, file: pages/page.md }\n`, pages: { 'pages/page.md': text } })) as { document: { id: string } }).document.id;
  const salary = await page('Salary bands', '# Salary bands\n\nThe bands for next year, by level.\n');
  const review = await page('Review notes', '# Review notes\n\nWhat to say in each review.\n');
  await page('Offsite plan', NOTES);

  // Both templates go into every personal space; Ada turns hers on and picks her brief's times.
  await call(ada.headers, 'POST', '/jobs/rules', { template: 'classifier', fit: 'personal', acts: 'do' });
  await call(ada.headers, 'POST', '/jobs/rules', { template: 'day-brief', fit: 'personal' });
  const installs = ((await call(ada.headers, 'GET', '/installs')) as { installs: { id: string; template: string; workspace: string }[] }).installs;
  const mine = (template: string) => installs.find((i) => i.template === template && i.workspace === home)!.id;
  const classifier = mine('classifier');
  await call(ada.headers, 'POST', `/installs/${classifier}/switch`, { on: true });
  await call(ada.headers, 'POST', `/installs/${mine('day-brief')}/switch`, { on: true });
  await call(ada.headers, 'PUT', `/installs/${mine('day-brief')}/values`, { values: { times: ['morning', 'end of day'] } });

  // Bob's brief is on, but the runtime holds no grant for him: it waits for his next visit.
  const bobHome = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [bob.id]))[0]!.slug;
  const bobs = installs.find((i) => i.template === 'day-brief' && i.workspace === bobHome)!.id;
  await call(ada.headers, 'POST', `/installs/${bobs}/switch`, { on: true, person: bob.email });

  // Two space jobs on a schedule in Platform; the catalog answers a month of runs for them and the personal jobs.
  const platform = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where name = 'Platform'"))[0]!.slug;
  const space = async (template: string, cron: string) => {
    const id = String((await call(ada.headers, 'POST', '/installs', { workspace: platform, template, trigger: { on: 'schedule', cron } }))['id']);
    await call(ada.headers, 'POST', `/installs/${id}/switch`, { on: true });
    return id;
  };
  RUN_INSTALLS.status = await space('weekly-status', '0 7 * * 1-5');
  RUN_INSTALLS.review = await space('nightly-review', '0 2 * * *');
  RUN_INSTALLS.classifier = classifier;
  RUN_INSTALLS.briefs = [{ install: mine('day-brief'), person: ada.email }, { install: bobs, person: bob.email }];

  // The classifier runs by hand, and its run moves the pay passage and two pages into the area.
  const run = String((await call(ada.headers, 'POST', `/installs/${classifier}/run`, {}))['run']);
  const job = { ...ada.headers, 'x-vantage-run': run, 'x-vantage-run-kind': `routine:${classifier}` };
  await call(job, 'POST', `/workspaces/${home}/journal/${day}/move`, { passage: PAY });
  for (const id of [salary, review]) await call(job, 'POST', `/documents/${id}/move`, { workspace: area });
  // Its runtime hands in the run's report, which the hub keeps in the area.
  await call(job, 'POST', `/jobs/runs/${run}/report`, { summary: 'Moved one journal passage and two pages into your restricted area.', review: ['Pay review, in your journal for today', 'Salary bands'] });

  // Her day brief wrote its page at seven and again at five, and each shows in her journal where it arrived (VAN-5071).
  const brief = mine('day-brief');
  let version = '';
  for (const [hm, text] of [['07:00', BRIEF_AM], ['17:00', BRIEF_PM]] as const) {
    const ran = String((await call(ada.headers, 'POST', `/installs/${brief}/run`, {}))['run']);
    const as = { ...ada.headers, 'x-vantage-run': ran, 'x-vantage-run-kind': `routine:${brief}` };
    const body = { yaml: 'title: Briefing\nviews:\n  - { id: page, kind: doc, title: Briefing, file: pages/page.md }\n', pages: { 'pages/page.md': text } };
    if (version) await call(as, 'PUT', `/workspaces/${home}/documents/briefing`, { ...body, expectedVersion: version });
    else await call(as, 'POST', `/workspaces/${home}/documents`, { name: 'Briefing', ...body });
    version = (await t.ctx.db.query<{ id: string }>("select d.head_version_id as id from documents d join workspaces w on w.id = d.workspace_id where w.slug = $1 and d.slug = 'briefing'", [home]))[0]!.id;
    await t.ctx.db.query('update job_fires set at = $2 where run = $1', [ran, wallAt(day, hm)]);
    await t.ctx.db.query('update versions set created_at = $2 where id = $1', [version, wallAt(day, hm, 4)]);
  }
  // The day as it went: the morning written at a quarter past eight, the classifier's run at half past noon, the rest of the day at one.
  await t.ctx.db.query('update job_fires set at = $2 where run = $1', [run, wallAt(day, '12:30')]);
  const versions = await t.ctx.db.query<{ id: string }>("select v.id from journal_versions v join workspaces w on w.id = v.workspace_id where w.slug = $1 and v.day = $2 order by v.created_at, v.id", [home, day]);
  for (const [i, hm] of ['08:15', '13:00', '13:05'].entries()) if (versions[i]) await t.ctx.db.query('update journal_versions set created_at = $2 where id = $1', [versions[i]!.id, wallAt(day, hm)]);
  // Each run above is over: nothing is left to send to a runtime the preview does not have.
  await t.ctx.db.query('update job_fires set sent_at = at, last_error = null where sent_at is null and refused is null and held is null');
}

/** An instant on the preview's wall clock: a day, its hour and minute, and minutes after. */
const wallAt = (day: string, hm: string, plus = 0): Date => instantOf(Date.parse(`${day}T${hm}:00Z`) + plus * 60_000);

const BRIEF_AM = `# Morning brief\n\n## Needs you\n\n- Sam waits on your review of the Beacon roadmap since yesterday.\n\n## Due today\n\n- The refund flow review with Payments, at 2 PM.\n- Cy's hover card notes, by end of day.\n\n## Drafts waiting to send\n\n- Reply to the scanner vendor on the renewal, drafted yesterday at 4:40 PM.\n`;
const BRIEF_PM = `# End of day brief\n\n## Closed today\n\n- The hover card shipped with Cy.\n\n## Tomorrow\n\n- The Beacon roadmap review, still open.\n\nNothing else waits on you.\n`;
