/** The operations space: the business side of the shop, with a task kind and nothing yet about refunds. Cy Example runs it, and the run's agent acts for Cy. */
import type { Seed } from '../../scripts/eval-hub.ts';

const TASKS = `title: Operations tasks
kind:
  name: Operations tasks
  base: task
  labels:
    - { name: team, type: choice, choices: [finance, support, buying] }
views: []
`;

const task = (title: string, team: string, body: string): string => `---\ntitle: ${title}\nlabels:\n  team: ${team}\n---\n${body}\n`;

export default {
  async seed(hub) {
    const lead = await hub.as('lead', { admin: true });
    const cy = await hub.as('cy');
    await lead.call('vantage_workspaces', { action: 'create', name: 'Operations', slug: 'ops' });
    await lead.call('vantage_workspaces', { action: 'members', slug: 'ops', members: [{ who: cy.email, role: 'author' }] });
    await lead.call('vantage_workspaces', { action: 'owner', slug: 'ops', owner: cy.email });
    await cy.call('vantage_write', { writes: [{ address: 'ops/ops-tasks', text: TASKS }], message: 'How operations tracks its tasks' });
    await cy.call('vantage_write', { writes: [{ address: 'ops/work/ops-tasks', text: task('Order new packing boxes', 'buying', 'The small boxes run out in two weeks.') }] });
    const report = /\b([A-Z]+-\d+)\b/.exec(await cy.call('vantage_write', { writes: [{ address: 'ops/work/ops-tasks', text: task('Sales report shows returns', 'finance', 'The monthly sales report lists each return on its own line.') }] }))?.[1];
    await cy.call('vantage_item', { actions: [{ item: report, move: 'done' }] });
    return { who: cy };
  },
} satisfies Seed;
