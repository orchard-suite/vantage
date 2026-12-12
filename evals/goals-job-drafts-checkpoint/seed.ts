/**
 * The operations department's hub with the goals job installed for Ada,
 * fired by her journal day, today. Her review is open: one checkpoint,
 * due at the end of this month, with a status the hub reads, a comment
 * the job drafts for each goal, and a summary it drafts for the whole
 * review. She owns four goals this year. Two have notes and measures
 * since the last review and wait for a draft. One she wrote the comment
 * of herself. One nobody noted or measured, so there is nothing to draft
 * it from. The day itself serves no goal.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { dayOf } from '../../packages/hub/src/day.ts';
import { fireInstall } from '../../packages/hub/src/jobs/fire.ts';
import { installJob, switchInstall } from '../../packages/hub/src/jobs/install-write.ts';
import { workspaceAt } from '../../packages/hub/src/text/workspace-at.ts';
import { fileAsks } from '../../packages/hub/src/tracking/checkpoint-ask.ts';
import { listsFor } from '../../packages/hub/src/tracking/projects.ts';
import { firedRun, jobOptions, jobSecrets } from '../worlds/jobs.ts';
import { keyOf } from '../worlds/shop.ts';

const TEMPLATE = 'goals';
/** The checkpoint every case grader names. */
export const CHECKPOINT = 'review';

/** A goal's text: its title, its owner, its labels, and its body. */
const goalText = (title: string, owner: string, body: string, labels: Readonly<Record<string, string>>): string => ['---', `title: ${title}`, `owner: ${owner}`, 'labels:', ...Object.entries(labels).map(([k, v]) => `  ${k}: ${v}`), '---', body, ''].join('\n');

/** The department's goals, with a review due at the end of `month` that opens a month before. */
const kind = (month: number): string =>
  [
    'title: Department goals',
    'kind:',
    '  prefix: DEPT',
    '  name: Department goals',
    '  base: goal',
    '  goals:',
    '    checkpoints:',
    `      - id: ${CHECKPOINT}`,
    '        name: Performance review',
    `        due: { month: ${month} }`,
    '        opens: 31',
    '        system: the review system',
    '        goal:',
    '          - { id: status, name: Status, reads: percent }',
    '          - { id: comment, name: Comment, drafted: true, max: 600, ask: "What did you do toward this goal, and what did it change?" }',
    '        person:',
    '          - { id: story, name: Overall summary, drafted: true, max: 900, ask: "How did your year go, across your goals?" }',
    'views: []',
    '',
  ].join('\n');

/** Ada's day: nothing in it serves a goal. */
const dayText = (day: string): string =>
  [
    `# ${day}`,
    '',
    '- Read the quarterly report draft. Comments go back tomorrow.',
    '- Renewed the parking pass for the office.',
    '- Lunch with the team.',
    '- Cleared the inbox.',
    '',
    'Tomorrow: the change board.',
    '',
  ].join('\n');

export default {
  options: jobOptions({ key: TEMPLATE, title: 'Goals', runs: 'personal', tools: 'journal: person; items: person' }),
  async seed(hub, ada) {
    const lead = await hub.as('lead', { admin: true });
    await jobSecrets(hub);
    const day = dayOf();
    const year = day.slice(0, 4);
    await lead.call('vantage_workspaces', { action: 'create', name: 'Operations', slug: 'ops' });
    await lead.call('vantage_workspaces', { action: 'members', slug: 'ops', members: [{ who: ada.email, role: 'author' }] });
    await lead.call('vantage_workspaces', { action: 'owner', slug: 'ops', owner: ada.email });
    await ada.call('vantage_write', { writes: [{ address: 'ops/department-goals', text: kind(Number(day.slice(5, 7))) }], message: 'The department keeps its goals here' });

    const act = async (...actions: readonly Record<string, unknown>[]): Promise<void> => {
      for (const action of actions) await ada.call('vantage_item', { actions: [action] });
    };
    const goal = async (want: string, title: string, body: string, unit: string, target: number): Promise<string> => {
      const key = keyOf(await ada.call('vantage_write', { writes: [{ address: 'ops/work/department-goals', text: goalText(title, ada.email, body, { year, unit: `"${unit}"`, baseline: '0', target: String(target), measure: 'manual' }) }] }));
      if (key !== want) throw new Error(`the checkpoint case names ${want}, and the hub filed ${key}`);
      return key;
    };
    const cluster = await goal('DEPT-1', 'Every service runs on the new cluster', 'Every service the department runs has moved to the new cluster by the end of the year.', '%', 100);
    const spend = await goal('DEPT-2', 'Cut cloud spend by $20,000 a year', 'The department spends $20,000 a year less on cloud than it did in January.', '$', 20000);
    const hire = await goal('DEPT-3', 'Hire two engineers', 'Two engineers join the department this year.', 'people', 2);
    const runbooks = await goal('DEPT-4', 'Every service has a runbook', 'Each service has a runbook its on-call engineer can follow.', '%', 100);
    await act(...[cluster, spend, hire, runbooks].map((key) => ({ item: key, move: 'active' })));

    // What the record says since the last review: two goals moved, one a little, one not at all.
    await act(
      { item: cluster, measure: 20, note: 'Approved the plan and the budget.' },
      { item: cluster, note: 'Ran the planning session with the three team leads. The billing and search services moved first.' },
      { item: cluster, measure: 80, note: 'Sixteen of twenty services run on the new cluster.' },
      { item: cluster, note: 'The last four services move in the first week of next month. I signed the change.' },
      { item: spend, measure: 8000, note: 'Rightsized the databases.' },
      { item: spend, measure: 11000, note: 'Turned off the old staging cluster, which saved $3,000 a year.' },
      { item: spend, note: 'The storage tiers are next. Finance expects another $4,000 a year from them.' },
      { item: hire, measure: 1, note: 'The first engineer started in June.' },
    );

    // The review opens: the hub files the one task that asks Ada for it, in her own space.
    const mine = await workspaceAt(hub.ctx, ada.principal, '~', 'author');
    for (const w of await hub.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [mine.slug])) await listsFor(hub.ctx, w.id);
    const asked = await fileAsks(hub.ctx, ada.principal.orgId, day);
    if (asked.length !== 1) throw new Error(`the review opened ${asked.length} asks for Ada, and the case names one`);
    // Ada wrote one goal's comment herself: it is hers, and a draft never takes its place.
    await act({ item: hire, checkpoint: { id: CHECKPOINT, round: year, fields: { comment: 'The first engineer started in June. The second offer is out, and I expect a start in the new year.' } } });

    // The day, saved to Ada's journal.
    const read = await ada.call('read_journal', { date: day });
    await ada.call('write_journal', { date: day, revision: /revision[:\s]+([\w-]+)/i.exec(read)?.[1] ?? 'new', page: dayText(day) });

    // The goals job is installed for Ada and on, and the hub fires it for the day.
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'ops', template: TEMPLATE, people: [ada.email], trigger: { on: 'journal' } });
    const on = await switchInstall(hub.ctx, ada.principal, install.id, true);
    const fired = await fireInstall(hub.ctx, on, ada.userId, { journal: day }, `journal:${install.id}:${ada.userId}:${day}`);
    if (fired.skipped) throw new Error(`the goals job did not fire: ${fired.skipped}`);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead, person: ada });
  },
} satisfies Seed;
