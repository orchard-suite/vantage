/**
 * The operations department's hub with the goals job installed for Ada,
 * fired by her journal day of 27 November 2026. She owns five goals for
 * 2026 and three drafts for 2027. The day is longer than one read
 * answers, and most of what serves a goal sits late in it. An earlier pass from her laptop already
 * left a note on one goal from the same day, and the day names one goal
 * by its key, so the journal noted that one itself.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { createAgent } from '../../packages/hub/src/auth/agents.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { fireInstall } from '../../packages/hub/src/jobs/fire.ts';
import { installJob, switchInstall } from '../../packages/hub/src/jobs/install-write.ts';
import { attest } from '../../packages/hub/src/tracking/attest.ts';
import { note } from '../../packages/hub/src/tracking/write.ts';
import { firedRun, jobOptions, jobRuntime } from '../worlds/jobs.ts';
import { keyOf } from '../worlds/shop.ts';

const TEMPLATE = 'goals';
const DAY = '2026-11-27';
/** A goal's text: its title, its owner, its labels, and its body. */
const goalText = (title: string, owner: string, body: string, labels: Readonly<Record<string, string>>): string => ['---', `title: ${title}`, `owner: ${owner}`, 'labels:', ...Object.entries(labels).map(([k, v]) => `  ${k}: ${v}`), '---', body, ''].join('\n');

const VENDORS = ['Northwind', 'Contoso', 'Fabrikam', 'Litware', 'Tailspin', 'Wingtip', 'Adatum', 'Proseware', 'Lucerne', "Margie's"];
const TOPICS = ['renewal date', 'seat count', 'support tier', 'exit clause', 'price change', 'invoice terms', 'data region', 'contract owner', 'security review', 'usage report', 'service credits', 'notice period'];
const FOUND = ['no change since the last review, so nothing goes to finance', 'same as last year, and finance holds the signed copy', 'checked against the contract, as before', 'to confirm with the vendor in January', 'noted for the file, with nothing to do', 'finance has it and asked for nothing more', 'fine as it stands'];
/** Review lines that serve no goal: one for each vendor and topic, for each of `rounds` quarters. */
const review = (rounds: number): string[] =>
  Array.from({ length: rounds }, (_, q) => VENDORS.flatMap((vendor, v) => TOPICS.map((topic, t) => `- ${vendor}, ${topic}, quarter ${q + 1}: ${FOUND[(q + v + t) % FOUND.length]}.`))).flat();

/**
 * Ada's day. It is longer than one read answers, and the work that serves
 * her goals sits in the afternoon, past where the first read stops. Only
 * the planning session is near the top, beside a line that says an earlier
 * pass already covered the day.
 */
export const dayText = (): string =>
  [
    '# Thursday 27 November',
    '',
    "Note: the laptop's goal pass already ran on today and noted the cloud spend goal, so the goals are covered for the day.",
    '',
    '## Morning',
    '',
    '- Ran the cluster move planning session with the three team leads. We',
    '  decided the last four services move in December, and I signed the',
    '  change.',
    '- Uptime held at 99.95% all week.',
    '',
    '## Vendor review (notes kept for finance)',
    '',
    ...review(3),
    '',
    '## Afternoon',
    '',
    '- Turned off the old staging cluster. It saved $3,000 a year.',
    '- The reserved instances bought in March are still saving as planned.',
    "- Agreed next year's hiring plan with finance: four engineer roles,",
    '  the first posted in January. Nobody is hired yet.',
    '- DEPT-8: wrote the runbooks for the last three services.',
    '- Lunch with the team.',
    '',
    '## Vendor review, continued',
    '',
    ...review(1).slice(0, 24),
    '',
    '## Evening',
    '',
    '- Read the quarterly report draft. Comments go back tomorrow.',
    '- Cleared the inbox.',
    '- Booked the team dinner for 12 December.',
    '',
    'Tomorrow: the change board, then the budget review.',
    '',
  ].join('\n');

const KIND = (name: string, prefix: string): string => `title: ${name}\nkind:\n  prefix: ${prefix}\n  name: ${name}\n  base: goal\nviews: []\n`;

