import { withDom } from '../testing/dom.ts';
import { dock } from '../frame/dock-store.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ItemModel, RunsShown } from '../../../hub/src/web/item-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { ItemView } from './item.tsx';
import { api, item } from './item-fixture.ts';

withDom();

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

function wire(answer: (url: string) => { status: number; body: unknown } = () => ({ status: 200, body: {} })): { url: string; method: string; body: unknown; key: string | null }[] {
  const sent: { url: string; method: string; body: unknown; key: string | null }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: String(init.method), body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('idempotency-key') });
    const a = answer(url);
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return sent;
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

function drawWith(m: ItemModel) {
  let refreshed = 0;
  const acts: Acts = { act: () => undefined, say: () => undefined, refresh: async () => void refreshed++ };
  const r = drawIn(
    <ActsContext.Provider value={acts}>
      <ItemView view={{ kind: 'item', item: m }} />
    </ActsContext.Provider>,
  );
  return { ...r, refreshed: () => refreshed };
}

describe('an item', () => {
  test('offers its owner a say on what is wrong only once it shipped', () => {
    const said = (m: ItemModel) => [...drawIn(<ItemView view={{ kind: 'item', item: m }} />).container.querySelectorAll('button')].some((b) => b.textContent === 'Something is wrong');
    expect(said(item())).toBe(false);
    expect(said({ ...item(), feedback: true })).toBe(true);
  });

  test('wears its chain, its title, the track of its states, its moves as buttons, its facts, and its record in folds', () => {
    const { container } = drawIn(<ItemView view={{ kind: 'item', item: item() }} />);
    // The trail names each step by its title, its key on hover.
    expect([...container.querySelectorAll('.cs-part li a')].map((a) => [a.textContent, a.getAttribute('title')])).toEqual([
      ['Checkout', 'SW-1'],
      ['Prices', 'SW-2'],
    ]);
    expect(container.querySelector('h1.l')?.textContent).toBe('Cache the price list');
    expect(container.querySelector('.psub a.key')?.getAttribute('href')).toBe('/w/shop/work/SW-4');
    expect(container.querySelector('.psub a[href="/w/shop/flow/SW"]')?.textContent).toBe('How Shop work flows');
    // Where it stands reads off the track: the state passed, the one now, and the one ahead.
    expect([...container.querySelectorAll('.it-track li')].map((li) => [li.textContent, li.className])).toEqual([
      ['Open', 'past'],
      ['Doing', 'now'],
      ['Review', 'next'],
    ]);
    expect(container.querySelector('.it-track li[aria-current=step]')?.textContent).toBe('Doing');
    // It says where it stands in a sentence, then the move on is the primary button; a move aside is quiet.
    expect(container.querySelector('.it-who')?.textContent).toBe('Doing since today. Nobody works on it now.Your move.');
    expect([...container.querySelectorAll('.it-moves > button')].map((b) => [b.textContent, b.className])).toEqual([
      ['Submit', 'btn primary'],
      ['Drop', 'btn ghost'],
    ]);
    expect(container.querySelector('.it-facts')?.textContent).toBe('Owner AUA UserSize MSet dates');
    expect([...container.querySelectorAll('details.it-fold > summary b')].map((b) => b.textContent)).toEqual(['Activity', 'Details']);
    const groups = [...container.querySelectorAll('details.cs-group')] as HTMLDetailsElement[];
    expect(groups.map((g) => g.querySelector('b')?.textContent)).toEqual(['People', 'Plan', 'Where it comes from']);
    expect(container.querySelector('.rec-props .role')?.textContent).toBe('Holder');
    expect(container.querySelector('.rec-props .pill.bad')?.textContent).toBe('Overdue');
    expect(container.querySelector('.rec-props code')?.textContent).toBe('ABC-9');
  });

  test('leads with when it should be done, the work it waits on and frees with their states, and keeps its runs in the activity', () => {
    const forecast: NonNullable<ItemModel['forecast']> = { head: 'Done when you approve it', sub: 'if sent back, likely Dec 14, almost surely by Dec 18', range: { likely: 0.4, surely: 0.8, likelyText: 'Dec 14', surelyText: 'Dec 18' }, basis: { html: 'From 12 finished items.' }, review: true };
    const links: NonNullable<ItemModel['links']> = {
      groups: [
        { label: 'Waits on', targets: [{ text: 'SW-7', url: '/w/shop/work/SW-7', title: 'Load the prices', state: { text: 'Doing', cls: 'in-progress' } }] },
        { label: 'Frees', targets: [{ text: 'SW-9', url: '/w/shop/work/SW-9', title: 'Show the prices', state: { text: 'Open', cls: 'not-started' } }] },
        { label: 'Decided by', targets: [{ text: 'SHOP-2001', url: '/w/shop/decisions/SHOP-2001', title: 'Cache prices' }] },
      ],
      hidden: 0,
    };
    const runs: RunsShown = { api, rounds: [], total: 0, live: null, author: true };
    const { container } = drawIn(<ItemView view={{ kind: 'item', item: item({ forecast, links, agents: { runs } }) }} />);
    expect(container.querySelector('.it-fc h2')?.textContent).toBe('Done when you approve it');
    expect(container.querySelector('.it-fc-sub')?.textContent).toBe('if sent back, likely Dec 14, almost surely by Dec 18');
    expect(container.querySelector('.it-fc-line')?.getAttribute('aria-label')).toBe('Likely Dec 14, almost surely by Dec 18');
    expect(container.querySelector('.it-fc-basis')?.textContent).toBe('From 12 finished items.');
    expect([...container.querySelectorAll('.it-chain li')].map((li) => [li.querySelector('.key')?.textContent, li.querySelector('.st')?.textContent])).toEqual([
      ['SW-7', 'Doing'],
      ['SW-9', 'Open'],
    ]);
    // The rest of its links stay in their fold; the runs have no card of their own.
    expect([...container.querySelectorAll('#links .cs-group, #links h3')].some((e) => e.textContent?.includes('Waits on'))).toBe(false);
    expect(container.querySelector('.cs-card .item-runs, .cs-side .item-runs')).toBeNull();
  });

  test('a reader with moves open reads Your move only when the one fold names them, never while a run moves it (ORC-4026)', () => {
    const base = item();
    const { container } = drawIn(<ItemView view={{ kind: 'item', item: { ...base, state: { ...base.state, yours: false } } }} />);
    expect(container.querySelector('.it-who')?.textContent).toBe('Doing since today. Nobody works on it now.');
    expect(container.querySelector('.it-band')?.className).toBe('it-band');
    expect([...container.querySelectorAll('.it-moves > button')].map((b) => b.textContent)).toEqual(['Submit', 'Drop']);
  });

  test('an item standing aside of its track says its state and who holds it in the band, to a reader with no move', () => {
    const { track: _, ...rest } = item({ cls: 'parked', state: { text: 'Dropped', moves: [], yours: false, says: 'Dropped on Sun, Nov 29. A User is on it.' }, holders: ['user@example.com'] });
    const { container } = drawIn(<ItemView view={{ kind: 'item', item: rest }} />);
    expect(container.querySelector('.it-track')).toBeNull();
    expect(container.querySelector('.it-state')?.textContent).toBe('Dropped on Sun, Nov 29. A User is on it.');
    expect(container.querySelector('.it-who b')).toBeNull();
  });

  test('a move that needs no note goes at once; one that needs a note opens its form and sends it', async () => {
    const sent = wire();
    const { container, refreshed } = drawWith(item());
    const press = (label: string) => fireEvent.click([...container.querySelectorAll('.it-moves > button')].find((b) => b.textContent === label)!);
    press('Submit');
    await settle();
    expect(sent).toMatchObject([{ url: `${api}/move`, method: 'POST', body: { to: 'review' } }]);
    expect(sent[0]!.key).toBeTruthy();
    expect(refreshed()).toBe(1);
    press('Drop');
    const form = container.querySelector('form.it-note')!;
    expect((form.querySelector('input[name=note]') as HTMLInputElement).required).toBe(true);
    fireEvent.change(form.querySelector('input[name=note]')!, { target: { value: 'Not needed after all' } });
    fireEvent.submit(form);
    await settle();
    expect(sent[1]).toMatchObject({ url: `${api}/move`, body: { to: 'dropped', note: 'Not needed after all' } });
    expect(container.querySelector('form.it-note')).toBeNull();
  });

  test('Start with agents orders it on the reader\'s machine in one press; with no conversation named there, it says what to do and offers the templates (ORC-1025)', async () => {
    const sent = wire();
    const on = drawWith({ ...item(), start: { machine: 't3 on laptop-1', templates: [] } });
    const button = [...on.container.querySelectorAll('.it-moves button')].find((b) => b.textContent === 'Start with agents')!;
    expect(button.getAttribute('title')).toBe('Order it: your conversation (t3 on laptop-1) opens a worker on it');
    fireEvent.click(button);
    await settle();
    expect(sent).toMatchObject([{ url: `${api}/start`, method: 'POST', body: {} }]);
    expect(sent[0]!.key).toBeTruthy();
    on.unmount();
    const off = drawWith({ ...item(), start: { says: 'No conversation on your machine stands for program:shop yet. In the one you want, say it stands for program:shop.', templates: [{ name: 'shop-builder', title: 'Shop builder' }] } });
    const menu = off.container.querySelector('.item-start')!;
    expect(menu.querySelector('.item-quiet')?.textContent).toContain('say it stands for program:shop');
    fireEvent.click([...menu.querySelectorAll('button')].find((b) => b.textContent === 'Run on Shop builder')!);
    await settle();
    expect(sent[1]).toMatchObject({ url: `${api}/start`, body: { seat: 'shop-builder' } });
  });

  test('in Shaping, a plan that lacks what it needs leads with the step\'s Sprout button, which opens the dock on the step (VAN-5043)', async () => {
    const sent = wire(() => ({ status: 201, body: { id: 'cnv_9', title: 'About SW-3', state: 'done', model: 'm', mode: 'default', updatedAt: '2026-01-05T09:00:00.000Z' } }));
    const m: ItemModel = { ...item(), state: { text: 'Shaping', yours: true, says: 'Shaping since today.', moves: item().state.moves.filter((o) => o.way !== 'on'), ask: 'The plan needs a size before it can be approved.' }, sprout: { button: 'Shape it with Sprout', lead: true } };
    const { container } = drawWith(m);
    expect(container.querySelector('.it-who')?.textContent).toContain('The plan needs a size before it can be approved.');
    const lead = container.querySelector('.it-moves > .btn.primary')!;
    expect(lead.textContent).toBe('Shape it with Sprout');
    fireEvent.click(lead);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/sprout/conversations', method: 'POST', body: { about: { item: m.key, step: true } } });
    expect(dock.get()).toMatchObject({ open: true, conversation: 'cnv_9' });
    dock.close();
  });

  test('a ready plan offers Approve as the lead and Send back, a note that tells its writer what to change', async () => {
    const sent = wire();
    const m: ItemModel = { ...item(), state: { ...item().state, ask: 'Written by writer@example.com. Is this plan good enough to build?' }, sprout: { button: 'Shape it with Sprout', lead: false }, sendBack: 'writer@example.com' };
    const { container } = drawWith(m);
    expect(container.querySelector('.it-moves > .btn.primary')?.textContent).not.toBe('Shape it with Sprout');
    fireEvent.click([...container.querySelectorAll('.it-moves > button')].find((b) => b.textContent === 'Send back')!);
    const form = container.querySelector('form.it-note')!;
    fireEvent.change(form.querySelector('input[name=change]')!, { target: { value: 'Split the cache from the list.' } });
    fireEvent.submit(form);
    await settle();
    expect(sent[0]).toMatchObject({ url: `${api}/notes`, method: 'POST', body: { text: '@writer@example.com Split the cache from the list.' } });
  });

  test("a refusal shows the hub's words by the control, and the next press sends a new key", async () => {
    const sent = wire(() => ({ status: 409, body: { error: 'refused', details: { say: 'SW-4 changed since you opened it.' } } }));
    const { container } = drawWith(item());
    fireEvent.click(container.querySelector('.it-moves > button')!);
    await settle();
    const err = container.querySelector('.it-band > .work-error') as HTMLElement;
    expect(err.hidden).toBe(false);
    expect(err.textContent).toBe('SW-4 changed since you opened it.');
    fireEvent.click(container.querySelector('.it-moves > button')!);
    await settle();
    expect(sent[1]!.key).not.toBe(sent[0]!.key);
  });

  test("the reader's move answers a question in the chat's question card: a number key picks, or their own words (VAN-3142)", async () => {
    const runs: RunsShown = { api, rounds: [], total: 0, live: null, author: true, question: { id: 'q1', header: 'Cache', why: 'The deploy waits on it.', text: 'Which cache should it use?', choices: [{ label: 'Redis', line: 'Shared by every server.', pick: true, because: 'Every server reads the same prices.' }, { label: 'Memory', line: 'Fastest; lost on restart.' }], multi: false } };
    const sent = wire();
    const { container } = drawWith(item({ agents: { runs }, move: { open: ['The cache warms on deploy.'], done: 'done' } }));
    expect(container.querySelector('.iq')?.textContent).toContain('Which cache should it use?');
    // The question leads the page (VAN-3147): its title, why now, and the pick's reason; Still to do stays in Done when, and no move leads.
    const page = container.querySelector('.item-case')!;
    expect(page.querySelector('.ym')!.compareDocumentPosition(page.querySelector('.it-band')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('.iq-h')?.textContent).toBe('Cache');
    expect(container.querySelector('.iq-why')?.textContent).toBe('Why now: The deploy waits on it.');
    expect(container.querySelector('.iq-because')?.textContent).toBe('Why Redis: Every server reads the same prices.');
    expect(container.querySelector('.ym-left')).toBeNull();
    expect(container.querySelector('.it-band .btn.primary')).toBeNull();
    expect([...container.querySelectorAll('.it-moves > button')].map((b) => b.textContent)).not.toContain('Submit');
    expect(container.querySelector('.it-band b')?.textContent ?? '').not.toBe('Your move.');
    expect([...container.querySelectorAll('.ym-acts > button')].map((b) => b.textContent)).toEqual(['Mark done']);
    fireEvent.keyDown(document.body, { key: '1' });
    await act(() => new Promise((r) => setTimeout(r, 260)));
    await settle();
    expect(sent[0]).toMatchObject({ url: `${api}/answer`, body: { question: 'q1', option: 'Redis' } });
    fireEvent.change(container.querySelector('.iq-box textarea')!, { target: { value: 'Use both' } });
    fireEvent.submit(container.querySelector('.iq-box')!);
    await settle();
    expect(sent[1]).toMatchObject({ url: `${api}/answer`, body: { question: 'q1', text: 'Use both' } });
  });
});

describe("an item's sections", () => {
  test('a writer ticks a criterion with its evidence, or opens a met one again', async () => {
    const sent = wire();
    const { container } = drawWith(item({ criteria: { words: '1 of 2 met', rows: [{ n: 1, text: 'It warms.', met: 'commit abc1234, 2026-12-01' }, { n: 2, text: 'It expires.' }] } }));
    expect(container.querySelector('.crit-h .ct')?.textContent).toBe('1 of 2 met');
    // One checklist: a meter of lines met, and each met line's proof under its text.
    expect([...container.querySelectorAll('.crit-meter i')].map((i) => i.hasAttribute('data-met'))).toEqual([true, false]);
    expect([...container.querySelectorAll('.crit-ev')].map((e) => e.textContent)).toEqual(['commit abc1234, 2026-12-01']);
    fireEvent.click([...container.querySelectorAll('.crit button')].find((b) => b.textContent === 'Open again')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: `${api}/ticks`, body: { criterion: 1, open: true } });
    const tick = container.querySelector('form.work-tick')!;
    expect([...tick.querySelectorAll('select[name=line] option')].map((o) => o.textContent)).toEqual(['2. It expires.']);
    fireEvent.change(tick.querySelector('select[name=kind]')!, { target: { value: 'check' } });
    fireEvent.change(tick.querySelector('input[name=value]')!, { target: { value: 'ci green' } });
    fireEvent.submit(tick);
    await settle();
    expect(sent[1]).toMatchObject({ url: `${api}/ticks`, body: { criterion: 2, check: 'ci green' } });
  });

  test('a proposal accepts only the changes left checked', async () => {
    const sent = wire();
    const view = { reason: 'The cache slipped.', evidence: [], stale: [], changes: [{ id: 'c1', line: 'SW-1 horizon: now → next' }, { id: 'c2', line: 'SW-2 owner: → a user' }], lenses: [{ name: 'milestones', lines: ['M-1 on track → at risk'] }] };
    const { container } = drawWith(item({ proposal: { view, open: true } }));
    fireEvent.click(container.querySelector('input[value=c2]')!);
    fireEvent.submit(container.querySelector('form.work-accept')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: `${api}/move`, body: { accept: ['c1'] } });
    expect(container.querySelector('.dec-body h3')?.textContent).toBe('Milestones');
  });

  test('a person sets the day it starts and the day it is due in one act, and clears one by leaving it empty (VAN-3140)', async () => {
    const sent = wire();
    const { container } = drawWith(item({ days: { start: '2026-12-10', due: '2026-12-18', edit: true } }));
    const chip = [...container.querySelectorAll('button.it-fact-btn')].find((b) => b.textContent === 'Starts 2026-12-10, Due 2026-12-18')!;
    fireEvent.click(chip);
    const form = container.querySelector('form.it-days')!;
    fireEvent.change(form.querySelector('input[name=start]')!, { target: { value: '2026-12-11' } });
    fireEvent.change(form.querySelector('input[name=due]')!, { target: { value: '' } });
    fireEvent.submit(form);
    await settle();
    expect(sent.map((s) => [s.method, s.url, s.body])).toEqual([['PUT', '/api/v1/items', { item: 'SW-4', labels: { start: '2026-12-11', due: null } }]]);
    // A reader who may not set them sees the days, and no form.
    const read = drawIn(<ItemView view={{ kind: 'item', item: item({ days: { due: '2026-12-18', edit: false } }) }} />).container;
    expect([...read.querySelectorAll('.it-facts > span')].map((c) => c.textContent)).toContain('Due 2026-12-18');
    expect(read.querySelector('button.it-fact-btn')).toBeNull();
  });

  test('adding an unknown files it in the space kind, then the item waits on it', async () => {
    const sent = wire((url) => ({ status: url === '/api/v1/items' ? 201 : 200, body: url === '/api/v1/items' ? { key: 'UNK-3' } : {} }));
    const { container } = drawWith(item({ unknown: { address: 'harbor/unknowns', by: ['talk', 'prototype'] } }));
    const form = container.querySelector('form.work-unknown')!;
    fireEvent.change(form.querySelector('input[name=title]')!, { target: { value: 'Which queue' } });
    fireEvent.change(form.querySelector('select[name=by]')!, { target: { value: 'prototype' } });
    fireEvent.submit(form);
    await settle();
    await settle();
    expect(sent.map((s) => [s.method, s.url, s.body])).toEqual([
      ['PUT', '/api/v1/items', { kind: 'harbor/unknowns', title: 'Which queue', labels: { by: 'prototype' } }],
      ['POST', `${api}/links`, { rel: 'waits-on', target: 'UNK-3' }],
    ]);
  });

  test('parts show done of total, mark the one that sets the date, show a part in an area by its state alone, and detach through the link verb', async () => {
    const sent = wire();
    const parts: ItemModel['parts'] = { total: 3, done: 1, rows: [{ key: 'SW-5', url: '/w/shop/work/SW-5', title: 'Warm it', cls: 'not-started', state: 'Open', owner: 'No owner', when: '85% by 2026-12-20', setsDate: true }], sealed: [{ cls: 'in-progress', state: 'Building' }], more: { n: 2, read: 'vantage_read SW-4#parts' }, hidden: 0, add: 'Add a part: SW-12' };
    const { container } = drawWith(item({ parts }));
    const sealed = [...container.querySelectorAll('.item-parts li')].find((li) => !li.querySelector('a'))!;
    expect(sealed.textContent).toBe('A part in an area you are not cleared forBuilding');
    expect(container.querySelector('progress')?.getAttribute('aria-label')).toBe('1 of 3 parts done');
    expect(container.querySelector('.item-parts .sets')?.textContent).toBe('85% by 2026-12-20 · sets the date');
    expect(container.querySelector('#parts p.none')?.textContent).toBe('2 more; vantage_read SW-4#parts lists them all.');
    fireEvent.click([...container.querySelectorAll('.item-parts button')].find((b) => b.textContent === 'Detach')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/items/SW-5/links', body: { rel: 'part-of', target: 'SW-4', remove: true } });
  });

  test("a stale reference's update goes to the next card", async () => {
    const sent = wire();
    const went: string[] = [];
    const push = history.pushState.bind(history);
    history.pushState = (s: unknown, t: string, u?: string | URL | null) => {
      went.push(String(u));
      push(s, t, u);
    };
    try {
      const { container } = drawWith(item({ body: { kind: 'insight', lead: { html: 'SW-9 points at an old page.' }, acts: { kind: 'stale', key: 'INS-1', subject: 'SW-9 links docs', api: '/api/v1/insights/INS-1/settle', update: 'Update the link', next: { href: '/w/shop/work/INS-2', at: 1, of: 3 } } } }));
      expect(container.querySelector('.ins-place')?.textContent).toBe('Old link 1 of 3 in this space Next');
      fireEvent.click([...container.querySelectorAll('.ins-acts button')].find((b) => b.textContent === 'Update the link')!);
      await settle();
      expect(sent[0]).toMatchObject({ url: '/api/v1/insights/INS-1/settle', body: { update: true } });
      expect(went).toContain('/w/shop/work/INS-2');
    } finally {
      history.pushState = push;
    }
  });
});

