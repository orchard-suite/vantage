import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { defaultPrefs, PREF_NAMES, type PrefName } from '../../../hub/src/prefs/model.ts';
import type { PrefSource } from '../../../hub/src/prefs/repo.ts';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { NotifyView, SettingsHomeView } from './settings-home.tsx';
import { TokensView } from './tokens.tsx';
import { PrefsView } from './prefs.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

describe('the Settings home', () => {
  test('lists the account pages, every space the reader owns, and Admin only for an admin', () => {
    const c = drawIn(<SettingsHomeView view={{ kind: 'settings-home', admin: false, owned: [{ slug: 'harbor', name: 'Harbor' }] }} />).container;
    expect(texts(c, '.st-hsec')).toEqual(['Your account', 'Spaces you own 1']);
    expect(c.querySelector('a.st-mi[href="/settings/spaces/harbor"] b')?.textContent).toBe('Harbor');
    expect(c.querySelector('a[href="/admin"]')).toBeNull();
    const admin = drawIn(<SettingsHomeView view={{ kind: 'settings-home', admin: true, owned: [] }} />).container;
    expect(texts(admin, '.st-hsec')).toEqual(['Your account', 'Admin']);
    expect(admin.querySelector('a.st-mi[href="/admin/spend"]')).not.toBeNull();
  });
});

