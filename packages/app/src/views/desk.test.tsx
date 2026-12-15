import { withDom } from '../testing/dom.ts';
import { dock } from '../frame/dock-store.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import type { FloorRun } from '../../../hub/src/floor/read.ts';
import type { EntryView, ShippedView } from '../../../hub/src/web/desk-model.ts';
import type { Act, ItemView, StageView } from '../../../hub/src/web/desk-stage-model.ts';
import { NO_WEIGHT } from '../../../hub/src/desk/weight.ts';
import { criteriaOf } from '../../../hub/src/tracking/criteria.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { DeskView } from './desk.tsx';

withDom();

const AT = new Date(Date.now() - 3 * 3_600_000).toISOString();

const row = (id: string, o: Partial<DeskRow> = {}): DeskRow => ({ id, lane: 'answer', form: 'question', key: id.split(':')[1]!, keyHref: `/w/shop/work/${id.split(':')[1]}`, title: `Title of ${id}`, what: 'question', who: { kind: 'person', name: 'bob@example.com' }, where: 'Shop', at: AT, href: `/w/shop/work/${id.split(':')[1]}`, weight: NO_WEIGHT, ...o });

const item = (o: Partial<ItemView> = {}): ItemView => ({ key: 'SW-5', title: 'Cache the prices', state: 'Building', href: '/w/shop/work/SW-5', owner: 'user@example.com', holders: [], excerpt: 'From SHOP-2001.', done: [], history: null, ...o });

const run = (o: Partial<FloorRun> = {}): FloorRun => ({ id: 'run-1', name: 'run one', agent: { id: 'a1', name: 'vantage', host: 'laptop-1', client: 'claude-code' }, person: { id: 'u-1', name: 'A User' }, state: 'working', live: true, item: { key: 'SW-2', title: 'Read through the cache', workspace: 'shop', state: 'doing', class: 'in-progress' }, claimed: true, items: 1, last: null, started: AT, heard: AT, ended: null, stop: null, spend: null, asks: null, summary: null, resumed: false, waits: null, job: null, ...o });

function desk(o: Partial<ViewOf<'desk'>> = {}, stage?: StageView): ViewOf<'desk'> {
  const rows = [row('item:PROP-1', { lane: 'approve', form: 'proposal' }), row('item:SW-1', { asks: 'Should the cache live a week?', weight: { ...NO_WEIGHT, frees: 2, urgency: 'high' } }), row('record:SHOP-3001', { lane: 'decide', form: 'record' })];
  return {
    kind: 'desk',
    desk: { rows, mentioned: [], counts: { all: 3, approve: 1, answer: 1, do: 0, decide: 1, start: 0, check: 0 }, more: 0 },
    tab: 'needs',
    view: 'inbox',
    upkeep: [],
    ahead: [],
    ...(o.tab === 'updates' || o.tab === 'snoozed' ? {} : { open: stage?.row.id ?? 'item:PROP-1' }),
    stage: stage ? { stage, at: 1, of: 3 } : { empty: true, gone: false },
    told: [],
    floor: { working: [run()], stopped: [] },
    shipped: [],
    timeline: [],
    delivered: [],
    reader: 'u-1',
    snoozed: [],
    ...o,
  };
}

/** The panel's own button for one of its parts. */
const partButton = (c: HTMLElement, label: string): HTMLElement => [...c.querySelectorAll<HTMLElement>('.df-parts button')].find((b) => b.textContent?.startsWith(label))!;

const acts = (o: Partial<Acts> = {}): Acts => ({ act: () => undefined, say: () => undefined, refresh: async () => undefined, ...o });

/** Every request the page sends, answered with `answer`. */
function wire(answer: unknown = {}, status = 200): { readonly sent: { url: string; method: string; headers: Record<string, string>; body: unknown }[] } {
  const sent: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { sent };
}

