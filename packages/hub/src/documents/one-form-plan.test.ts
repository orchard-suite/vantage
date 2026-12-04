import { describe, expect, test } from 'bun:test';
import { parse } from 'yaml';
import { planOneForm, rewritten } from './one-form-plan.ts';

const SHOP = `title: Shop
nodes:
  - { id: web, name: Web }
  - { id: api, name: API }
relations:
  - { from: web, to: api, label: calls }
views:
  - id: requests
    title: Requests
  - id: how
    kind: doc
    title: How an Order Works
    group: Guides
    beside: requests
    file: pages/how.md
  - id: rules
    kind: doc
    title: Rules
    text: "The [[api]] obeys. See [how](view:how#arrive)."
  - id: talk
    kind: deck
    title: Requests
    file: pages/talk.md
docs:
  kind: system
  pages: [how]
evidence:
  - { to: api, files: [src/api/], commit: abc1234 }
  - { to: how#arrive, files: [src/web.ts], commit: abc1234 }
`;
const HOW = '# How\n\n## Arrive {#arrive}\n\nThe [[web]] calls [[api|the API]], see [it](node:api) on [the path](view:requests/api) and [the rules](view:rules#one). [Above](#arrive) and [here](view:how#arrive).\n\n`[[web]]` stays code.\n\n```\n[[api]]\n```\n\n[[decision:SHOP-2001]] and [[atlas>edge]].\n';

describe('one form per document (VAN-3110)', () => {
  test('a reference gains the document that holds what it names', () => {
    const out = rewritten(HOW, 'how', 'shop', new Map([['how', 'how-an-order-works'], ['rules', 'rules']]));
    expect(out).toContain('The [[shop>web]] calls [[shop>api|the API]], see [it](node:shop>api) on [the path](view:shop>requests/api) and [the rules](view:rules>rules#one). [Above](#arrive) and [here](view:how#arrive).');
    expect(out).toContain('`[[web]]` stays code.');
    expect(out).toContain('```\n[[api]]\n```');
    expect(out).toContain('[[decision:SHOP-2001]] and [[atlas>edge]].');
    // A box's link whose words are code is still a link.
    expect(rewritten('The [[api|`api`]] answers; `[[web]]` is code.', 'how', 'shop', new Map())).toBe('The [[shop>api|`api`]] answers; `[[web]]` is code.');
  });

  test('every page and deck of a diagram becomes a document of its own', () => {
    const plan = planOneForm({ slug: 'shop', taken: new Set(['shop', 'requests']), yaml: SHOP, pages: { 'pages/how.md': HOW, 'pages/talk.md': '## Cover\n\nThe [[api]].\n\n## Path\n\n![](view:requests)\n' } })!;
    expect(plan.pieces.map((p) => [p.slug, p.form, p.view])).toEqual([['how-an-order-works', 'pages', 'how'], ['rules', 'pages', 'rules'], ['shop-requests', 'deck', 'talk']]);
    const how = parse(plan.pieces[0]!.yaml) as { views: Record<string, unknown>[]; evidence: unknown[] };
    expect(how.views[0]).toEqual({ id: 'how', kind: 'doc', title: 'How an Order Works', beside: 'shop>requests', file: 'pages/how.md' });
    expect(how.evidence).toEqual([{ to: 'how#arrive', files: ['src/web.ts'], commit: 'abc1234' }]);
    expect((parse(plan.pieces[1]!.yaml) as { views: { text: string }[] }).views[0]!.text).toBe('The [[shop>api]] obeys. See [how](view:how-an-order-works>how#arrive).');
    expect(plan.pieces[2]!.pages['pages/talk.md']).toBe('## Cover\n\nThe [[shop>api]].\n\n## Path\n\n![](view:shop>requests)\n');
    expect(plan.contract).toEqual(['how-an-order-works>how']);
    expect(plan.evidence).toEqual([{ to: 'api', files: ['src/api/'], commit: 'abc1234' }]);
  });

  test('a document of one form has no plan', () => {
    expect(planOneForm({ slug: 'guide', taken: new Set(), yaml: 'title: Guide\nviews:\n  - { id: guide, kind: doc, title: Guide, text: hi }\n', pages: {} })).toBeUndefined();
    expect(planOneForm({ slug: 'map', taken: new Set(), yaml: 'title: Map\nnodes:\n  - { id: a, name: A }\nviews:\n  - { id: whole, title: Whole }\n', pages: {} })).toBeUndefined();
  });
  test('a document of many pages keeps nothing: every page moves, with its group and its links to the others', () => {
    const yaml = 'title: Guide\ndescription: The set.\ndocs:\n  kind: runbook\n  pages: [start, deep]\nviews:\n  - { id: start, kind: doc, title: Start Here, group: Basics, file: pages/start.md }\n  - { id: deep, kind: doc, title: Deep, file: pages/deep.md }\nevidence:\n  - { to: deep#why, files: [src/a.ts], commit: abc1234 }\n';
    const plan = planOneForm({ slug: 'guide', taken: new Set(['guide', 'deep']), yaml, pages: { 'pages/start.md': 'Read [deep](view:deep#why) and `(view:deep)`.\n', 'pages/deep.md': '## Why {#why}\n' } })!;
    expect(plan.whole).toBe(true);
    expect(plan.pieces.map((p) => [p.view, p.slug, p.group])).toEqual([['start', 'start-here', 'Basics'], ['deep', 'guide-deep', undefined]]);
    expect(plan.pieces[0]!.pages['pages/start.md']).toBe('Read [deep](view:guide-deep>deep#why) and `(view:deep)`.\n');
    expect(plan.pieces[0]!.yaml).not.toContain('group');
    expect(plan.pieces[0]!.yaml).toContain('kind: runbook');
    expect(plan.pieces[0]!.yaml).not.toContain('pages: [');
    expect(plan.pieces[1]!.yaml).toContain('deep#why');
    // One page alone is already a document of its own, and a document with a box is a diagram's.
    expect(planOneForm({ slug: 'one', taken: new Set(), yaml: 'title: One\nviews:\n  - { id: a, kind: doc, title: A, text: x }\n', pages: {} })).toBeUndefined();
  });
});