describe('Notifications', () => {
  const view: ViewOf<'notify'> = {
    kind: 'notify',
    groups: [{ start: 'email', title: 'Asks you to act', line: 'These reach your email.', kinds: [{ kind: 'review', words: 'A review is asked of you', picked: 'inbox', yours: true }] }],
    email: null,
  };

  test('marks a kind the reader moved, and a pick saves its channel at once', async () => {
    const sent = wire();
    const c = drawIn(<NotifyView view={view} />).container;
    expect(c.querySelector('#n-email .st-yours')?.textContent).toBe('yours');
    expect(c.querySelector('#n-email .n')?.textContent).toBe('1');
    expect(texts(c, '#where small')[1]).toBe('Your account has no email address, so nothing is emailed.');
    fireEvent.click([...c.querySelectorAll('#n-email button')].find((b) => b.textContent === 'Off')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/me/notifications', method: 'PUT', body: { channels: { review: 'off' } } });
  });

  test("a job's row says email is the opt in to email from jobs (VAN-6006)", () => {
    const note = 'Email here is your opt in to email from your jobs.';
    const jobs: ViewOf<'notify'> = { kind: 'notify', groups: [{ start: 'inbox', title: 'News', line: 'These wait on the Desk.', kinds: [{ kind: 'job', words: 'A job of yours finished, with its report', picked: 'inbox', yours: false, note }] }], email: 'user@example.com' };
    const c = drawIn(<NotifyView view={jobs} />).container;
    expect(texts(c, '#n-inbox small')).toEqual([note]);
  });
});

describe('Tokens and connections', () => {
  const view = (o: Partial<ViewOf<'tokens'>> = {}): ViewOf<'tokens'> => ({
    kind: 'tokens',
    subject: 'subject-0123',
    agents: [{ id: 'a-1', label: 'harbor on laptop', line: 'Through claude-code, connected 2026-12-01', last: 'Not used yet' }],
    delegations: [{ number: 3, agentId: 'a-1', agent: 'harbor on laptop', live: true, state: 'Ended', line: 'Harbor work · Without asking: file an item. Everything else it asks first · Ends 2026-12-31', from: '2026-12-01', forPerson: 'user@example.com' }],
    tokens: [{ id: 't-1', name: 'release pipeline', made: 'Made 2026-11-01, not used yet', reach: 'Everything you can', ends: { ended: false } }],
    apps: [],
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
    const disconnect = c.querySelector('#agents .st-td.end button')!;
    fireEvent.click(disconnect);
    fireEvent.click(disconnect);
    await settle();
    expect(sent[1]).toMatchObject({ url: '/api/v1/agents/a-1', method: 'DELETE' });
  });

  test('lists each delegation with its edit link, a way to give one per agent, the sign-in ID, and how to connect', () => {
    const c = drawIn(<TokensView view={view()} />).container;
    expect(c.querySelector('.dg-give a')?.getAttribute('href')).toBe('/agents/a-1/delegations/new');
    expect(c.querySelector('.dg-row-acts a')?.getAttribute('href')).toBe('/agents/a-1/delegations/3');
    expect(c.querySelector('#sub code')?.textContent).toBe('subject-0123');
    expect(c.querySelector('#connect')).not.toBeNull();
    const none = drawIn(<TokensView view={view({ agents: [], delegations: [], tokens: [] })} />).container;
    expect(texts(none, '.st-note, .f-hint')).toEqual(['No agent acts for you yet. Connect one below.', 'Connect an agent first. Then you can let it act here.', 'No agent works alone yet.', 'No tokens yet.']);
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

  test('marks which value each row follows; the way back deletes the reader\'s own', async () => {
    const sent = wire();
    const c = drawIn(<PrefsView view={view()} />).container;
    const density = [...c.querySelectorAll('.st-row')].find((r) => r.querySelector('b')?.textContent?.startsWith('Density'))!;
    expect(density.querySelector('.st-yours')?.textContent).toBe('yours Use the default');
    const names = [...c.querySelectorAll('.st-row')].find((r) => r.querySelector('b')?.textContent?.startsWith('Names'))!;
    expect(names.querySelector('.st-org')?.textContent).toBe('set for everyone');
    expect(c.querySelector('.st-sample')?.getAttribute('data-density')).toBe('compact');
    fireEvent.click(density.querySelector('.st-yours button')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/me/prefs/look.density', method: 'DELETE' });
  });

  test('lists the reader\'s saved views with where each shows, and Remove sends an empty query', async () => {
    const sent = wire();
    const views = [
      { name: 'Web work', where: 'Shared in Harbor', href: '/queries/web-work', api: '/api/v1/queries/web-work' },
      { name: 'Big ones', where: 'Yours', href: '/queries/big-ones', api: '/api/v1/queries/big-ones' },
    ];
    const c = drawIn(<PrefsView view={view({ views })} />).container;
    expect([...c.querySelectorAll('#views .st-tr')].map((r) => [r.querySelector('a')?.textContent, r.querySelector('[data-l=Shows]')?.textContent])).toEqual([
      ['Web work', 'Shared in Harbor'],
      ['Big ones', 'Yours'],
    ]);
    fireEvent.click(c.querySelector('#views .st-tr button')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/queries/web-work', method: 'PUT', body: { query: '' } });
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

  test('each date form shows the sample instant as it would read', () => {
    const c = drawIn(<PrefsView view={view()} />).container;
    expect(texts(c, '.st-ex button span')).toEqual(['3h ago, Yesterday, Nov 28', 'Nov 28, 8:05 PM', '2026-11-28 8:05 PM', '28 Nov 2026, 8:05 PM']);
    const h24 = drawIn(<PrefsView view={view({ prefs: { ...defaultPrefs(), 'dates.form': 'year', 'dates.clock': '24' } })} />).container;
    expect(h24.querySelector('.st-live time')?.textContent).toBe('2026-11-28 20:05');
    expect(h24.querySelector('.st-ex button[aria-pressed=true] b')?.textContent).toBe('Year first');
  });

  test('the theme wears at once and saves to the account; a deputy is named and ended through the API', async () => {
    const sent = wire();
    const c = drawIn(<PrefsView view={view()} />).container;
    fireEvent.click([...c.querySelectorAll('.st-theme')].find((b) => b.textContent === 'Dark')!);
    await settle();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(sent[0]).toEqual({ url: '/api/v1/me/theme', method: 'PUT', body: { theme: 'dark' } });
    document.documentElement.removeAttribute('data-theme');
    const form = c.querySelector('#away form') as HTMLFormElement;
    fireEvent.change(form.querySelector('[name=deputy]')!, { target: { value: 'deputy@example.com' } });
    fireEvent.change(form.querySelector('[name=until]')!, { target: { value: '2026-12-20' } });
    fireEvent.submit(form);
    await settle();
    expect(sent[1]).toEqual({ url: '/api/v1/deputies', method: 'PUT', body: { deputy: 'deputy@example.com', until: '2026-12-20' } });
    const end = c.querySelector('#away .st-td.end button')!;
    fireEvent.click(end);
    fireEvent.click(end);
    await settle();
    expect(sent[2]).toMatchObject({ url: '/api/v1/deputies/deputy%40example.com', method: 'DELETE' });
  });

  test("the reader writes their Sprout's standing instructions where the hub runs Sprout, saves them, and clears them", async () => {
    expect(drawIn(<PrefsView view={view()} />).container.querySelector('#sprout')).toBeNull();
    const sent = wire();
    const c = drawIn(<PrefsView view={view({ sprout: { max: 4000, deskRead: false, personas: { open: ['default'], org: 'default' } }, prefs: { ...defaultPrefs(), 'sprout.instructions': 'Answer in French.' }, sources: sources({ 'sprout.instructions': 'yours' }) })} />).container;
    const form = c.querySelector('#sprout form') as HTMLFormElement;
    const box = form.querySelector('textarea')!;
    const save = form.querySelector('button')!;
    expect([box.value, box.maxLength, save.disabled, form.querySelector('small')?.textContent]).toEqual(['Answer in French.', 4000, true, '17 of 4000 characters']);
    fireEvent.change(box, { target: { value: '  Answer in short bullet points.  ' } });
    expect(save.disabled).toBe(false);
    fireEvent.submit(form);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/me/prefs', method: 'PUT', body: { 'sprout.instructions': 'Answer in short bullet points.' } });
    expect(c.querySelector('#sprout .st-yours')?.textContent).toBe('yours Clear');
    fireEvent.click(c.querySelector('#sprout .st-yours button')!);
    await settle();
    expect(sent[1]).toMatchObject({ url: '/api/v1/me/prefs/sprout.instructions', method: 'DELETE' });
    // With nothing written there is nothing to clear.
    const empty = drawIn(<PrefsView view={view({ sprout: { max: 4000, deskRead: false, personas: { open: ['default'], org: 'default' } } })} />).container;
    expect([empty.querySelector('#sprout .st-yours'), empty.querySelector('#sprout textarea')?.textContent]).toEqual([null, '']);
  });

  test("the reader picks their default persona where more than one is open to them, and clears it to the organization's", async () => {
    const one = drawIn(<PrefsView view={view({ sprout: { max: 4000, deskRead: false, personas: { open: ['default'], org: 'default' } } })} />).container;
    expect(one.querySelector('#sprout select')).toBeNull();
    const sent = wire();
    const c = drawIn(<PrefsView view={view({ sprout: { max: 4000, deskRead: false, personas: { open: ['default', 'engineer'], org: 'default' } } })} />).container;
    const pick = c.querySelector('#sprout select') as HTMLSelectElement;
    expect([...pick.options].map((o) => o.textContent)).toEqual(["The organization's (default)", 'default', 'engineer']);
    fireEvent.change(pick, { target: { value: 'engineer' } });
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/me/prefs', method: 'PUT', body: { 'sprout.persona': 'engineer' } });
    fireEvent.change(pick, { target: { value: '' } });
    await settle();
    expect(sent[1]).toMatchObject({ url: '/api/v1/me/prefs/sprout.persona', method: 'DELETE' });
  });

  test('the sample names the reader as they picked to read names', () => {
    const frame = testFrame({ people: { 'user@example.com': 'Ada Example' }, shell: { ...testFrame().shell, prefs: { ...defaultPrefs(), 'names.show': 'first' } } });
    const c = drawIn(<PrefsView view={view()} />, frame).container;
    expect(c.querySelector('.st-live .who-line')?.textContent).toContain('Ada');
    expect(c.querySelector('.st-live .who-line')?.textContent).not.toContain('Example');
  });
});
