import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { JobRow, ToolRow } from '../../../hub/src/web/job-card.ts';
import type { SettingsNavModel } from '../../../hub/src/web/settings-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { Reply, settle, wire, withWire } from '../testing/wire.ts';
import { SettingsShell } from '../kit/settings.tsx';
import { AdminJobsView, JobsView, SpaceJobsView } from './jobs.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

const meter = { label: 'This month', spent: '$1.20', pct: 40, over: false, lines: ['3 runs'] };

function job(o: Partial<JobRow> = {}): JobRow {
  return {
    id: 'i-1',
    template: 'tidy-up',
    lines: ['Works on harbor; runs when items are created, and suggests changes for a person to accept.', 'On since 2026-12-01, by user@example.com.'],
    last: { at: '2026-12-02T10:00:00Z', when: 'Yesterday, 10:00 AM UTC', href: '/runs/r-1', how: 'done', made: [{ key: 'HBR-4', href: '/w/harbor/work/HBR-4' }], more: 2 },
    pills: [{ name: 'tone', choices: [{ name: 'brief', on: true }, { name: 'warm', at: 'mornings', on: false }] }],
    settings: { acts: 'suggest', model: null, models: ['model-a'], budget: 10, per: '7d', guidance: 'Be brief.' },
    meter,
    toggle: { on: true, label: 'tidy-up in harbor' },
    runs: true,
    ...o,
  };
}