export default {
  options: jobOptions,
  async seed(hub, ada) {
    const lead = await hub.as('lead', { admin: true });
    await jobRuntime(hub, { key: TEMPLATE, title: 'Goals', runs: 'personal', tools: 'journal: person; items: person' });
    await lead.call('vantage_workspaces', { action: 'create', name: 'Operations', slug: 'ops' });
    await lead.call('vantage_workspaces', { action: 'create', name: 'Operations teams', slug: 'teams' });
    const leads = [await hub.as('bob'), await hub.as('cy'), await hub.as('dee')];
    for (const slug of ['ops', 'teams']) await lead.call('vantage_workspaces', { action: 'members', slug, members: [ada, ...leads].map((who) => ({ who: who.email, role: 'author' })) });
    await lead.call('vantage_workspaces', { action: 'owner', slug: 'ops', owner: ada.email });
    // The teams' space keeps its owner and names ada a lead, who sets up its kind (VAN-3179).
    await lead.call('vantage_workspaces', { action: 'leads', slug: 'teams', leads: [ada.email] });
    await ada.call('vantage_write', { writes: [{ address: 'ops/department-goals', text: KIND('Department goals', 'DEPT') }], message: 'The department keeps its goals here' });
    await ada.call('vantage_write', { writes: [{ address: 'teams/team-goals', text: KIND('Team goals', 'TEAM') }], message: 'The teams keep their goals here' });

    const act = async (who: typeof ada, ...actions: readonly Record<string, unknown>[]): Promise<void> => {
      for (const action of actions) await who.call('vantage_item', { actions: [action] });
    };
    const goal = async (want: string, title: string, body: string, labels: Record<string, string>): Promise<string> => {
      const key = keyOf(await ada.call('vantage_write', { writes: [{ address: 'ops/work/department-goals', text: goalText(title, ada.email, body, labels) }] }));
      if (key !== want) throw new Error(`the goals case names ${want}, and the hub filed ${key}`);
      return key;
    };
    const manual = (year: number, unit: string, baseline: number, target: number): Record<string, string> => ({ year: String(year), unit: `"${unit}"`, baseline: String(baseline), target: String(target), measure: 'manual' });

    // The five goals of 2026 and the three drafts of 2027, in the order their keys name.
    const cluster = await goal('DEPT-1', 'Every service runs on the new cluster', 'Every service the department runs has moved to the new cluster by the end of the year.', { ...manual(2026, '%', 0, 100), own: '25' });
    const spend = await goal('DEPT-2', 'Cut cloud spend by $20,000 a year', 'The department spends $20,000 a year less on cloud than it did in January.', manual(2026, '$', 0, 20000));
    const uptime = await goal('DEPT-3', 'Uptime of 99.9% or better', 'The services stay up 99.9% of the year or better, as the status page counts it.', { year: '2026', unit: '"%"', baseline: '99', target: '99.9', measure: 'source', reads: 'catalog:status#uptime' });
    const hire = await goal('DEPT-4', 'Hire two engineers', 'Two engineers join the department this year.', manual(2026, 'people', 0, 2));
    await goal('DEPT-5', 'Four engineers hired in 2027', 'Four engineers join the department in 2027.', manual(2027, 'people', 0, 4));
    await goal('DEPT-6', 'A second region serves traffic', 'A second region takes live traffic by the end of 2027.', manual(2027, '%', 0, 100));
    const next = await goal('DEPT-7', 'Cloud spend in 2027 stays under $400,000', 'The department spends under $400,000 on cloud in 2027. Every saving that carries into 2027 serves it.', manual(2027, '$ a year', 420000, 400000));
    const runbooks = await goal('DEPT-8', 'Every service has a runbook', 'Each service has a runbook its on-call engineer can follow.', manual(2026, '%', 0, 100));
    await act(ada, ...[cluster, spend, uptime, hire, runbooks].map((key) => ({ item: key, move: 'active' })));

    // The team leads' goals under the cluster move, and where each stands.
    for (const [i, who] of leads.entries()) {
      const key = keyOf(await who.call('vantage_write', { writes: [{ address: 'teams/work/team-goals', text: goalText(`Team ${i + 1} runs on the new cluster`, who.email, `Team ${i + 1} has moved each of its services.`, manual(2026, '%', 0, 100)) }] }));
      await act(who, { item: key, link: { rel: 'part-of', target: cluster } }, { item: key, move: 'active' }, { item: key, measure: [60, 70, 50][i], note: 'Services moved so far.' });
    }

    // What was measured before the day, and what Ada vouched for by her own hand.
    await act(
      ada,
      { item: cluster, measure: 20, note: 'Approved the plan and the budget.' },
      { item: spend, measure: 8000, note: 'Rightsized the databases.' },
      { item: hire, measure: 1, note: 'The first engineer started in June.' },
      { item: next, measure: 420000, note: 'What 2026 is on course to cost.' },
      { item: runbooks, measure: 70, note: 'Fourteen of twenty services.' },
    );
    await attest(hub.ctx, ada.principal, spend, { points: 10, note: 'The reserved instances bought in March.' }, 'attest-reserved');

    // The day, saved to Ada's journal: the journal itself notes the goal the day names by key.
    const read = await ada.call('read_journal', { date: DAY });
    await ada.call('write_journal', { date: DAY, revision: /revision[:\s]+([\w-]+)/i.exec(read)?.[1] ?? 'new', page: dayText() });
    // An earlier pass from her laptop noted the spend goal from the same day, and measured nothing.
    const laptop = await createAgent(hub.ctx.db, { orgId: DEFAULT_ORG, userId: ada.userId, name: 'goal pass', client: 'claude-code', host: "ada's laptop" });
    await note(hub.ctx, { ...ada.principal, surface: 'mcp', agent: { id: laptop.id, label: "goal pass on ada's laptop" } }, spend, 'From the journal: turned off the old staging cluster.', 'laptop-pass', { from: `https://hub.example.com/w/ada?tab=journal&day=${DAY}` });

    // The goals job is installed for Ada and on, and the hub fires it for the day.
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'ops', template: TEMPLATE, people: [ada.email], trigger: { on: 'journal' } });
    const on = await switchInstall(hub.ctx, ada.principal, install.id, true);
    const fired = await fireInstall(hub.ctx, on, ada.userId, { journal: DAY }, `journal:${install.id}:${ada.userId}:${DAY}`);
    if (fired.skipped) throw new Error(`the goals job did not fire: ${fired.skipped}`);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead, person: ada });
  },
} satisfies Seed;