describe("an item's activity", () => {
  const timeline: ItemModel['timeline'] = {
    total: 4,
    older: 2,
    kinds: ['person', 'agent'],
    rows: [
      { kind: 'one', by: 'person', who: 'user@example.com', name: 'You', what: { html: 'noted' }, at: '2026-12-01T10:00:00Z', edited: true, changes: [], text: { html: '<p>Looks right.</p>' }, proof: [], note: { id: 7, text: 'Looks right.' } },
      { kind: 'fold', who: 'vantage on laptop-1', first: '2026-12-01T08:00:00Z', last: '2026-12-01T09:00:00Z', says: 'The agent finished, 1 h 0 min, 2 steps', steps: [{ what: { html: 'claimed it' }, changes: [] }, { what: { html: 'moved it' }, changes: [{ field: 'State', from: 'Open', to: { html: 'Doing' } }] }] },
    ],
  };

  test('filters by writer, folds quiet agent steps, and says how many older events it hides', () => {
    const { container } = drawWith(item({ timeline }));
    expect(container.querySelector('#activity > summary')?.textContent).toBe('Activity4');
    expect(container.querySelectorAll('.tl-list > li')).toHaveLength(2);
    expect(container.querySelector('.tl-fold .tl-what')?.textContent).toBe('The agent finished, 1 h 0 min, 2 steps');
    expect(container.querySelector('.tl-steps small')?.textContent).toBe('State: OpenDoing');
    fireEvent.click([...container.querySelectorAll('.tl-head .seg button')].find((b) => b.textContent === 'Agents')!);
    expect([...container.querySelectorAll('.tl-list > li')].map((li) => li.getAttribute('data-by'))).toEqual(['agent']);
    expect(container.querySelector('.tl-older')?.textContent).toBe('2 older events are hidden.');
  });

  test('a note is added from the box, and the reader edits their own in place', async () => {
    const sent = wire();
    const { container } = drawWith(item({ timeline }));
    const box = container.querySelector('form.item-say')!;
    fireEvent.change(box.querySelector('textarea')!, { target: { value: 'One more thing' } });
    fireEvent.submit(box);
    await settle();
    expect(sent[0]).toMatchObject({ url: `${api}/notes`, method: 'POST', body: { text: 'One more thing' } });
    expect((box.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    const edit = container.querySelector('form.work-note-edit')!;
    expect((edit.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Looks right.');
    fireEvent.change(edit.querySelector('textarea')!, { target: { value: 'Looks right to me.' } });
    fireEvent.submit(edit);
    await settle();
    expect(sent[1]).toMatchObject({ url: `${api}/notes/7`, method: 'PATCH', body: { text: 'Looks right to me.' } });
  });

  test('offers snooze on an open item, and once snoozed says until when and brings it back (VAN-3141)', async () => {
    const sent = wire();
    const open = drawWith(item({ snooze: { choices: ['Later today', 'Tomorrow', 'Next week'] } }));
    expect([...open.container.querySelectorAll('.snooze [role="menuitem"]')].map((b) => b.textContent)).toEqual(['Later today', 'Tomorrow', 'Next week']);
    fireEvent.click(open.getByText('Next week'));
    await settle();
    expect(sent[0]).toMatchObject({ url: `${api}/hold`, method: 'POST', body: { snooze: 'Next week' } });
    open.unmount();
    const snoozed = drawWith(item({ snooze: { choices: ['Tomorrow'], until: 'Mon Dec 14', auto: true } }));
    expect(snoozed.container.querySelector('.snooze')).toBeNull();
    expect(snoozed.getByText(/Snoozed until Mon Dec 14, the day its first part starts/)).toBeTruthy();
    fireEvent.click(snoozed.getByText('Unsnooze'));
    await settle();
    expect(sent[1]).toMatchObject({ url: `${api}/release`, body: { snooze: true } });
    expect(snoozed.refreshed()).toBe(1);
  });
});
