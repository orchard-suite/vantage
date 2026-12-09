import { describe, expect, test } from 'bun:test';
import type { Ticket } from '@vantage/connectors';
import { starterMapping } from '@vantage/mcp';
import { keepLabels, mappedPerson, minutesOf, parseMapping, placeTicket, type Unmapped } from './import-map.ts';
import { bodyOf } from './import-tickets.ts';
import { CUT_MARK } from './labels.ts';
import type { KindDef } from './kinds.ts';
import { LABEL_TEXT_MAX } from './state.ts';

const MAPPING = `
connector: youtrack
type: Type
kinds: { Epic: PLAN, Initiative: PLAN, Program: PLAN, Task: SW, Bug: SW, Feature: SW }
state: State
states:
  SW: { New: open, In Progress: doing, Testing: review, Done: done }
  PLAN: { New: planned, In Progress: planned, Done: reported }
owner: Assignee
people: { ada: ada@example.com, bob: bob@example.com, eve: ~ }
labels:
  Priority: { label: priority, values: { Critical: high, Major: high, Normal: medium, Minor: low } }
  Estimation: { label: size, sizes: { small: 4h, medium: 2d, large: 2w } }
  Spent time: { label: spent, unit: hours }
  Due Date: { label: due }
  Domain: { scope: { Payments: payments } }
  Story points: ~
dates: { created: opened, closed: closed }
`;

const ticket = (fields: Ticket['fields'], extra: Partial<Ticket> = {}): Ticket => ({ key: 'BCN-2', url: 'https://tracker.example.com/issue/BCN-2', title: 'Card form', body: '', created: '2026-01-02T00:00:00.000Z', fields, links: [], comments: [], attachments: [], ...extra });