const real = globalThis.fetch;
// The dock is one store for the process: start each test with it closed on no conversation, whatever a file before this one left.
beforeEach(() => {
  dock.show(null);
  dock.close();
  dock.takeHanded();
});
afterEach(() => {
  globalThis.fetch = real;
  history.replaceState(null, '', '/');
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

/** Updates, where the panel's parts show. */
const updates = (o: Partial<ViewOf<'desk'>> = {}): ViewOf<'desk'> => desk({ tab: 'updates', ...o });

describe('the Inbox', () => {
  test('lists the asks by lane beside the open card, the open one marked, with what answering frees', () => {
    const { container } = drawIn(<DeskView view={desk()} />);
    expect([...container.querySelectorAll('.dq-grp')].map((g) => g.getAttribute('aria-label'))).toEqual(['Approve', 'Answer', 'Decide']);
    expect(container.querySelector('.dq-row[aria-current="true"]')?.getAttribute('data-row')).toBe('item:PROP-1');
    expect(container.querySelector('.ib-head h1')?.textContent).toBe('Inbox');
    expect([...container.querySelectorAll('.ib-tabs a')].map((a) => a.textContent)).toEqual(['Needs you3', 'You wait on0', 'Upkeep0', 'Updates0', 'Snoozed0']);
    const sw = container.querySelector('[data-row="item:SW-1"]')!;
    expect(sw.querySelector('.dq-q')?.textContent).toBe('Should the cache live a week?');
    expect(sw.querySelector('.dq-why')?.textContent).toBe('Frees 2High');
    expect(container.querySelector('.inbox')?.getAttribute('data-tab')).toBe('needs');
  });

  test('names an agent that asked and let go as stopped, in red', () => {
    const v = desk({ desk: { rows: [row('item:SW-2', { agent: 'stopped', who: { kind: 'agent', name: 'vantage on laptop-1', live: false } })], mentioned: [], counts: { all: 1, approve: 0, answer: 1, do: 0, decide: 0, start: 0, check: 0 }, more: 0 } });
    const { container } = drawIn(<DeskView view={v} />);
    expect(container.querySelector('.dq-st')?.className).toBe('dq-st t-red');
    expect(container.querySelector('.dq-st')?.textContent).toBe('Stopped');
  });

  test('opens a row in place and keeps the address, and j steps to the next', () => {
    history.replaceState(null, '', '/');
    const { container } = drawIn(<DeskView view={desk()} />);
    fireEvent.click(container.querySelector('[data-row="item:SW-1"] .dq-open')!);
    expect(location.pathname + location.search).toBe('/inbox?open=item%3ASW-1');
    history.replaceState(null, '', '/');
    fireEvent.keyDown(document.body, { key: 'j' });
    expect(location.search).toBe('?open=item%3ASW-1');
  });

  test('keeps upkeep apart in batches, each cleared by one act in one call', async () => {
    const { sent } = wire({ form: 'orphan', done: 7, refused: [] });
    const said: string[] = [];
    let refreshed = 0;
    const upkeep = [{ form: 'orphan' as const, n: 7, title: 'shipped, and nobody closed them', line: 'SW-1, SW-2, SW-3, and 4 more', act: 'Close all 7', result: 'each is reported done', keys: [] }];
    const { container, getByText } = drawIn(
      <ActsContext.Provider value={acts({ say: (t) => void said.push(t), refresh: async () => void refreshed++ })}>
        <DeskView view={desk({ upkeep })} />
      </ActsContext.Provider>,
    );
    expect(container.querySelector('.ib-batch')?.textContent).toBe('7shipped, and nobody closed themSW-1, SW-2, SW-3, and 4 moreClose all 7');
    fireEvent.click(getByText('Close all 7'));
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ url: '/api/v1/desk/upkeep/orphan', method: 'POST' });
    expect(said).toEqual(['7 cleared.']);
    expect(refreshed).toBe(1);
  });

  test('the view switch keeps the pick for the reader, and a row opened from the list alone opens as Focus', async () => {
    const { sent } = wire({});
    const list = drawIn(<DeskView view={desk({ view: 'list' })} />);
    expect(list.container.querySelector('.inbox')?.getAttribute('data-view')).toBe('list');
    expect(list.container.querySelector('[data-row="item:SW-1"] .dq-open')?.getAttribute('href')).toBe('/inbox?view=focus&open=item%3ASW-1');
    fireEvent.click(list.getByRole('button', { name: 'Focus' }));
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/me/prefs', method: 'PUT', body: { 'inbox.view': 'focus' } });
  });

  test('says nothing asks, and keeps what is ahead in sight on one line', () => {
    const v = desk({ desk: { rows: [], mentioned: [], counts: { all: 0, approve: 0, answer: 0, do: 0, decide: 0, start: 0, check: 0 }, more: 0 }, ahead: [{ n: '3', text: 'with agents now', href: '/floor' }, { n: '12 wk', text: 'of open work at your pace', href: '/mine', over: true }] });
    const { container, getAllByText } = drawIn(<DeskView view={v} />);
    expect(getAllByText('Nothing asks you for anything.').length).toBe(1);
    expect(container.querySelector('.sg-empty .sg-ask')?.textContent).toBe('All clear.');
    expect(container.querySelector('.ib-ahead')?.textContent).toBe('Also yours3with agents now12 wkof open work at your pace');
    expect(container.querySelector('.ib-ahead a.over')?.getAttribute('href')).toBe('/mine');
  });

  test('a row that stopped waiting says so', () => {
    const { getByText } = drawIn(<DeskView view={desk({ stage: { empty: true, gone: true } })} />);
    expect(getByText('This no longer waits on you.')).toBeTruthy();
  });
});

