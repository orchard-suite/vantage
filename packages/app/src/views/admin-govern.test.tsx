import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { AdminGovernanceModel } from '../../../hub/src/web/admin-governance.ts';
import type { AdminAccessModel } from '../../../hub/src/web/admin-access.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AccessPart, ApprovalsPart } from './admin-govern.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');
const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

const governance = (o: Partial<AdminGovernanceModel> = {}): AdminGovernanceModel => ({
  sum: '1 space has decisions.',
  findings: [{ kind: 'no-rulers', severity: 'high', title: 'Nobody approves Harbor', detail: 'Name an approver.', href: '/settings/spaces/harbor#sp-authority' }],
  workspaces: [{ slug: 'harbor', name: 'Harbor', registries: 'decisions', rulers: [], needs: 1, separate: true, agents: false, lines: 'None' }],
  layers: [
    { id: 'l-estate', api: 'estate', name: 'The whole hub', kind: 'estate', depth: 0, lock: { text: 'Locked', tone: 'warn' }, sets: 'needs 1', policy: { needs: 1 } },
    { id: 'l-harbor', api: 'workspace:harbor', name: 'Harbor', kind: 'workspace', depth: 1, sets: 'Nothing of its own', held: 'Held by The whole hub.', policy: null },
  ],
  deputies: [{ ruler: 'user@example.com', deputy: 'Bo', until: '2026-12-31' }],
  waiting: [{ ref: 'HAR-0001', title: 'Use one gate', url: '/w/harbor/decisions/HAR-0001', days: 4, rulers: [], escalated: true, approvals: '0 of 1' }],
  changes: [{ at: '2026-12-04T15:00:00.000Z', who: 'user@example.com', what: 'needs 1', shift: 'Bo gained' }],
  standard: [['Escalate after', '7 days']],
  ...o,
});

describe('admin Governance', () => {
  test('draws findings, who approves each space, waiting proposals, and changes', () => {
    const c = drawIn(<ApprovalsPart g={governance()} />).container;
    expect(c.querySelector('.gov-find .gov-sev.bad')?.textContent).toBe('high');
    expect(c.querySelector('.gov-find a')?.getAttribute('href')).toBe('/settings/spaces/harbor#sp-authority');
    expect(c.querySelector('#s-ws')?.parentElement?.querySelector('.pill.bad')?.textContent).toBe('Nobody');
    expect(c.querySelector('#waiting')?.textContent).toContain('Proposals waiting');
    expect(texts(c, '.pill.warn')).toContain('escalated');
    expect(c.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-04T15:00:00.000Z');
    expect(texts(c, '.rules dt')).toEqual(['Escalate after']);
  });

  test('the tree draws each layer at its depth with its own policy form', () => {
    const c = drawIn(<ApprovalsPart g={governance()} />).container;
    const layers = [...c.querySelectorAll('.gov-tree > li')] as HTMLElement[];
    expect(layers.map((l) => l.id)).toEqual(['l-estate', 'l-harbor']);
    expect(layers[1]!.style.getPropertyValue('--d')).toBe('1');
    expect(layers.map((l) => l.querySelectorAll('.pol-form').length)).toEqual([1, 1]);
    expect(layers[0]!.querySelector('.pill.warn')?.textContent).toBe('Locked');
    expect(layers[1]!.querySelector('.sec-note')?.textContent).toBe('Held by The whole hub.');
  });

  test('a clean hub says all is good', () => {
    const c = drawIn(<ApprovalsPart g={governance({ findings: [], waiting: [] })} />).container;
    expect(c.querySelector('.none-line')?.textContent).toBe('All good. Every space with decisions has someone to approve them.');
  });
});

const access = (o: Partial<AdminAccessModel> = {}): AdminAccessModel => ({
  sum: '2 people.',
  lookup: { people: [{ id: 'u1', name: 'Ada' }, { id: 'u2', name: 'Bo' }], picked: 'u2' },
  people: [{ id: 'u2', name: 'Bo', label: 'user@example.com', pills: [{ text: 'Admin', tone: 'info' }], teams: 'Dock crew', viewAs: true }],
  teams: [{ name: 'Dock crew', slug: 'dock', from: 'Kept here', members: '2', workspaces: 1 }],
  grants: [{ slug: 'harbor', name: 'Harbor', role: 'author', who: 'Bo' }],
  tokens: [],
  delegations: [],
  deputies: [],
  ...o,
});

describe('admin Access', () => {
  test('draws people, teams, and grants, each with its link', () => {
    const c = drawIn(<AccessPart m={access()} />).container;
    expect(c.querySelector('#s-people')?.parentElement?.querySelector('a')?.getAttribute('href')).toBe('/admin/people/u2');
    expect(c.querySelector('#s-grants')?.parentElement?.querySelector('a')?.getAttribute('href')).toBe('/settings/spaces/harbor#sp-members');
    expect(c.querySelector('#s-grants')?.parentElement?.querySelector('.pill.info')?.textContent).toBe('Author');
    expect(c.querySelector('#s-tokens')?.parentElement?.textContent).toContain('No live token.');
  });

  test('one person: what they open, what they rule, and what they hold', () => {
    const reach = { id: 'u2', name: 'Bo', note: 'Bo opens 1 workspace.', viewAs: true, workspaces: [{ slug: 'harbor', name: 'Harbor', role: 'Author', via: 'a grant' }], rules: [], held: ['A token: deploys'] };
    const c = drawIn(<AccessPart m={access({ reach })} />).container;
    expect(c.querySelector('#s-reach')?.textContent).toBe('What Bo reaches');
    expect(c.querySelector('section[aria-labelledby=s-reach] a[href="/w/harbor"]')?.textContent).toBe('Harbor');
    expect(texts(c, '.pol-aud li')).toEqual(['A token: deploys']);
    expect(c.querySelector('section[aria-labelledby=s-reach]')?.textContent).toContain('They rule no workspace’s records.');
  });

  test('the lookup opens the picked person, and View as posts to the hub', async () => {
    wire();
    const c = drawIn(<AccessPart m={access()} />).container;
    expect((c.querySelector('#acc-person') as HTMLSelectElement).value).toBe('u2');
    expect(button(c, 'View as').getAttribute('formaction')).toBe('/view-as');
    fireEvent.change(c.querySelector('#acc-person')!, { target: { value: 'u1' } });
    fireEvent.submit(c.querySelector('.adm-find')!);
    await settle();
    expect(location.pathname + location.search).toBe('/admin/organization?tab=access&person=u1');
  });
});