describe('an import mapping', () => {
  test('picks the kind by type, the state per kind, the owner, labels, sizes, a scope, and the dates', () => {
    const u: Unmapped = {};
    const placed = placeTicket(parseMapping(MAPPING), ticket({
      Type: { type: 'choice', values: ['Task'] },
      State: { type: 'choice', values: ['Done'] },
      Assignee: { type: 'people', people: [{ login: 'bob' }] },
      Priority: { type: 'choice', values: ['Normal'] },
      Estimation: { type: 'period', minutes: 960 },
      'Spent time': { type: 'period', minutes: 1440 },
      'Due Date': { type: 'date', date: '2026-02-01' },
      Domain: { type: 'choice', values: ['Payments'] },
      'Story points': { type: 'number', value: 3 },
    }, { resolved: '2026-02-01T00:00:00.000Z' }), 'SW', u);
    expect(placed).toEqual({ kind: 'SW', from: 'Done', state: 'done', owner: { login: 'bob' }, holders: [], labels: { priority: 'medium', size: 'medium', spent: 24, due: '2026-02-01', opened: '2026-01-02', closed: '2026-02-01' }, scope: { id: 'payments', from: 'Domain Payments' }, sections: [] });
    expect(u).toEqual({});
  });

  test('sends an epic to the roadmap kind and counts every value it cannot place', () => {
    const u: Unmapped = {};
    const m = parseMapping(MAPPING);
    expect(placeTicket(m, ticket({ Type: { type: 'choice', values: ['Epic'] }, State: { type: 'choice', values: ['Rollout'] } }), 'SW', u).kind).toBe('PLAN');
    placeTicket(m, ticket({ Type: { type: 'choice', values: ['Spike'] }, State: { type: 'choice', values: ['New'] }, Priority: { type: 'choice', values: ['Blocker'] }, Component: { type: 'choice', values: ['Web'] }, Estimation: { type: 'period', minutes: 99_999 } }), 'SW', u);
    expect(u).toEqual({ 'state PLAN': { Rollout: 1 }, 'Type (went to SW)': { Spike: 1 }, Priority: { Blocker: 1 }, 'fields with no mapping': { Component: 1 } });
  });

  test('reads a number field as its decimal text for a scope map and a values map, and counts an unmatched number by its value', () => {
    const m = parseMapping(`
connector: youtrack
state: State
states: { SW: { New: open } }
labels:
  Program: { scope: { 727: program-727, "411": program-411 } }
  Tier: { label: tier, values: { 1: gold, "2": silver } }
  Points: { label: points }
`);
    const u: Unmapped = {};
    const at = (program: number, tier: number) => placeTicket(m, ticket({ State: { type: 'choice', values: ['New'] }, Program: { type: 'number', value: program }, Tier: { type: 'number', value: tier }, Points: { type: 'number', value: 5 } }), 'SW', u);
    expect(at(727, 1)).toMatchObject({ scope: { id: 'program-727', from: 'Program 727' }, labels: { tier: 'gold', points: 5 } });
    expect(at(411, 2)).toMatchObject({ scope: { id: 'program-411', from: 'Program 411' }, labels: { tier: 'silver', points: 5 } });
    expect(u).toEqual({});
    expect(at(10, 3)).toMatchObject({ scope: undefined, labels: { points: 5 } });
    expect(u).toEqual({ 'Program (scope)': { '10': 1 }, Tier: { '3': 1 } });
  });

  test('maps people by login, then email, leaves out the system and anyone mapped to ~, and reads periods as trackers count them', () => {
    const m = parseMapping(MAPPING);
    expect(mappedPerson(m, { login: 'ada' })).toBe('ada@example.com');
    expect(mappedPerson(m, { login: 'cy', email: 'cy@example.com' })).toBe('cy@example.com');
    expect(mappedPerson(m, { login: 'eve' })).toBeNull();
    expect(mappedPerson(m, { login: 'custom_fields_user_1', system: true })).toBeNull();
    expect([minutesOf('30m'), minutesOf('4h'), minutesOf('1d'), minutesOf('2w')]).toEqual([30, 240, 480, 4800]);
  });

  test('refuses a mapping that does not read, naming the place', () => {
    expect(() => parseMapping('state: State\nstates: { SW: [open] }')).toThrow(/states.SW/);
    expect(() => parseMapping(': :')).toThrow(/not YAML|does not read/);
  });

  test('leaves out a ticket whose state maps to ~, placing nothing else on it, and counts the states closed tickets hold', () => {
    const m = parseMapping(MAPPING.replace('Done: done }', 'Done: ~, Rejected: "" }'));
    const u: Unmapped = {};
    const resolved: Unmapped = {};
    const placed = placeTicket(m, ticket({ Type: { type: 'choice', values: ['Task'] }, State: { type: 'choice', values: ['Done'] }, Component: { type: 'choice', values: ['Web'] } }), 'SW', u, resolved);
    expect([placed.kind, placed.from, placed.state]).toEqual(['SW', 'Done', null]);
    expect(u).toEqual({});
    placeTicket(m, ticket({ Type: { type: 'choice', values: ['Task'] }, State: { type: 'choice', values: ['Rejected'] } }, { resolved: '2026-02-01T00:00:00.000Z' }), 'SW', u, resolved);
    placeTicket(m, ticket({ Type: { type: 'choice', values: ['Task'] }, State: { type: 'choice', values: ['Paused'] } }), 'SW', u, resolved);
    expect(u).toEqual({ 'state SW': { Rejected: 1, Paused: 1 } });
    expect(resolved).toEqual({ SW: { Rejected: 1 } });
    expect(parseMapping(`${MAPPING}defaults: { owner: team:payments, scope: payments }`).defaults).toEqual({ owner: 'team:payments', scope: 'payments' });
    expect(() => parseMapping(`${MAPPING}defaults: { steward: ada }`)).toThrow(/defaults/);
  });

  test('writes a starter from what a dry run could not place, with each kind\'s states beside it and ~ for a state the tracker marks resolved', () => {
    const text = starterMapping({ state: 'State', type: 'Type', owner: 'Assignee' }, 'SW', { 'Type (went to SW)': { Epic: 2 }, 'state SW': { New: 3, Fixed: 5, Reopened: 2 }, people: { ada: 1 }, 'fields with no mapping': { Priority: 4 } }, { SW: ['open', 'doing', 'done'] }, undefined, { SW: { Fixed: 5, Reopened: 1 } });
    expect(text).toContain('kinds:  # each value to a kind, by its address');
    expect(text).toContain('  "Epic": SW');
    expect(text).toContain('  SW:  # open, doing, done; ~ leaves a state\'s tickets out\n    "New": ""\n    "Fixed": ~  # resolved');
    expect(text).toContain('    "Reopened": ""');
    expect(text).toContain('  "ada": ~');
    expect(text).toContain('  "Priority": ~');
    expect(text).toContain('defaults: {}');
    expect(() => parseMapping(text.replaceAll(': ""', ': open').replace(/connector: .*\n/, ''))).not.toThrow();
  });

  test('fills a body section per prose field, in the mapping\'s order, after the description; an empty field adds none', () => {
    const m = parseMapping(`
state: State
states: { SW: { New: open } }
labels:
  customfield_10200: { section: Scope of Work }
  Acceptance Criteria: { section: Acceptance Criteria }
  Root Cause: { section: Root Cause }
`);
    const u: Unmapped = {};
    const t = ticket({ State: { type: 'choice', values: ['New'] }, 'Acceptance Criteria': { type: 'text', value: '- [ ] it saves\n- [ ] it says so' }, customfield_10200: { type: 'text', value: 'The **card** form.' }, 'Root Cause': { type: 'text', value: '  ' } }, { body: 'What to do.' });
    const placed = placeTicket(m, t, 'SW', u);
    expect(placed.sections).toEqual([{ heading: 'Scope of Work', text: 'The **card** form.' }, { heading: 'Acceptance Criteria', text: '- [ ] it saves\n- [ ] it says so' }]);
    expect(placed.labels).toEqual({});
    expect(u).toEqual({});
    expect(bodyOf(t, 'Jira', placed.sections)).toBe('What to do.\n\n## Scope of Work\n\nThe **card** form.\n\n## Acceptance Criteria\n\n- [ ] it saves\n- [ ] it says so\n\n---\nCame from [BCN-2](https://tracker.example.com/issue/BCN-2) in Jira, opened 2026-01-02.\n');
    expect(() => parseMapping('state: State\nstates: {}\nlabels:\n  Root Cause: { section: "" }\n')).toThrow(/section/);
  });

  test('keeps every label that fits, cuts a long text with a mark, and leaves out a refused value, never the ticket', () => {
    const def = { name: 'SW', labels: [{ name: 'notes', type: 'text' }, { name: 'tier', type: 'choice', choices: ['gold'] }, { name: 'points', type: 'number' }] } as unknown as KindDef;
    const u: Unmapped = {};
    const kept = keepLabels(def, { notes: 'x'.repeat(LABEL_TEXT_MAX + 500), tier: 'platinum', points: 3, gone: 'a' }, 'BCN-2', u);
    expect(kept['points']).toBe(3);
    expect(String(kept['notes']).length).toBeLessThanOrEqual(LABEL_TEXT_MAX);
    expect(String(kept['notes']).endsWith(CUT_MARK)).toBe(true);
    expect(kept).not.toHaveProperty('tier');
    expect(u).toEqual({ [`SW label notes (cut to ${LABEL_TEXT_MAX} characters; map the field as a section to keep it whole)`]: { 'BCN-2': 1 }, 'SW label tier': { platinum: 1 }, 'SW label gone': { a: 1 } });
  });
});
