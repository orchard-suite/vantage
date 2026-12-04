/** The Spaces panel's groups (VAN-5017): flat headings, the heading is the team space, programs under the scope they work in, and hiding. */
import { describe, expect, test } from 'bun:test';
import { isHidden, panelGroups } from './shell-groups.ts';
import { shortKind } from './shell-panel.ts';
import type { FrameWorkspace } from './frame.ts';
import type { ShellScope, ShellSpace } from './shell-data.ts';

const scopes: ShellScope[] = [
  { id: 'acme', name: 'Acme', kind: 'organization' },
  { id: 'ops', name: 'Operations', kind: 'department', parent: 'acme' },
  { id: 'platform', name: 'Platform', kind: 'department', parent: 'ops' },
  { id: 'web', name: 'Web', kind: 'team', parent: 'platform' },
  { id: 'beacon', name: 'Beacon', kind: 'program', parent: 'web' },
];

function space(slug: string, o: Partial<ShellSpace> = {}): ShellSpace {
  return { slug, kinds: [], registries: [], author: true, journal: false, own: false, personal: false, area: false, mirror: false, held: false, ...o };
}

const ws = (slug: string, name: string, more: Partial<FrameWorkspace> = {}): FrameWorkspace => ({ slug, name, count: 0, ...more });

const workspaces = [
  ws('mine', 'Your space'),
  ws('acme', 'Acme'),
  ws('acme-jira', 'Acme (Jira)', { mirror: true, sister: 'acme' }),
  ws('loose', 'Loose ends'),
  ws('stray-jira', 'Stray (Jira)', { mirror: true }),
  ws('held-jira', 'Held (Jira)', { mirror: true }),
  ws('platform', 'Platform'),
  ws('beacon', 'Beacon'),
  ws('comet', 'Comet'),
  ws('web', 'Web'),
  ws('zeta', 'Zeta'),
];
const spaces: Record<string, ShellSpace> = {
  mine: space('mine', { personal: true, own: true }),
  acme: space('acme', { scope: 'acme' }),
  'acme-jira': space('acme-jira', { mirror: true }),
  loose: space('loose'),
  'stray-jira': space('stray-jira', { mirror: true }),
  'held-jira': space('held-jira', { mirror: true, held: true }),
  platform: space('platform', { scope: 'platform' }),
  beacon: space('beacon', { scope: 'platform', program: 'beacon' }),
  comet: space('comet', { scope: 'beacon' }),
  web: space('web', { scope: 'web' }),
  zeta: space('zeta', { scope: 'platform' }),
};
const none = { hide: [], show: [] };
const names = (g: { rows: readonly FrameWorkspace[] }): string[] => g.rows.map((w) => w.slug);

describe('the Spaces panel groups', () => {
  test('your space first, the organization next, then each scope A to Z, never nested', () => {
    const p = panelGroups(workspaces, spaces, scopes, none, undefined);
    expect(p.yours?.slug).toBe('mine');
    expect(p.groups.map((g) => g.scope?.id)).toEqual(['acme', 'platform', 'web']);
    // Operations owns no space the reader sees: no heading.
    expect(p.groups.some((g) => g.scope?.id === 'ops')).toBe(false);
  });

  test('a heading is the namesake team space; programs sit under the scope they work in', () => {
    const p = panelGroups(workspaces, spaces, scopes, none, undefined);
    const platform = p.groups.find((g) => g.scope?.id === 'platform')!;
    expect(platform.head?.slug).toBe('platform');
    // Beacon serves a program and sits with the scope that owns it; Comet is owned by the program, so it climbs to Web.
    expect(names(platform)).toEqual(['beacon', 'zeta']);
    const web = p.groups.find((g) => g.scope?.id === 'web')!;
    expect([web.head?.slug, ...names(web)]).toEqual(['web', 'comet']);
  });

  test('the organization holds what no scope places, its mirror first; a mirror the reader holds nothing in starts hidden', () => {
    const p = panelGroups(workspaces, spaces, scopes, none, undefined);
    const org = p.groups[0]!;
    expect(org.head?.slug).toBe('acme');
    expect(names(org)).toEqual(['held-jira', 'loose']);
    expect(p.hidden.map((w) => w.slug)).toEqual(['acme-jira', 'stray-jira']);
  });

  test('the reader hides by hand, shows a mirror by hand, and the open space never hides', () => {
    const hand = { hide: ['platform', 'zeta'], show: ['stray-jira'] };
    const p = panelGroups(workspaces, spaces, scopes, hand, 'zeta');
    const platform = p.groups.find((g) => g.scope?.id === 'platform')!;
    // Its team space hidden, the heading is plain; Zeta is open, so it stays.
    expect(platform.head).toBeUndefined();
    expect(names(platform)).toEqual(['beacon', 'zeta']);
    expect(p.hidden.map((w) => w.slug)).toEqual(['acme-jira', 'platform']);
    expect(p.groups[0]!.rows.map((w) => w.slug)).toContain('stray-jira');
  });

  test('with no organization in the tree, unplaced spaces gather under a plain heading last', () => {
    const p = panelGroups([ws('loose', 'Loose ends'), ws('web', 'Web')], { loose: space('loose'), web: space('web', { scope: 'web' }) }, scopes.filter((s) => s.id !== 'acme'), none, undefined);
    expect(p.groups.map((g) => g.scope?.id)).toEqual(['web', undefined]);
  });

  test('hidden is a hand choice, or a mirror held by no one the reader is', () => {
    expect(isHidden('a', space('a'), { hide: ['a'], show: [] })).toBe(true);
    expect(isHidden('a', space('a', { mirror: true }), none)).toBe(true);
    expect(isHidden('a', space('a', { mirror: true, held: true }), none)).toBe(false);
    expect(isHidden('a', space('a', { mirror: true }), { hide: [], show: ['a'] })).toBe(false);
  });

  test('the restricted area rides under your space, never under the organization, even hidden by hand', () => {
    const area = ws('mine-restricted', 'Restricted');
    const all = [...workspaces, area];
    const withArea = { ...spaces, 'mine-restricted': space('mine-restricted', { area: true, own: true }) };
    const p = panelGroups(all, withArea, scopes, { hide: ['mine-restricted'], show: [] }, undefined);
    expect(p.area?.slug).toBe('mine-restricted');
    expect(p.groups.flatMap((g) => names(g))).not.toContain('mine-restricted');
    expect(p.hidden.map((w) => w.slug)).not.toContain('mine-restricted');
  });

  test('a kind inside its own space drops the space name', () => {
    expect(shortKind('Platform Engineering goals', 'Platform Engineering')).toBe('Goals');
    expect(shortKind('Roadmap', 'Platform Engineering')).toBe('Roadmap');
    expect(shortKind('Platform Engineering', 'Platform Engineering')).toBe('Platform Engineering');
  });
});
