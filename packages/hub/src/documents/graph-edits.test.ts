import { describe, expect, test } from 'bun:test';
import { loadStored } from './model.ts';
import { forgetBoxes, linksBehind } from './graph-edits.ts';
import { applySteer, type SteerAction } from './steer.ts';

const YAML = `title: Shop # the title
nodes:
  - { name: Shoppers, type: users }
  - id: apps
    name: Apps
    children:
      - name: Web App   # next.js
        type: web
      - { name: Orders API, type: api }
  - { id: db, name: Orders DB, type: database }
relations:
  - { from: Shoppers, to: web-app, label: buys, tags: [context] }
  - { id: writes, from: [web-app, Orders API], to: [db, shoppers], label: writes }
views:
  # the overview
  - id: context
    title: Context
    include: { tags: [context], relations: [writes], nodes: [Web App] }
    expand: [apps]
    reparent: { Web App: root }
    arrange:
      - { node: apps, order: [Orders API, Web App] }
    paths:
      - steps:
          - { from: Shoppers, to: Web App, text: A shopper buys }
          - { from: orders-api, to: Orders DB, text: It is kept }
    annotations:
      - { text: The front, at: Web App }
    highlights:
      - { nodes: [Web App, db], label: Hot }
    pins:
      nodes: { web-app: { x: 0, y: 0, w: 10, h: 10 } }
      edges: { shoppers>web-app: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }
  - id: calls
    title: Calls
    kind: sequence
    participants: [Shoppers, Web App, Orders API]
    steps:
      - { from: Shoppers, to: Web App, label: opens, steps: [{ from: Shoppers, to: Orders API, label: orders }] }
      - { note: Quiet, over: Web App }
  - id: walk
    title: Walk
    kind: walkthrough
    view: context
    steps:
      - { title: Start, focus: Web App, highlight: [web-app, writes] }
evidence:
  - { to: web-app, files: [src/web/], commit: abc1234 }
`;

const model = (yaml: string) => {
  const m = loadStored(yaml).model!;
  expect(m.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return m;
};
/** What a text resolves to: every relation, step, and hint by the ids it means. */
const meaning = (yaml: string): string => JSON.stringify(model(yaml).views).replaceAll('"Web App"', '"web-app"');
const drawn = (yaml: string, view: string): string[] => {
  const v = model(yaml).views.find((x) => x.id === view)!;
  return v.kind === 'relation' ? v.relations.map((r) => `${r.from}>${r.to}`).sort() : [];
};
const act = (yaml: string, action: SteerAction): string => applySteer(yaml, action).yaml;

describe('edits on the drawn graph', () => {
  test('a renamed box keeps its id, and every reference written by its old name still means it', () => {
    const r = applySteer(YAML, { kind: 'rename', node: 'web-app', name: 'Storefront' });
    expect(r.message).toBe('steer: rename web-app to Storefront');
    expect(model(r.yaml).nodes.get('web-app')?.name).toBe('Storefront');
    const views = model(r.yaml).views;
    expect(views[0]).toEqual(model(YAML).views[0]!);
    expect(meaning(r.yaml)).toBe(meaning(YAML));
    for (const kept of ['# the title', '# next.js', '# the overview', '{ name: Shoppers, type: users }']) expect(r.yaml).toContain(kept);
    // Named after another box: what meant that box still does.
    const taken = act(YAML, { kind: 'rename', node: 'db', name: 'Web App' });
    expect(model(taken).views[0]).toEqual(model(YAML).views[0]!);
  });

  test('a link is one line on the view it was drawn in, and drawn once', () => {
    const link = { kind: 'link', view: 'context', from: 'db', to: 'shoppers', label: 'mails: receipts' } as const;
    const next = act(YAML, link);
    expect(next).toContain('    relations:\n      - {from: db, to: shoppers, label: "mails: receipts"}');
    expect(drawn(next, 'context')).toContain('db>shoppers');
    expect(() => act(next, link)).toThrow('already links');
    expect(() => act(YAML, { ...link, from: 'apps', to: 'web-app' })).toThrow('one inside the other');
    expect(() => act(YAML, { ...link, view: 'calls' })).toThrow('sequence view');
  });

  test('a link taken out goes from every view that drew it, with its story step, and a relation of many ends keeps the rest', () => {
    const m = model(YAML);
    const [api] = linksBehind(m, 'context', ['orders-api>db'], new Set());
    const next = act(YAML, { kind: 'unlink', view: 'context', links: [{ from: api!.from, to: api!.to, label: api!.label }] });
    expect(drawn(next, 'context')).toEqual(drawn(YAML, 'context').filter((e) => e !== 'orders-api>db'));
    expect(next).not.toContain('It is kept');
    const all = linksBehind(m, 'context', ['web-app>db', 'web-app>shoppers', 'orders-api>db', 'orders-api>shoppers'], new Set());
    const none = act(YAML, { kind: 'unlink', view: 'context', links: all.map((l) => ({ from: l.from, to: l.to, label: l.label })) });
    expect(drawn(none, 'context')).toEqual(['shoppers>web-app']);
    expect(none).not.toContain('writes');
    // A folded box stands for the links of what is inside it.
    expect(linksBehind(m, 'context', ['shoppers>apps'], new Set(['apps'])).map((l) => l.to)).toEqual(['web-app']);
  });

  test('a box taken out leaves nothing that names it, and the messages under its own stay', () => {
    const r = applySteer(YAML, { kind: 'remove', node: 'web-app' });
    expect([...r.gone!]).toEqual([['web-app', 'Web App']]);
    expect(model(r.yaml).nodes.has('web-app')).toBe(false);
    expect(r.yaml).not.toMatch(/web-app|Web App/);
    expect(drawn(r.yaml, 'context')).toEqual(['orders-api>db', 'orders-api>shoppers']);
    expect(r.yaml).toContain('label: orders');
    // Both ends of a message under a message go; a sequence with nothing left is refused.
    expect(model(act(YAML.replace('over: Web App', 'over: Shoppers'), { kind: 'remove', node: 'apps' })).nodes.size).toBe(2);
    expect(() => act(YAML, { kind: 'remove', node: 'apps' })).toThrow('no messages left');
  });

  test('a page keeps its words when a box it names goes, and code is left alone', () => {
    const gone = new Map([['web-app', 'Web App']]);
    const page = 'The [[web-app]] and [[web-app|the front]] call [the API](node:orders-api).\n\n```yaml\nnode: [[web-app]]\n```\n\nSee `[[web-app]]`, [it](node:web-app), and [here](view:context/web-app).\n';
    expect(forgetBoxes(page, gone)).toBe('The Web App and the front call [the API](node:orders-api).\n\n```yaml\nnode: [[web-app]]\n```\n\nSee `[[web-app]]`, it, and [here](view:context).\n');
  });
});