describe('the stage', () => {
  const card = { id: 'q1', header: 'Cache life', text: '**Should the cache live a week?**\n\n[Run 4](https://ci.example.com/runs/4) shows the hit rate.', choices: [{ label: 'A day', line: 'Prices stay fresh.', pick: true as const }, { label: 'A week', line: 'The fewest calls.' }], multi: false, api: '/api/v1/items/SW-1/answer' };
  const question: StageView = { ask: 'Can you answer this?', form: 'question', row: row('item:SW-1'), card, by: { kind: 'person', name: 'bob@example.com' }, at: AT, item: item(), note: null, acts: [], end: { where: 'person', line: 'bob@example.com asked this. No agent is on SW-1.' }, closed: [] };
  const choices = (c: HTMLElement): string[] => [...c.querySelectorAll('.iq [role="group"] button')].map((b) => b.textContent ?? '');

  test("draws the question with the chat's question card, sends the choice a number key picks once with its own key, and the next row opens (VAN-3142)", async () => {
    const { sent } = wire({ state: 'done' });
    let refreshed = 0;
    const { container, unmount, client } = drawIn(
      <ActsContext.Provider value={acts({ refresh: async () => void refreshed++ })}>
        <DeskView view={desk({}, question)} />
      </ActsContext.Provider>,
    );
    // The card asks its one question, names the item, and shows the header, the question as its agent wrote it, and each choice with its line, the asker's pick marked.
    expect(container.querySelector('.sg-ask')?.textContent).toBe('Can you answer this?');
    expect(container.querySelector('.sg-lead')?.textContent).toBe('Cache the prices');
    expect(container.querySelector('.iq')?.textContent).toContain('Cache life');
    expect(container.querySelector('.iq strong')?.textContent).toBe('Should the cache live a week?');
    expect(container.querySelector('.iq a')?.getAttribute('href')).toBe('https://ci.example.com/runs/4');
    expect(choices(container)).toEqual(['A day (Recommended)Prices stay fresh.1', 'A weekThe fewest calls.2']);
    // The free answer is always open.
    expect(container.querySelector<HTMLTextAreaElement>('.iq-box textarea')?.placeholder).toBe('Or answer in your own words');
    fireEvent.keyDown(document.body, { key: '2' });
    await act(() => new Promise((r) => setTimeout(r, 260)));
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ url: '/api/v1/items/SW-1/answer', method: 'POST', body: { question: 'q1', option: 'A week' } });
    expect(sent[0]!.headers['idempotency-key']).toBeTruthy();
    expect(location.search).toBe('?open=record%3ASHOP-3001');
    expect(refreshed).toBe(1);
    // The row leaves at once, though the model the page holds still lists it.
    expect(container.querySelector('[data-row="item:SW-1"]')).toBeNull();
    expect(container.querySelector('.ib-tabs a[aria-current] span')?.textContent).toBe('2');
    unmount();
    const again = render(
      <QueryClientProvider client={client}>
        <DeskView view={desk({}, question)} />
      </QueryClientProvider>,
    ).container;
    expect(again.querySelector('[data-row="item:SW-1"]')).toBeNull();
  });

  test('takes words in place of a choice, and several picks on a question that allows them', async () => {
    const { sent } = wire({ state: 'done' });
    const first = drawIn(<DeskView view={desk({}, question)} />);
    const send = (c: HTMLElement): HTMLButtonElement => c.querySelector<HTMLButtonElement>('.iq-box button')!;
    expect(send(first.container).disabled).toBe(true);
    fireEvent.change(first.container.querySelector('.iq-box textarea')!, { target: { value: 'Two days.' } });
    fireEvent.click(send(first.container));
    await settle();
    expect(sent[0]).toMatchObject({ body: { question: 'q1', text: 'Two days.' } });
    first.unmount();
    history.replaceState(null, '', '/');
    const several: StageView = { ...question, card: { ...card, multi: true, choices: [...card.choices, { label: 'A month', line: 'Stale prices.' }] } };
    const { container } = drawIn(<DeskView view={desk({}, several)} />);
    fireEvent.click(container.querySelectorAll('.iq [role="group"] button')[0]!);
    fireEvent.click(container.querySelectorAll('.iq [role="group"] button')[2]!);
    fireEvent.click(send(container));
    await settle();
    expect(sent[1]).toMatchObject({ body: { question: 'q1', options: ['A day', 'A month'] } });
  });

  test('a question with no choices asks in words alone, and an old question with bare labels draws in the same card', () => {
    const words = drawIn(<DeskView view={desk({}, { ...question, card: { ...card, header: 'Question', choices: [] } })} />).container;
    expect(choices(words)).toEqual([]);
    expect(words.querySelector<HTMLTextAreaElement>('.iq-box textarea')?.placeholder).toBe('Your answer');
    const old = drawIn(<DeskView view={desk({}, { ...question, card: { ...card, choices: [{ label: 'Blue', line: '' }, { label: 'Green', line: '' }] } })} />).container;
    expect(choices(old)).toEqual(['Blue1', 'Green2']);
  });

  test('asks for what an act needs, holds the act until it is set, and sends it with the move in one batch (VANR-392)', async () => {
    const triage: Act = { label: 'Triage', key: 'a', icon: 'check', method: 'POST', api: '/api/v1/items/REQ-1/move', body: { to: 'triaged' }, note: 'note', primary: true, needs: { inputs: [{ need: 'label:size', kind: 'label', name: 'size', title: 'Size', type: 'choice', choices: ['small', 'medium', 'large'] }], note: false, elsewhere: [], met: [] } };
    const decline: Act = { label: 'Decline', icon: 'check', method: 'POST', api: '/api/v1/items/REQ-1/move', body: { to: 'declined' }, note: 'note', needsNote: true };
    const moved: StageView = { ask: 'What happens next?', form: 'move', repeat: null, opening: false, row: row('item:REQ-1', { lane: 'decide', form: 'move' }), item: item({ key: 'REQ-1' }), moves: ['triage', 'decline'], acts: [triage, decline], end: { where: 'nobody', line: 'Nobody is on REQ-1.' }, closed: [] };
    const { sent } = wire({ results: [{ status: 'ok', line: 'put' }, { status: 'ok', line: 'moved' }] });
    const { container, getByRole } = drawIn(<DeskView view={desk({}, moved)} />);
    // Each verdict says where it leads; the one that needs a value opens its form when pressed, and nothing is sent yet.
    expect(container.querySelector('.sg-needs')).toBeNull();
    fireEvent.click(getByRole('button', { name: /^Triage/ }));
    expect(sent).toHaveLength(0);
    expect(container.querySelector('.sg-needs legend')?.textContent).toBe('What it needs first');
    expect([...container.querySelectorAll('.sg-pick ~ .sg-wait li, .sg-wait li')].map((li) => li.textContent)).toContain('Triage needs Size first.');
    const button = () => container.querySelector<HTMLButtonElement>('.sg-confirm .btn.primary')!;
    expect(button().disabled).toBe(true);
    fireEvent.change(container.querySelector('.sg-needs select')!, { target: { value: 'medium' } });
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ url: '/api/v1/items/batch', method: 'POST' });
    const actions = (sent[0]!.body as { actions: Record<string, unknown>[] }).actions;
    expect(actions.map((a) => [a['verb'], a['item']])).toEqual([['put', 'REQ-1'], ['move', 'REQ-1']]);
    expect(actions[0]!['labels']).toEqual({ size: 'medium' });
    expect(actions[1]!['to']).toBe('triaged');
  });

  test("an agent's suggestion is filled in with why, and its act sends it in one press (VANR-391)", async () => {
    const dup: Act = { label: 'Duplicate', key: 'a', icon: 'check', method: 'POST', api: '/api/v1/items/REQ-2/move', body: { to: 'duplicate' }, note: 'note', primary: true, needs: { inputs: [{ need: 'link:duplicates', kind: 'link', rel: 'duplicates', title: 'A duplicates link, by key', suggested: { value: 'REQ-1', why: 'Both ask for the same daily feed.' } }], note: false, elsewhere: [], met: [], suggestion: { by: 'the triage agent' } } };
    const moved: StageView = { ask: 'What happens next?', form: 'move', repeat: null, opening: false, row: row('item:REQ-2', { lane: 'decide', form: 'move' }), item: item({ key: 'REQ-2' }), moves: ['duplicate'], acts: [dup], end: { where: 'nobody', line: 'Nobody is on REQ-2.' }, closed: [] };
    const { sent } = wire({ results: [{ status: 'ok', line: 'linked' }, { status: 'ok', line: 'moved' }] });
    const { container, getByRole } = drawIn(<DeskView view={desk({}, moved)} />);
    expect(container.querySelector('.sg-sug')?.textContent).toBe('the triage agent filled these in. Change any of them, or send it as it is.');
    fireEvent.click(getByRole('button', { name: /^Duplicate/ }));
    expect((container.querySelector('.sg-needs input') as HTMLInputElement).value).toBe('REQ-1');
    expect(container.querySelector('.sg-nwhy')?.textContent).toBe('Both ask for the same daily feed.');
    fireEvent.click(container.querySelector('.sg-confirm .btn.primary')!);
    await settle();
    expect(JSON.stringify(sent[0]!.body)).toContain('REQ-1');
  });

  test("an agent's pick for a decision starts the note with its analysis, and one press makes it (VAN-3134)", async () => {
    const accept: Act = { label: 'Accept', key: 'a', icon: 'check', method: 'POST', api: '/api/v1/items/REQ-1/move', body: { to: 'accepted' }, note: 'note', primary: true, needs: { inputs: [], note: true, elsewhere: [], met: [], suggestion: { by: 'the triage agent', note: 'It widens SHOP-4, the price display.' } } };
    const moved: StageView = { ask: 'What happens next?', form: 'move', repeat: null, opening: false, row: row('item:REQ-1', { lane: 'decide', form: 'move' }), item: item({ key: 'REQ-1' }), moves: ['accept'], acts: [accept], end: { where: 'nobody', line: 'Nobody is on REQ-1.' }, closed: [] };
    const { sent } = wire({ results: [{ status: 'ok', line: 'moved' }] });
    const { container, getByRole } = drawIn(<DeskView view={desk({}, moved)} />);
    expect(container.querySelector('.sg-sug')?.textContent).toBe('the triage agent picks Accept. Its reasons are in the note.');
    expect((container.querySelector('.sg-note textarea') as HTMLTextAreaElement).value).toBe('It widens SHOP-4, the price display.');
    fireEvent.click(getByRole('button', { name: /^Accept/ }));
    await settle();
    expect(JSON.stringify(sent[0]!.body)).toContain('It widens SHOP-4, the price display.');
  });

  test('an act that waits on its page is a line, never a button, and the card leads with the step that meets the wait (VANW-1492)', () => {
    const answered = { need: 'answered', words: 'every unknown it waits on answered or dropped', short: 'its unknowns answered', fix: 'Answer what it waits on', section: 'unknowns' };
    const approve: Act = { label: 'Approve', key: 'a', icon: 'check', method: 'POST', api: '/api/v1/items/SB-1/move', body: { to: 'ready' }, note: 'note', primary: true, result: 'to Ready', needs: { inputs: [], note: false, elsewhere: [answered], met: ['size'] } };
    const decline: Act = { label: 'Decline', key: 'd', icon: 'close', method: 'POST', api: '/api/v1/items/SB-1/move', body: { to: 'declined' }, note: 'note', result: 'to Declined' };
    const moved: StageView = { ask: 'Approve it?', form: 'move', repeat: null, opening: false, row: row('item:SB-1', { lane: 'approve', form: 'move' }), item: item({ key: 'SB-1' }), moves: ['approve'], acts: [approve, decline], end: { where: 'nobody', line: 'Nobody is on SB-1.' }, closed: [], step: 'Shape it with Sprout' };
    const { container, queryByRole, getByRole } = drawIn(<DeskView view={desk({}, moved)} />);
    expect(container.querySelector('.sg-ask')?.textContent).toBe('Before you approve: answer what it waits on');
    // The fix leads: Sprout's step first, then the part of the page that meets it.
    const fix = getByRole('group', { name: 'What it needs first' });
    expect([...fix.querySelectorAll('.sg-vl')].map((e) => e.textContent)).toEqual(['Shape it with Sprout', 'Answer what it waits on']);
    expect(fix.querySelector('a')?.getAttribute('href')).toMatch(/#unknowns$/);
    // Approve is a line of what it needs and has; Decline stays a button.
    expect(queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(getByRole('button', { name: /^Decline/ })).toBeTruthy();
    expect(container.querySelector('.sg-then li')?.textContent).toBe('Then: Approve to Readyits unknowns answeredsize');
    // Sprout's step is not offered twice.
    expect(container.querySelectorAll('.sg-foot button[title]').length).toBe(0);
  });

  test('a refusal shows on the card and the answer may be sent again', async () => {
    wire({ error: 'The item moved.' }, 409);
    const { container } = drawIn(<DeskView view={desk({}, question)} />);
    fireEvent.change(container.querySelector('.iq-box textarea')!, { target: { value: 'Yes.' } });
    fireEvent.click(container.querySelector('.iq-box button')!);
    await settle();
    expect(container.querySelector('.iq .work-error')?.textContent).toBe('The item moved.');
    expect(container.querySelector<HTMLButtonElement>('.iq-box button')!.disabled).toBe(false);
  });

  test('a proposal keeps the ticked parts, and its act says how many', async () => {
    const { sent } = wire({});
    const accept: Act = { label: 'Approve', key: 'a', icon: 'check', method: 'POST', api: '/api/v1/items/PROP-1/move', body: { to: 'accepted' }, ticks: 'accept', primary: true };
    const s: StageView = { ask: 'Approve this plan change?', form: 'proposal', row: row('item:PROP-1', { lane: 'approve', form: 'proposal' }), reason: 'Too large.', evidence: [], cards: [{ id: 'c1', kind: 'new', title: 'Warm the cache' }, { id: 'c2', kind: 'new', title: 'Expire the cache' }], stale: [], item: item({ key: 'PROP-1' }), acts: [accept], end: { where: 'nobody', line: 'Nobody is on PROP-1.' }, closed: [] };
    const { container, getByText } = drawIn(<DeskView view={desk({}, s)} />);
    expect(getByText('Approve all 2 parts')).toBeTruthy();
    fireEvent.click(container.querySelector('input[aria-label="Keep change c2"]')!);
    expect(getByText('Approve 1 of 2')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'a' });
    await settle();
    expect(sent[0]?.body).toEqual({ to: 'accepted', accept: ['c1'] });
  });

  test('a check asks its one question, shows what done means, and folds its proof', () => {
    const done = criteriaOf('## Done when\n\n- The cache warms on deploy.\n- Pages load in under a **second**.\n', [{ text: 'The cache warms on deploy.', evidence: { commit: 'abc1234' }, at: '2026-11-27T08:00:00Z' }]);
    const s: StageView = { ask: 'It shipped, and nobody marked it. Is it done?', form: 'check', row: row('check:SW-5', { lane: 'check', form: 'orphan', title: 'Cache the prices' }), item: item({ done }), run: { summary: 'The cache is in.', proof: ['commit abc1234', 'https://ci.example/runs/88'] }, proof: ['commit abc1234'], acts: [], end: { where: 'nobody', line: 'Nobody is on SW-5.' }, closed: [] };
    const { container, getByText } = drawIn(<DeskView view={desk({}, s)} />);
    expect(getByText('It shipped, and nobody marked it. Is it done?')).toBeTruthy();
    expect(container.querySelector('.sg-card h3')?.textContent).toBe('Done when 1 of 2 met');
    expect([...container.querySelectorAll('.crit')].map((c) => c.querySelector('.crit-ev')?.textContent)).toEqual(['commit abc1234, 2026-11-27', 'open']);
    expect(container.querySelector('.sg-how summary')?.textContent).toBe('Proof2 links');
    expect(container.querySelector('a[href="https://ci.example/runs/88"]')).toBeTruthy();
  });

  test('a check with no proof says so, and each act says where it leaves the item (VANR-392)', () => {
    const pass: Act = { label: 'Pass', key: 'a', icon: 'check', method: 'POST', api: '/api/v1/items/SB-3/move', body: { to: 'shipping' }, note: 'note', primary: true, outcome: { reach: 'nobody', before: 'SB-3 goes to Shipping. Its release moves it on, on proof: nothing more comes to you.', after: 'Kept.' } };
    const fail: Act = { label: 'Fail', key: 'd', icon: 'left', method: 'POST', api: '/api/v1/items/SB-3/move', body: { to: 'building' }, note: 'note', outcome: { reach: 'queue', before: 'SB-3 goes to Building. It comes back to you at Verifying, to pass.', after: 'Kept.' } };
    const s: StageView = { ask: 'It shipped, and nobody marked it. Is it done?', form: 'check', row: row('check:SB-3', { lane: 'check', form: 'unproven', title: 'Settle the pile' }), item: item({ key: 'SB-3' }), run: null, proof: [], acts: [pass, fail], end: { where: 'nobody', line: 'Nobody is on SB-3.' }, closed: [] };
    const { container } = drawIn(<DeskView view={desk({}, s)} />);
    expect(container.textContent).toContain('No proof: no commit, check, or file names this work.');
    expect(container.textContent).toContain('SB-3 goes to Shipping.');
    expect(container.textContent).toContain('SB-3 goes to Building.');
  });

  test('says how the item got here: its run, steps, time, and spend', () => {
    const history = { id: 'run-1', name: 'run one', steps: 4, ms: 600_000, spend: { amount: 1.25, currency: 'USD' }, events: [{ key: 'SW-2', what: 'claimed it', at: AT }] };
    const s: StageView = { ...question, item: item({ history }) };
    const { container } = drawIn(<DeskView view={desk({}, s)} />);
    const how = [...container.querySelectorAll('.sg-how summary')].find((x) => x.textContent?.startsWith('How it got here'))!;
    expect(how.textContent).toContain('How it got here4 steps');
    expect(how.textContent).toContain('$1.25 spent');
    expect(container.querySelector('a[href="/runs/run-1"]')?.textContent).toBe('Open run one');
  });
});

