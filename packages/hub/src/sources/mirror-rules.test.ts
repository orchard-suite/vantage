/** A mirror's tracker rules (VAN-3176): written whole as its kind's own, kept over a person's, run by the hub from the day it cuts over, and named where one has no form here. */
import { describe, expect, test } from 'bun:test';
import type { SetupAutomation, TrackerSetup } from '@vantage/connectors';
import { kindNamed } from '../tracking/kinds.ts';
import { rulePass } from '../tracking/rule-pass.ts';
import { move, put } from '../tracking/write.ts';
import { cutMirror } from '../workspace-mirror.ts';
import { applyTrackerSetup } from './mirror-setup.ts';
import { seeded, ticket } from './mirror-kit.ts';
import { sourceById } from './repo.ts';

const status = (id: string, name: string, cls: 'not-started' | 'in-progress' | 'done') => ({ id, name, class: cls, types: ['Task'] });
const STATUSES = [status('11', 'To Do', 'not-started'), status('3', 'In Progress', 'in-progress'), status('12', 'QA', 'in-progress'), status('14', 'Done', 'done')];
const rule = (name: string, when: SetupAutomation['when'], steps: SetupAutomation['steps'], more: Partial<SetupAutomation> = {}): SetupAutomation => ({ id: name.toLowerCase().replace(/ /g, '-'), name, when, steps, ...more });
const setup = (list: SetupAutomation[], over: Partial<TrackerSetup> = {}): TrackerSetup => ({ statuses: STATUSES, boards: [], automations: { list }, ...over });

const RULES = [
  rule('Close the parent', { on: 'moved', to: ['Done'] }, [{ each: 'parent', then: [{ ask: { parts: 'statusCategory = Done' }, then: [{ move: 'Done' }] }] }]),
  rule('Start testing', { on: 'moved', to: ['QA'] }, [{ ask: { jql: 'project = SHOP AND issuetype = Task' }, then: [{ ask: { jql: 'priority = High' }, then: [{ give: { id: 'acct-bob' } }, { tell: { who: [{ id: 'acct-bob' }], say: '{{issue.key}} is ready' } }], else: [{ note: 'Not yet, {{issue.summary}} {color:red}waits{color}.' }] }] }, { outside: 'posts to Slack' }], { alone: true }),
  rule('Chase quiet work', { at: '0 9 * * 1', find: 'status = "In Progress" AND updated <= -14d' }, [{ note: 'Quiet since {{now.minusDays(14)}}' }]),
  rule('Copy it', { on: 'created' }, [{ none: 'copies an issue' }]),
  rule('Mail the client', { on: 'created' }, [{ tell: { who: [{ id: 'client@example.org' }], say: 'Hello' } }]),
  rule('Read a sprint', { on: 'created' }, [{ note: 'In {{issue.sprint.name}}' }]),
];

async function mirrored(list: SetupAutomation[]) {
  const m = await seeded();
  await m.push([ticket('SHOP-1'), ticket('SHOP-2', { links: [{ type: 'subtask-of', key: 'SHOP-1' }] })]);
  const source = (await sourceById(m.t.ctx.db, 'jm1'))!;
  const read = (s: TrackerSetup) => applyTrackerSetup(m.t.ctx, source, s);
  const kind = async () => (await kindNamed(m.t.ctx.db, source.org_id, 'shop-jira/shop'))!;
  const first = (await read(setup(list)))!;
  return { ...m, source, read, kind, first };
}

describe("a mirror's tracker rules", () => {
  test('each rule with a form is the kind\'s own in its states, people, and words, and each other is named with the step that stopped it', async () => {
    const { kind, first } = await mirrored(RULES);
    expect((await kind()).definition.rules).toEqual([
      { id: 'close-the-parent', name: 'Close the parent', when: { on: 'moved', to: ['done'] }, do: [{ on: 'parent', parts: 'state: done', do: [{ move: 'done' }] }], from: 'jira:close-the-parent' },
      { id: 'start-testing', name: 'Start testing', alone: true, when: { on: 'moved', to: ['qa'] }, do: [{ if: 'label: priority=high', do: [{ owner: 'bob@example.com' }, { tell: { who: ['bob@example.com'], say: '{key} is ready' } }], else: [{ note: 'Not yet, {title} waits.' }] }], from: 'jira:start-testing' },
      { id: 'chase-quiet-work', name: 'Chase quiet work', when: { at: '0 9 * * 1', find: 'state: in-progress -updated: -14d' }, do: [{ note: 'Quiet since {today-14}' }], from: 'jira:chase-quiet-work' },
    ]);
    expect(first.lines.filter((l) => l.startsWith('rule '))).toEqual([
      'rule "Start testing": it posts to Slack, which no rule here does; the estate builds that part as its own listener (guide#events-on-the-broker), and the rest of the rule is written',
      'rule "Copy it": not written, as one of its steps has no form here: it copies an issue',
      'rule "Mail the client": it sends an email to someone who is not in this hub, which no rule here does; the estate builds that part as its own listener (guide#events-on-the-broker)',
      'rule "Read a sprint": not written, as one of its steps has no form here: it reads {{issue.sprint.name}} in its text',
    ]);
  });

  test('a read that changed nothing writes nothing, a status renamed in Jira takes its rules along, and rules nobody may read leave what was written', async () => {
    const { read, kind } = await mirrored(RULES);
    const before = (await kind()).version_id;
    await read(setup(RULES));
    expect((await kind()).version_id).toBe(before);
    const renamed = STATUSES.map((s) => (s.id === '12' ? { ...s, name: 'Testing' } : s));
    const next = RULES.map((r) => (r.name === 'Start testing' ? { ...r, when: { on: 'moved' as const, to: ['Testing'] } } : r));
    const r = await read(setup(next, { statuses: renamed }));
    expect(r?.lines.filter((l) => l.includes('not drawn'))).toEqual([]);
    const moved = async () => (await kind()).definition.rules!.find((x) => x.id === 'start-testing')?.when;
    expect(await moved()).toEqual({ on: 'moved', to: ['testing'] });
    const unread = await read({ ...setup([], { statuses: renamed }), automations: { list: [], unread: 'Jira answered 403' } });
    expect(unread?.lines).toContain('automation rules: Jira answered 403');
    expect(await moved()).toEqual({ on: 'moved', to: ['testing'] });
  });

  test('the tracker runs its rules while it is live, and the hub runs them after the cut', async () => {
    const { t, ada, mirror, push, source } = await mirrored(RULES);
    const state = async (key: string) => (await t.ctx.db.query<{ state: string }>('select state from items where key = $1', [key]))[0]!.state;
    const done = ticket('SHOP-2', { updated: '2026-01-05T00:00:00.000Z', links: [{ type: 'subtask-of', key: 'SHOP-1' }] });
    await push([{ ...done, fields: { ...done.fields, Status: { type: 'choice', values: ['Done'] } } }]);
    await rulePass(t.ctx, source.org_id);
    expect([await state('SHOP-2'), await state('SHOP-1')]).toEqual(['done', 'todo']);
    await cutMirror(t.ctx, ada.principal, mirror);
    const parent = (await put(t.ctx, ada.principal, { kind: 'shop-jira/shop', title: 'New shelves' }, undefined)).key;
    const part = (await put(t.ctx, ada.principal, { kind: 'shop-jira/shop', title: 'Cut the wood', parent }, undefined)).key;
    await move(t.ctx, ada.principal, part, { to: 'done' }, undefined);
    await rulePass(t.ctx, source.org_id);
    expect([await state(parent), await state('SHOP-1')]).toEqual(['done', 'todo']);
  });
});
