import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { defaultPrefs, PREF_NAMES, type PrefName } from '../../../hub/src/prefs/model.ts';
import type { PrefSource } from '../../../hub/src/prefs/repo.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AgentsView } from './agents.tsx';
import { TokensView } from './tokens.tsx';
import { PrefsView } from './prefs.tsx';

withDom();
withWire();

describe('Tokens and connections', () => {
  const view = (o: Partial<ViewOf<'tokens'>> = {}): ViewOf<'tokens'> => ({
    kind: 'tokens',
    subject: 'subject-0123',
    agents: [{ id: 'a-1', label: 'harbor on laptop', line: 'Through claude-code, connected 2026-12-01', last: 'Not used yet' }],
    delegations: [{ number: 3, agentId: 'a-1', agent: 'harbor on laptop', live: true, state: 'Ended', line: 'Harbor work · Without asking: file an item. Everything else it asks first · Ends 2026-12-31', from: '2026-12-01', forPerson: 'user@example.com' }],
    tokens: [{ id: 't-1', name: 'release pipeline', made: 'Made 2026-11-01, not used yet', reach: 'Everything you can', ends: { ended: false } }],
    apps: [],
    grants: { acts: [{ act: 'fold', words: 'apply a fold of a restricted space into another as an area' }], kept: [] },
    ...o,
  });

  test('makes a token and shows it this once, with the end the reader picked', async () => {
    const sent = wire(() => ({ name: 'nightly', token: 'vt_secret' }));
    const c = drawIn(<TokensView view={view()} />).container;
    const form = c.querySelector('#tokens form') as HTMLFormElement;
    fireEvent.change(form.querySelector('[name=name]')!, { target: { value: 'nightly' } });
    fireEvent.click([...form.querySelectorAll('button')].find((b) => b.textContent === 'Never')!);
    fireEvent.submit(form);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/tokens', method: 'POST', body: { name: 'nightly', kind: 'personal' } });
    expect(c.querySelector('.st-once b')?.textContent).toBe('nightly is ready.');
    expect(c.querySelector('.st-once code')?.textContent).toBe('vt_secret');
  });

  test('revoking asks once more, then deletes through the API', async () => {
    const sent = wire();
    const c = drawIn(<TokensView view={view()} />).container;
    const revoke = [...c.querySelectorAll('#tokens .st-td.end button')][0]!;
    fireEvent.click(revoke);
    expect([sent.length, revoke.textContent, revoke.className]).toEqual([0, 'Revoke it', 'btn sm danger']);
    fireEvent.click(revoke);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/tokens/t-1', method: 'DELETE' });
  });
});

describe('Agents', () => {
  const app = { id: 'a-1', title: 'harbor', status: 'idle', when: 'Used Dec 1', end: 'harbor stops reaching Vantage at once.', reach: 'Can do everything you can', about: null, appId: null, work: null } as const;
  const view: ViewOf<'agents'> = {
    kind: 'agents',
    sentence: '3 agents act for you. None is working now.',
    owners: [], statuses: [], computers: [], helpers: [], spaceHelpers: [], others: [], otherLead: '', empty: null, none: false,
    unused: [{ id: 'a-2', title: 'beacon', why: 'Never used.' }, { id: 'a-3', title: 'comet', why: 'Never used.' }],
    apps: [{ title: 'harbor', rows: [app] }], appCount: '1 key', appLead: '',
  };

  test('disconnects only on the second press, once it said what that ends, and removes only the ticked', async () => {
    const sent = wire();
    const c = drawIn(<AgentsView view={view} />).container;
    const end = c.querySelector('.al-end')!;
    fireEvent.click(end);
    expect([sent.length, c.querySelector('.al-ask')?.textContent]).toEqual([0, app.end]);
    fireEvent.click(end);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/agents/a-1', method: 'DELETE' });
    fireEvent.click(c.querySelector('.al-line button')!);
    fireEvent.click(c.querySelector('.al-unused input')!);
    fireEvent.click(c.querySelector('.al-foot button')!);
    await settle();
    expect(sent.filter((s) => s.method === 'DELETE').map((s) => s.url)).toEqual(['/api/v1/agents/a-1', '/api/v1/agents/a-3']);
  });
});

describe('Preferences', () => {
  const sources = (o: Partial<Record<PrefName, PrefSource>> = {}): Record<PrefName, PrefSource> => ({ ...(Object.fromEntries(PREF_NAMES.map((n) => [n, 'default'])) as Record<PrefName, PrefSource>), ...o });
  const view = (o: Partial<ViewOf<'prefs'>> = {}): ViewOf<'prefs'> => ({
    kind: 'prefs',
    tier: 'you',
    admin: false,
    api: '/api/v1/me/prefs',
    prefs: { ...defaultPrefs(), 'look.density': 'compact' },
    sources: sources({ 'look.density': 'yours', 'names.show': 'organization' }),
    hubZone: 'UTC',
    zones: ['UTC', 'Europe/Berlin'],
    theme: 'system',
    spaces: [{ slug: 'harbor', name: 'Harbor' }],
    sample: [{ key: 'HBR-1', href: '/w/harbor/work/HBR-1', title: 'Dock the ship', cls: 'in-progress', owner: 'user@example.com' }],
    at: '2026-11-28T20:05:00.000Z',
    deputies: [{ deputy: 'deputy@example.com', until: '2026-12-31' }],
    today: '2026-12-05',
    ...o,
  });

  test('a pick saves to the tier the page edits, and the organization tier has no theme or deputy', async () => {
    const sent = wire();
    const c = drawIn(<PrefsView view={view({ tier: 'organization', admin: true, api: '/api/v1/admin/prefs' })} />).container;
    expect(c.querySelector('.st-themes')).toBeNull();
    expect(c.querySelector('#away')).toBeNull();
    expect(c.querySelector('h1')?.textContent).toBe('Default preferences');
    expect(c.querySelector('.phead a[aria-current=page]')?.textContent).toBe('Default for everyone');
    fireEvent.click(c.querySelector('[role=switch][aria-label="Show key hints"]')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/admin/prefs', method: 'PUT', body: { 'keys.hints': false } });
    fireEvent.click([...c.querySelectorAll('.st-ex button')].find((b) => b.textContent?.startsWith('Year first'))!);
    await settle();
    expect(sent[1]?.body).toEqual({ 'dates.form': 'year' });
  });

  test("where the hub runs Sprout, the chat's steps and folds are picks on either tier, and none where it runs none", async () => {
    const sent = wire();
    expect(drawIn(<PrefsView view={view()} />).container.querySelector('#chat')).toBeNull();
    const c = drawIn(<PrefsView view={view({ chat: true })} />).container;
    const steps = c.querySelector('#chat [role=radiogroup][aria-label="Steps in the chat"]')!;
    expect([...steps.querySelectorAll('label')].map((l) => l.firstChild?.nextSibling?.firstChild?.textContent)).toEqual(['Show all', 'Hide successful', 'Hide all', 'Answers only']);
    expect((steps.querySelector('input[value=showAll]') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(steps.querySelector('input[value=zen]')!);
    fireEvent.click(c.querySelector('#chat [aria-label="When a turn ends"] input[value=steps]')!);
    await settle();
    expect(sent.map((x) => x.body)).toEqual([{ 'sprout.tools': 'zen' }, { 'sprout.fold': 'steps' }]);
    const org = drawIn(<PrefsView view={view({ tier: 'organization', admin: true, api: '/api/v1/admin/prefs', chat: true })} />).container;
    expect(org.querySelector('#chat [aria-label="When a turn ends"]')).not.toBeNull();
  });

});