describe('a card says who is on the other end and what each act will cause (VAN-5039)', () => {
  const outcome = { reach: 'nobody' as const, before: 'Your answer is kept on SW-1. No agent will read it: none is set to pick this up.', after: 'Kept on SW-1. No agent reads it until one picks it up.' };
  const stopped: StageView = {
    ask: 'Can you answer this?',
    form: 'question',
    row: row('item:SW-1'),
    card: { id: 'q1', header: 'Question', text: '**Approve the apply?**', choices: [], multi: false, api: '/api/v1/items/SW-1/answer', outcome },
    by: { kind: 'agent', name: 'vantage on laptop-1', live: false },
    at: AT,
    item: item(),
    note: { at: AT, prose: { html: '<p>The token is made.</p>' }, lead: 'The token is made.' },
    acts: [],
    end: { where: 'stopped', line: 'vantage on laptop-1 asked this, then stopped working on SW-1.' },
    closed: [{ label: 'approve', why: 'you submitted the work on SW-1, and nobody approves their own submission here' }],
  };

  test('says who asked and where that work is, what each act causes, why a move is closed, and folds the rest', () => {
    const { container, getByRole } = drawIn(<DeskView view={desk({}, stopped)} />);
    expect(container.querySelector('.sg-end')?.textContent).toBe('vantage on laptop-1 asked this, then stopped working on SW-1.');
    // The old fixed words are gone: nothing claims work happens when it does not.
    expect(container.textContent).not.toContain('Nothing works on it until you answer');
    expect(container.querySelector('.iq-said')?.textContent).toBe(`This box is your answer. ${outcome.before}`);
    const fx = [...container.querySelectorAll('.sg-fx li')].map((li) => li.textContent);
    expect(fx[0]).toContain('Asking moves nothing and wakes nothing.');
    expect(fx[1]).toBe('ApproveNot open to you: you submitted the work on SW-1, and nobody approves their own submission here.');
    expect(getByRole('button', { name: 'Ask Sprout' })).toBeTruthy();
    // The last note and the item fold, each behind one line that says what is inside.
    const folds = [...container.querySelectorAll('details.sg-how')];
    expect(folds.map((d) => d.querySelector('summary b')?.textContent)).toEqual(['Its last note', 'What it asks about', 'What each answer does']);
    expect(folds.every((d) => !(d as HTMLDetailsElement).open)).toBe(true);
    expect(folds[0]!.querySelector('.sg-sum')?.textContent).toBe('The token is made.');
  });

  test('after an act, the Inbox says what it did', async () => {
    wire({ state: 'done' });
    const { container, getByRole } = drawIn(<DeskView view={desk({}, stopped)} />);
    fireEvent.change(container.querySelector('.iq-box textarea')!, { target: { value: 'Yes, apply it.' } });
    fireEvent.click(getByRole('button', { name: 'Send' }));
    await settle();
    expect(container.querySelector('.sg-said-line')?.textContent).toContain(`Answered in your words. ${outcome.after}`);
  });

  test("Ask hands the item to the dock's open conversation as a mention, keeps the Inbox, and makes no conversation (VAN-5042 point 7)", async () => {
    const { sent } = wire({});
    const { getByRole } = drawIn(<DeskView view={desk({}, stopped)} />);
    fireEvent.click(getByRole('button', { name: 'Ask Sprout' }));
    await settle();
    expect(sent).toHaveLength(0);
    expect(location.pathname).toBe('/');
    expect(dock.get()).toMatchObject({ open: true, conversation: null });
    expect(dock.takeHanded()).toEqual(['@SW-1']);
    dock.close();
  });
  test("a card on a step whose work is a person's offers that step's Sprout button in place of Ask (VAN-5043)", async () => {
    const { sent } = wire({ id: 'cnv_2', title: 'About SW-1', state: 'done', model: 'm', mode: 'default', updatedAt: AT });
    const { getByRole, queryByRole, container } = drawIn(<DeskView view={desk({}, { ...stopped, step: 'Shape it with Sprout' })} />);
    expect(queryByRole('button', { name: 'Ask Sprout' })).toBeNull();
    expect([...container.querySelectorAll('.sg-fx li b')].map((b) => b.textContent)).toContain('Shape it with Sprout');
    fireEvent.click(getByRole('button', { name: 'Shape it with Sprout' }));
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/sprout/conversations', method: 'POST', body: { about: { item: 'SW-1', step: true } } });
    expect(dock.get()).toMatchObject({ open: true, conversation: 'cnv_2' });
    dock.close();
  });
});