describe('Your jobs', () => {
  test('draws each job: its lines, its last run with the items it made, its meter, its switch, and Run now', () => {
    const c = drawIn(<JobsView view={{ kind: 'jobs', personal: [], spaces: [job()], tools: [], stops: [{ slug: 'harbor', name: 'harbor', stopped: true }] }} />).container;
    expect(texts(c, '#for-you .st-note')).toEqual(['No job is installed for you yet. An admin installs one when you ask.']);
    const r = c.querySelector('#spaces .st-tr')!;
    expect(texts(r, '.st-who > small')[0]).toStartWith('Works on harbor');
    expect(r.querySelector('.st-jlast')?.textContent).toBe('Last run Yesterday, 10:00 AM UTC, done; made HBR-4 and 2 more.');
    expect(r.querySelector('.st-jlast a')?.getAttribute('href')).toBe('/runs/r-1');
    expect([r.querySelector('.st-jsum .st-num')?.textContent, (r.querySelector('.st-meter i') as HTMLElement).style.width]).toEqual(['$1.20', '40%']);
    expect(r.querySelector('[role=switch]')?.getAttribute('aria-checked')).toBe('true');
    expect(r.querySelector('[aria-label="Run tidy-up in harbor now"]')).not.toBeNull();
    expect(c.querySelector('.st-row button')?.textContent).toBe('Let jobs run again');
  });

  test('the switch, Run now, a pill, how it acts, and the stop each go through the jobs API', async () => {
    const sent = wire((url) => (url.endsWith('/run') ? { held: 'the cap is spent' } : {}));
    const c = drawIn(<JobsView view={{ kind: 'jobs', personal: [], spaces: [job()], tools: [], stops: [{ slug: 'harbor', name: 'harbor', stopped: false }] }} />).container;
    fireEvent.click(c.querySelector('[role=switch]')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/installs/i-1/switch', method: 'POST', body: { on: false } });
    fireEvent.click(c.querySelector('[aria-label="Run tidy-up in harbor now"]')!);
    await settle();
    expect(sent[1]?.url).toBe('/api/v1/installs/i-1/run');
    fireEvent.click([...c.querySelectorAll('.whoseg button')].find((b) => b.textContent?.startsWith('warm'))!);
    await settle();
    expect(sent[2]).toEqual({ url: '/api/v1/installs/i-1/values', method: 'PUT', body: { values: { tone: ['brief', 'warm'] } } });
    const form = c.querySelector('.st-jm form') as HTMLFormElement;
    fireEvent.change(form.querySelector('[name=budget]')!, { target: { value: '' } });
    fireEvent.submit(form);
    await settle();
    expect(sent[3]).toEqual({ url: '/api/v1/installs/i-1', method: 'PATCH', body: { acts: 'suggest', model: null, budget: null, guidance: 'Be brief.' } });
    fireEvent.click(c.querySelector('.st-row button')!);
    await settle();
    expect(sent[4]).toEqual({ url: '/api/v1/workspaces/harbor/jobs', method: 'PUT', body: { stopped: true } });
  });

  test('the last pick of a setting stays', async () => {
    const sent = wire();
    const c = drawIn(<JobsView view={{ kind: 'jobs', personal: [job()], spaces: [], tools: [], stops: [] }} />).container;
    fireEvent.click([...c.querySelectorAll('.whoseg button')].find((b) => b.textContent === 'brief')!);
    await settle();
    expect(sent).toEqual([]);
    expect(c.querySelector('.whoseg button[aria-pressed=true]')?.textContent).toBe('brief');
  });
});

describe("a space's Jobs", () => {
  const space = (o: Partial<ViewOf<'space-jobs'>> = {}): ViewOf<'space-jobs'> => ({ kind: 'space-jobs', slug: 'harbor', name: 'Harbor', summary: '1 of 2 jobs on.', holds: false, admin: false, space: [], mine: [], people: [], tools: [], ...o });

  test('a member reads a space job with no switch, and is told who adds one', () => {
    const { toggle: _, settings: __, ...read } = job({ state: 'On', runs: false, pills: [] });
    const c = drawIn(<SpaceJobsView view={space({ space: [read] })} />).container;
    expect(c.querySelector('#space .st-td.end')?.textContent).toBe('On');
    expect(c.querySelector('[role=switch]')).toBeNull();
    expect(c.querySelector('#add .st-note')?.textContent).toBe("A System admin adds a job here, from the catalog's templates. Ask one for the job you want.");
    expect(c.querySelector('#for-you')).toBeNull();
  });

  test('its owner, an admin, holds the switch and the stop, and adds a job', () => {
    const c = drawIn(<SpaceJobsView view={space({ holds: true, admin: true, space: [job()], stop: { slug: 'harbor', name: 'Harbor', stopped: false } })} />).container;
    expect(c.querySelector('#space .st-row b')?.textContent).toBe('Every job here');
    expect(c.querySelector('#add a')?.getAttribute('href')).toBe('/admin/jobs?tab=add&workspace=harbor#install');
    expect(c.querySelector('#for-people')).toBeNull();
  });

  test("an admin acts for the person a personal job serves: its switch, Run now, and picks name them", async () => {
    const sent = wire();
    const { settings: _, ...theirs } = job({ id: 'i-2', template: 'goal-coach', person: 'user@example.com', toggle: { on: true, label: 'goal-coach for user@example.com' } });
    const c = drawIn(<SpaceJobsView view={space({ holds: true, admin: true, people: [theirs] })} />).container;
    const r = c.querySelector('#for-people .st-tr')!;
    fireEvent.click(r.querySelector('[aria-label="Run goal-coach for user@example.com now"]')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/installs/i-2/run', method: 'POST', body: { person: 'user@example.com' } });
    fireEvent.click(r.querySelector('[role=switch]')!);
    await settle();
    expect(sent[1]).toEqual({ url: '/api/v1/installs/i-2/switch', method: 'POST', body: { on: false, person: 'user@example.com' } });
    fireEvent.click([...r.querySelectorAll('.whoseg button')].find((b) => b.textContent?.startsWith('warm'))!);
    await settle();
    expect(sent[2]).toEqual({ url: '/api/v1/installs/i-2/values', method: 'PUT', body: { values: { tone: ['brief', 'warm'] }, person: 'user@example.com' } });
  });
});

describe("Sprout's tools in a space", () => {
  const tool = (o: Partial<ToolRow> = {}): ToolRow => ({ id: 'i-9', template: 'ledger', workspace: 'harbor', lines: ['Gives Sprout its tools in harbor, for each person who belongs there.', 'Off.'], toggle: { on: false, label: 'ledger in harbor' }, ...o });

  test("its owner turns a live template on through the install's switch, with no Run now and no meter", async () => {
    const sent = wire();
    const c = drawIn(<JobsView view={{ kind: 'jobs', personal: [], spaces: [], tools: [tool()], stops: [] }} />).container;
    const r = c.querySelector('#tools .st-tr')!;
    expect(texts(r, '.st-who > small')).toEqual(['Gives Sprout its tools in harbor, for each person who belongs there.', 'Off.']);
    expect([r.querySelector('.st-jsum'), r.querySelector('[aria-label^="Run "]')]).toEqual([null, null]);
    fireEvent.click(r.querySelector('[role=switch]')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/installs/i-9/switch', method: 'POST', body: { on: true } });
  });

  test('a member reads whether it is on, and a space with none shows no section', () => {
    const { toggle: _, ...read } = tool({ state: 'On' });
    const space = (tools: ToolRow[]): ViewOf<'space-jobs'> => ({ kind: 'space-jobs', slug: 'harbor', name: 'Harbor', summary: 'No job works here yet.', holds: false, admin: false, space: [], mine: [], people: [], tools });
    const c = drawIn(<SpaceJobsView view={space([read])} />).container;
    expect(c.querySelector('#tools .st-td.end')?.textContent).toBe('On');
    expect(c.querySelector('#tools [role=switch]')).toBeNull();
    expect(drawIn(<SpaceJobsView view={space([])} />).container.querySelector('#tools')).toBeNull();
  });
});

describe("the admin's Jobs room", () => {
  const tabs = (on: 'installs' | 'add' | 'spend') => (['installs', 'add', 'spend'] as const).map((id) => ({ id, label: id, href: `/admin/jobs?tab=${id}`, current: id === on }));
  const base = { kind: 'admin-jobs', summary: '1 of 1 install on. $4.00 spent this month.' } as const;
  const installs: ViewOf<'admin-jobs'> = { ...base, tab: 'installs', tabs: tabs('installs'), installs: { groups: [{ slug: 'harbor', name: 'Harbor', rows: [job({ remove: { url: '/api/v1/installs/i-1', confirm: 'Remove tidy-up from harbor? It fires no more.' } })], stop: { slug: 'harbor', name: 'Every job in Harbor', stopped: false } }] } };

  test('each install by space has its switch, Run now, last run, Remove, and the stop on every job there', async () => {
    const sent = wire(() => ({}));
    const c = drawIn(<AdminJobsView view={installs} />).container;
    expect(texts(c, '#in-harbor .st-row b')).toEqual(['Every job in Harbor']);
    fireEvent.click(c.querySelector('button[aria-label="Run tidy-up in harbor now"]')!);
    await settle();
    expect(sent.at(-1)).toMatchObject({ url: '/api/v1/installs/i-1/run', method: 'POST' });
    fireEvent.click(c.querySelector('[role=switch]')!);
    await settle();
    expect(sent.at(-1)).toMatchObject({ url: '/api/v1/installs/i-1/switch', method: 'POST', body: { on: false } });
  });

  test('removing an install asks first; a refusal shows in the hub\'s words', async () => {
    const sent = wire(() => new Reply(409, { error: 'conflict', details: { say: 'It is running now.' } }));
    const asked: string[] = [];
    const confirm = window.confirm;
    window.confirm = (q?: string) => (asked.push(q ?? ''), asked.length > 1);
    try {
      const c = drawIn(<AdminJobsView view={installs} />).container;
      const remove = c.querySelector('#in-harbor button.danger')!;
      fireEvent.click(remove);
      expect(sent).toEqual([]);
      fireEvent.click(remove);
      await settle();
      expect(asked[1]).toBe('Remove tidy-up from harbor? It fires no more.');
      expect(sent[0]).toMatchObject({ url: '/api/v1/installs/i-1', method: 'DELETE' });
    } finally {
      window.confirm = confirm;
    }
  });

  test('installs into the space that sent the admin, by kind, and sets the models and cap', async () => {
    const sent = wire();
    const add: ViewOf<'admin-jobs'> = { ...base, tab: 'add', tabs: tabs('add'), add: { offer: { kind: 'offer', templates: [{ name: 'tidy-up', title: 'Tidy up', mode: 'workspace', fits: ['team'] }], targets: [{ slug: 'me', name: 'A User' }, { slug: 'harbor', name: 'Harbor' }], into: 'harbor' }, rules: [{ id: 'r-1', template: 'tidy-up', fit: 'every team space', since: '2026-11-01' }] } };
    const c = drawIn(<AdminJobsView view={add} />).container;
    const [one, each] = [...c.querySelectorAll('form.st-jf')] as HTMLFormElement[];
    expect((one!.querySelector('[name=workspace]') as HTMLSelectElement).value).toBe('harbor');
    fireEvent.change(one!.querySelector('[name=people]')!, { target: { value: 'a@example.com, b@example.com' } });
    fireEvent.submit(one!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/installs', method: 'POST', body: { workspace: 'harbor', template: 'tidy-up', people: ['a@example.com', 'b@example.com'] } });
    fireEvent.change(each!.querySelector('[name=fit]')!, { target: { value: 'team' } });
    fireEvent.submit(each!);
    await settle();
    expect(sent[1]).toEqual({ url: '/api/v1/jobs/rules', method: 'POST', body: { template: 'tidy-up', fit: 'team' } });
    const spend: ViewOf<'admin-jobs'> = { ...base, tab: 'spend', tabs: tabs('spend'), spend: { acts: [], byWorkspace: [{ name: 'Harbor', text: '$4.00', pct: 100 }], models: 'model-a', strongest: 'model-a', cap: 50 } };
    const limits = drawIn(<AdminJobsView view={spend} />).container.querySelector('form.st-jf') as HTMLFormElement;
    fireEvent.change(limits.querySelector('[name=cap]')!, { target: { value: '' } });
    fireEvent.submit(limits);
    await settle();
    expect(sent[2]).toEqual({ url: '/api/v1/jobs/settings', method: 'PUT', body: { models: ['model-a'], strongest: 'model-a', cap: null } });
  });

  test('with no catalog and nothing yet, each tab says so', () => {
    const none = drawIn(<AdminJobsView view={{ ...base, tab: 'installs', tabs: tabs('installs'), installs: { groups: [] } }} />).container;
    expect(texts(none, '.st-note')).toEqual(['No job is installed yet.']);
    const add = drawIn(<AdminJobsView view={{ ...base, tab: 'add', tabs: tabs('add'), add: { offer: { kind: 'none' }, rules: [] } }} />).container;
    expect(texts(add, '.st-note')).toEqual(['This hub reads no catalog (CATALOG_ASK), so it has no templates to install.', 'No template is installed by kind.']);
  });
});

test('the Settings nav lights the page, lists its sections under it, and the spaces the reader owns', () => {
  const nav: SettingsNavModel = { on: { account: 'jobs' }, sections: [{ label: 'Jobs for you', id: 'for-you' }], spaces: [{ slug: 'harbor', name: 'Harbor' }], more: 2, wide: true };
  const c = drawIn(
    <SettingsShell nav={nav}>
      <p>body</p>
    </SettingsShell>,
  ).container;
  expect(c.querySelector('.st-nv[aria-current=page]')?.textContent).toBe('Your jobs');
  expect(c.querySelector('.st-tree a')?.getAttribute('href')).toBe('#for-you');
  expect(texts(c, '.st-sg')).toEqual(['Your account', 'Spaces you own']);
  expect(c.querySelector('a[href="/settings/spaces/harbor"]')?.textContent).toBe('HHarbor');
  expect(c.querySelector('a[href="/settings#spaces"]')?.textContent).toBe('2 more spaces');
  expect(c.querySelector('.st-body')?.className).toBe('st-body wide');
});

test("an admin room carries the Hub's rooms under a way back to the Control room", () => {
  const nav: SettingsNavModel = { on: { admin: 'money' }, sections: [], spaces: [{ slug: 'harbor', name: 'Harbor' }], more: 0, wide: true };
  const c = drawIn(
    <SettingsShell nav={nav}>
      <p>body</p>
    </SettingsShell>,
  ).container;
  expect(c.querySelector('.st-back')?.getAttribute('href')).toBe('/hub');
  expect(texts(c, '.st-sg')).toEqual(['Rooms']);
  expect(c.querySelector('.st-nv[aria-current=page]')?.getAttribute('href')).toBe('/admin/money');
  expect(c.querySelector('a[href="/settings/spaces/harbor"]')).toBeNull();
});