describe('Updates', () => {
  test('stops a run from its card and reads the page again', async () => {
    const { sent } = wire({});
    let refreshed = 0;
    const { getByText } = drawIn(
      <ActsContext.Provider value={acts({ refresh: async () => void refreshed++ })}>
        <DeskView view={updates()} />
      </ActsContext.Provider>,
    );
    expect(getByText('vantage · laptop-1')).toBeTruthy();
    fireEvent.click(getByText('Stop'));
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/runs/run-1/stop', method: 'POST' });
    expect(getByText('Stopped.')).toBeTruthy();
    expect(refreshed).toBe(1);
  });

  test('the panel has four parts, and Shipped shows each title, its pictures, each line with its evidence, and the live thing, with nothing that waits on the reader (VANR-396, VANR-395)', () => {
    const shipped: ShippedView = { key: 'SB-4', title: 'Settle the pile', href: '/w/shop/work/SB-4', state: 'Releasing', at: AT, space: { slug: 'shop', name: 'Shop' }, pictures: [{ name: 'pile.png', src: '/api/v1/items/SB-4/files/f1' }], lines: [{ n: 1, text: 'The pile settles in a second.', evidence: 'check bun test: 4 pass' }, { n: 2, text: '(picture) The board shows the pile.', evidence: 'picture pile.png', picture: { name: 'pile.png', src: '/api/v1/items/SB-4/files/f1' } }], live: 'https://shop.example.com/board' };
    const { container, getByRole } = drawIn(<DeskView view={updates({ floor: { working: [], stopped: [] }, shipped: [shipped] })} />);
    expect([...container.querySelectorAll('.df-parts button')].map((b) => b.querySelector('.seg-l')?.textContent ?? b.textContent)).toEqual(['Shipped', 'Working now', 'Delivered', 'Timeline']);
    expect(getByRole('link', { name: 'Settle the pile' }).getAttribute('href')).toBe('/w/shop/work/SB-4');
    expect(container.querySelector('.dj-pics img')?.getAttribute('src')).toBe('/api/v1/items/SB-4/files/f1');
    expect(getByRole('link', { name: 'Open the live thing' }).getAttribute('href')).toBe('https://shop.example.com/board');
    expect(container.querySelector('.dj-lines summary')?.textContent).toBe('Done when · 2 of 2 met');
    expect([...container.querySelectorAll('.dj-lines .crit-ev')].map((x) => x.textContent)).toEqual(['check bun test: 4 pass', 'picture pile.png']);
    expect(container.querySelector('.dj-lines .crit-pic img')?.getAttribute('alt')).toBe('pile.png');
    // Nothing waits on the reader: the one button opens a say on what is wrong, only when they want one.
    expect([...container.querySelectorAll('#desk-side .dj-run button')].map((b) => b.textContent)).toEqual(['Something is wrong']);
  });

  test('the timeline lists what jobs did, each move with Undo, and a run opens in one click; Ask hands it to Sprout', async () => {
    const { sent } = wire({ id: 'cnv_2', title: 'About a run of day-brief', state: 'done', model: 'm', mode: 'default', updatedAt: AT });
    const timeline: EntryView[] = [
      { id: 'rr1', at: AT, kind: 'job', who: { id: 'job:day-brief', label: 'day-brief', kind: 'job' }, space: null, text: 'day-brief made 2 moves', href: '/?part=delivered&run=r1', ask: 'r1', run: { state: 'done', made: '2 moves' }, fresh: true },
      { id: 'ax1', at: AT, kind: 'job', who: { id: 'job:day-brief', label: 'day-brief', kind: 'job' }, space: null, text: 'Moved Salary notes', href: '/w/me/salary-notes', act: { id: 'x1', undo: true } },
    ];
    const { container, getByRole, getByText } = drawIn(<DeskView view={updates({ floor: { working: [], stopped: [] }, timeline })} />);
    fireEvent.click(partButton(container, 'Timeline'));
    expect(getByRole('link', { name: 'day-brief made 2 moves' }).getAttribute('href')).toBe('/?part=delivered&run=r1');
    expect(getByText('Mark seen')).toBeTruthy();
    fireEvent.click(getByText('Undo'));
    await settle();
    expect(sent[0]?.url).toBe('/api/v1/desk/acts/x1/undo');
    fireEvent.click(getByRole('button', { name: 'Ask Sprout' }));
    await settle();
    expect(sent).toHaveLength(1);
    expect(dock.takeHanded()).toEqual(['@runs/r1']);
    dock.close();
  });

  test('the timeline filters by who did it, what kind, and which space', () => {
    const e = (id: string, who: EntryView['who'], kind: EntryView['kind'], space: string): EntryView => ({ id, at: AT, kind, who, space: { slug: space, name: space }, text: id, href: null });
    const you = { id: 'you', label: 'You', kind: 'you' as const };
    const agent = { id: 'agent:a1', label: 'runner on box-1', kind: 'agent' as const };
    const timeline = [e('moved SW-1', you, 'move', 'shop'), e('changed SW-2', agent, 'change', 'shop'), e('moved SB-1', agent, 'move', 'lab')];
    const { container, getByRole, getByLabelText } = drawIn(<DeskView view={updates({ floor: { working: [], stopped: [] }, timeline })} />);
    fireEvent.click(partButton(container, 'Timeline'));
    const shown = () => [...container.querySelectorAll('#desk-side .dj-act .dj-top span:first-child')].map((x) => x.textContent);
    expect(shown()).toEqual(['moved SW-1', 'changed SW-2', 'moved SB-1']);
    fireEvent.change(getByLabelText('Who did it'), { target: { value: 'agent:a1' } });
    expect(shown()).toEqual(['changed SW-2', 'moved SB-1']);
    fireEvent.change(getByLabelText('What kind'), { target: { value: 'move' } });
    expect(shown()).toEqual(['moved SB-1']);
    fireEvent.change(getByLabelText('Which space'), { target: { value: 'shop' } });
    expect(container.textContent).toContain('Nothing matches these filters.');
  });
});

describe('snooze (VAN-3141)', () => {
  const question: StageView = { ask: 'Can you answer this?', form: 'question', row: row('item:SW-1'), card: { id: 'q1', header: 'Question', text: 'Should the cache live a week?', choices: [], multi: false, api: '/api/v1/items/SW-1/answer' }, by: { kind: 'person', name: 'bob@example.com' }, at: AT, item: item(), note: null, acts: [], end: { where: 'person', line: 'bob@example.com asked this.' }, closed: [] };

  test("the stage offers the item's space's choices and a picked day, and sends the one taken as a hold", async () => {
    const { sent } = wire({ status: 'done' });
    const draw = () =>
      drawIn(
        <ActsContext.Provider value={acts()}>
          <DeskView view={desk({ stage: { stage: question, at: 1, of: 3, snooze: ['Later today', 'Tomorrow', 'After the release'] } }, question)} />
        </ActsContext.Provider>,
      );
    const first = draw();
    expect([...first.container.querySelectorAll('.snooze [role="menuitem"]')].map((b) => b.textContent)).toEqual(['Later today', 'Tomorrow', 'After the release']);
    fireEvent.click(first.getByText('After the release'));
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/items/SW-1/hold', method: 'POST', body: { snooze: 'After the release' } });
    // The snoozed row leaves the Desk at once.
    expect(first.container.querySelector('[data-row="item:SW-1"]')).toBeNull();
    first.unmount();
    const { container } = draw();
    fireEvent.input(container.querySelector('.snooze-day input')!, { target: { value: '2026-12-20' } });
    fireEvent.submit(container.querySelector('.snooze-day')!);
    await settle();
    expect(sent[1]).toMatchObject({ url: '/api/v1/items/SW-1/hold', body: { snooze: '2026-12-20' } });
  });

  test('a row about something other than one item offers no snooze', () => {
    const { container } = drawIn(<DeskView view={desk({}, question)} />);
    expect(container.querySelector('.snooze')).toBeNull();
  });

  test('lists what is snoozed with when each comes back, says which snoozed itself, and brings one back', async () => {
    const { sent } = wire({ status: 'done' });
    const snoozed = [
      { key: 'ST-2', title: 'Call the bank', href: '/w/shop/work/ST-2', until: 'Thu Dec 10, 9:00 AM', auto: false },
      { key: 'SR-1', title: 'Open the shop', href: '/w/shop/work/SR-1', until: 'Mon Dec 14', auto: true },
    ];
    const { container } = drawIn(
      <ActsContext.Provider value={acts()}>
        <DeskView view={desk({ tab: 'snoozed', snoozed })} />
      </ActsContext.Provider>,
    );
    const list = container.querySelector('.dq-snoozed')!;
    expect(container.querySelector('.ib-tabs a[aria-current]')?.textContent).toBe('Snoozed2');
    expect([...list.querySelectorAll('.dq-told-w')].map((w) => w.textContent)).toEqual(['Until Thu Dec 10, 9:00 AM', 'Until Mon Dec 14, the day its first part starts']);
    fireEvent.click(list.querySelector('button')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/items/ST-2/release', method: 'POST', body: { snooze: true } });
  });

  test('lists nothing when nothing is snoozed', () => {
    const { container } = drawIn(<DeskView view={desk({ tab: 'snoozed' })} />);
    expect(container.querySelector('.dq-snoozed')).toBeNull();
    expect(container.querySelector('.ib-list .dq-none')?.textContent).toBe('Nothing snoozed.');
  });
});
