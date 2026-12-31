import { withDom } from '../testing/dom.ts';
import { dock } from '../frame/dock-store.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import type { FloorRun } from '../../../hub/src/floor/read.ts';
import type { Act, ItemView, StageView } from '../../../hub/src/web/desk-stage-model.ts';
import { NO_WEIGHT } from '../../../hub/src/desk/weight.ts';
import { drawIn } from '../testing/frame.tsx';
import { LIVE_EVENTS } from '../testing/wire.ts';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { DeskView } from './desk.tsx';
import { CARD_HEADER } from '../../../hub/src/web/app-paths.ts';

withDom();

const AT = new Date(Date.now() - 3 * 3_600_000).toISOString();

const row = (id: string, o: Partial<DeskRow> = {}): DeskRow => ({ id, lane: 'answer', form: 'question', key: id.split(':')[1]!, keyHref: `/w/shop/work/${id.split(':')[1]}`, title: `Title of ${id}`, what: 'question', who: { kind: 'person', name: 'bob@example.com' }, where: 'Shop', at: AT, href: `/w/shop/work/${id.split(':')[1]}`, weight: NO_WEIGHT, ...o });

const item = (o: Partial<ItemView> = {}): ItemView => ({ key: 'SW-5', title: 'Cache the prices', state: 'Building', href: '/w/shop/work/SW-5', owner: 'user@example.com', holders: [], excerpt: 'From SHOP-2001.', done: [], history: null, ...o });

const run = (o: Partial<FloorRun> = {}): FloorRun => ({ id: 'run-1', name: 'run one', agent: { id: 'a1', name: 'vantage', host: 'laptop-1', client: 'claude-code', shown: { label: 'x' } }, person: { id: 'u-1', name: 'A User' }, state: 'working', live: true, item: { key: 'SW-2', title: 'Read through the cache', workspace: 'shop', state: 'doing', class: 'in-progress' }, claimed: true, items: 1, last: null, started: AT, heard: AT, ended: null, stop: null, spend: null, asks: null, summary: null, resumed: false, waits: null, job: null, left: [], ...o });

function desk(o: Partial<ViewOf<'desk'>> = {}, stage?: StageView): ViewOf<'desk'> {
  const rows = [row('item:PROP-1', { lane: 'approve', form: 'proposal' }), row('item:SW-1', { asks: 'Should the cache live a week?', weight: { ...NO_WEIGHT, frees: 2, urgency: 'high' } }), row('record:SHOP-3001', { lane: 'decide', form: 'record' })];
  return {
    kind: 'desk',
    desk: { rows, mentioned: [], counts: { all: 3, approve: 1, answer: 1, do: 0, decide: 1, start: 0, check: 0 }, more: 0 },
    tab: 'needs',
    view: 'inbox',
    upkeep: [],
    work: { n: 12, href: '/orchestrate?tab=work' },
    ...(o.tab === 'updates' || o.tab === 'snoozed' ? {} : { open: stage?.row.id ?? 'item:PROP-1' }),
    stage: stage ? { stage, at: 1, of: 3 } : { empty: true, gone: false },
    told: [],
    floor: { working: [run()], stopped: [] },
    shipped: [],
    timeline: [],
    delivered: [],
    reader: 'u-1',
    snoozed: [],
    requests: { n: 0 },
    ...o,
  };
}

const acts = (o: Partial<Acts> = {}): Acts => ({ act: () => undefined, create: () => undefined, say: () => undefined, refresh: async () => undefined, ...o });

/** Every request the page sends, answered with `answer`; the card read ahead of the reader is apart, answered by `card` with the address asked for, or never. */
function wire(answer: unknown = {}, status = 200, card?: (open: string) => unknown): { readonly sent: { url: string; method: string; headers: Record<string, string>; body: unknown }[] } {
  const sent: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    if ((init.headers as Record<string, string> | undefined)?.[CARD_HEADER]) return card ? new Response(JSON.stringify(card(new URL(url, 'http://hub.test').searchParams.get('open')!))) : new Promise<Response>(() => undefined);
    if (!url.startsWith(LIVE_EVENTS)) sent.push({ url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined });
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

  test('keeps upkeep apart in batches, each key opening its own card, each batch cleared by one act in one call', async () => {
    const { sent } = wire({ form: 'orphan', done: 7, refused: [] });
    const said: string[] = [];
    let refreshed = 0;
    const keys = ['SW-1', 'SW-2', 'SW-3', 'SW-4', 'SW-5', 'SW-6', 'SW-7'];
    const upkeep = [{ form: 'orphan' as const, n: 7, title: 'shipped, and nobody closed them', line: 'SW-1, SW-2, SW-3, and 4 more', act: 'Close all 7', result: 'each is reported done', keys, cards: keys.map((key) => ({ key, open: `check:${key}` })) }];
    const { container, getByText } = drawIn(
      <ActsContext.Provider value={acts({ say: (t) => void said.push(t), refresh: async () => void refreshed++ })}>
        <DeskView view={desk({ upkeep, tab: 'upkeep' })} />
      </ActsContext.Provider>,
    );
    expect(container.querySelector('.ib-batch')?.textContent).toBe('7shipped, and nobody closed themSW-1, SW-2, SW-3, and 4 moreClose all 7');
    expect([...container.querySelectorAll('.ib-bl a')].map((x) => x.getAttribute('href'))).toEqual(['/inbox?tab=upkeep&open=check%3ASW-1', '/inbox?tab=upkeep&open=check%3ASW-2', '/inbox?tab=upkeep&open=check%3ASW-3']);
    fireEvent.click(getByText('Close all 7'));
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ url: '/api/v1/desk/upkeep/orphan', method: 'POST' });
    expect(said).toEqual(['7 cleared.']);
    expect(refreshed).toBe(1);
  });

});

describe('the stage', () => {
  const card = { id: 'q1', header: 'Cache life', text: '**Should the cache live a week?**\n\n[Run 4](https://ci.example.com/runs/4) shows the hit rate.', choices: [{ label: 'A day', line: 'Prices stay fresh.', pick: true as const }, { label: 'A week', line: 'The fewest calls.' }], multi: false, api: '/api/v1/items/SW-1/answer' };
  const question: StageView = { ask: 'Can you answer this?', form: 'question', row: row('item:SW-1'), card, by: { kind: 'person', name: 'bob@example.com' }, at: AT, item: item(), note: null, acts: [], end: { where: 'person', line: 'bob@example.com asked this. No agent is on SW-1.' }, closed: [] };
  const choices = (c: HTMLElement): string[] => [...c.querySelectorAll('.iq [role="group"] button')].map((b) => b.textContent ?? '');

  test('a stack answers each item with its own question, and the act for all sends only the ones not answered yet', async () => {
    const { sent } = wire({ state: 'done' });
    const labels = ['Try it again', 'Let it go'];
    const rows = ['SW-1', 'SW-2', 'SW-3'].map((k) => row(`item:${k}`, { head: 'Try again, or let it go?', labels }));
    const id = `stack:${['Try again, or let it go?', ...labels].join('|')}`;
    const stack = { id, lane: 'answer' as const, who: { kind: 'hub' as const }, ask: 'Try these again, or let them go?', said: 'stopped starting them.', choices: [{ label: 'Try it again', each: 'Try again', all: { label: 'Try all 3 again', result: 'each starts' } }, { label: 'Let it go', each: 'Let it go', all: { label: 'Let all 3 go', result: 'each stays open' } }], items: rows.map((r) => ({ row: r.id, key: r.key, title: r.title, href: r.href, question: `q-${r.key}` })) };
    const { container, getByText, getAllByText } = drawIn(<DeskView view={desk({ desk: { rows, mentioned: [], counts: { all: 3, approve: 0, answer: 3, do: 0, decide: 0, start: 0, check: 0 }, more: 0 }, open: id, stage: { stack, at: 1, to: 3, of: 3, snooze: [] } })} />);
    // Three asks are one row, and the lane still counts three.
    expect([container.querySelectorAll('.dq-row').length, container.querySelector('.dq-gc')?.textContent]).toEqual([1, '3']);
    fireEvent.click(getAllByText('Let it go')[1]!);
    await settle();
    fireEvent.click(getByText('Try again, for the 2 left'));
    await settle();
    await settle();
    expect(sent.filter((x) => x.method === 'POST').map((x) => [x.url, x.body])).toEqual([
      ['/api/v1/items/SW-2/answer', { question: 'q-SW-2', option: 'Let it go' }],
      ['/api/v1/items/SW-1/answer', { question: 'q-SW-1', option: 'Try it again' }],
      ['/api/v1/items/SW-3/answer', { question: 'q-SW-3', option: 'Try it again' }],
    ]);
  });

  test('a set files its new work once, sends every ticked pick to its own request, and leaves the one taken out in the list', async () => {
    const { sent } = wire({ results: [{ status: 'ok', key: 'SW-9', line: 'done' }] });
    const set = { id: 's1', need: 'People cannot see a price before they open a product.', work: 'new:shop/work', title: 'Show prices in the list' };
    const rows = ['REQ-1', 'REQ-2', 'REQ-3'].map((k) => row(`item:${k}`, { lane: 'decide', form: 'move', set }));
    const acts = (key: string): Act[] => [
      { label: 'Accept', icon: 'check', method: 'POST', api: `/api/v1/items/${key}/move`, body: { to: 'accepted' }, note: 'note', primary: true, needs: { inputs: [{ need: 'work', kind: 'work', title: 'The work it becomes', kinds: [{ value: 'shop/work', name: 'Shop work' }] }], note: false, elsewhere: [], met: [], suggestion: { by: 'Triage', note: `Yes to ${key}.` } } },
      { label: 'Decline', icon: 'check', method: 'POST', api: `/api/v1/items/${key}/move`, body: { to: 'declined' }, note: 'note', needsNote: true },
    ];
    const stack = { id: 'set:decide:s1', lane: 'decide' as const, who: { kind: 'agent' as const, name: 'Triage', live: false }, need: set.need, work: { value: set.work, title: set.title }, kinds: [{ value: 'shop/work', name: 'Shop work' }], items: rows.map((r) => ({ row: r.id, key: r.key, title: r.title, href: r.href, asker: 'bob@example.com', acts: acts(r.key) })) };
    const { container, getByLabelText, getByRole } = drawIn(<DeskView view={desk({ desk: { rows, mentioned: [], counts: { all: 3, approve: 0, answer: 0, do: 0, decide: 3, start: 0, check: 0 }, more: 0 }, open: stack.id, stage: { stack, at: 1, to: 3, of: 3, snooze: [] } })} />);
    expect([container.querySelectorAll('.dq-row').length, container.querySelector('.dq-cnt')?.textContent]).toEqual([1, '3 requests']);
    fireEvent.click(getByLabelText('Send REQ-3 with the set'));
    // Another pick drops the note that argued for the agent's own, and waits for words of the reader's.
    fireEvent.change(getByLabelText('The pick for REQ-2'), { target: { value: 'Decline' } });
    const go = () => getByRole('button', { name: /^Send 2 of 3/ }) as HTMLButtonElement;
    expect(go().disabled).toBe(true);
    fireEvent.change(container.querySelectorAll('.sg-set textarea')[1]!, { target: { value: 'Not this one.' } });
    fireEvent.click(go());
    for (let i = 0; i < 4; i++) await settle();
    const batches = sent.filter((x) => x.url === '/api/v1/items/batch').map((x) => (x.body as { actions: Record<string, unknown>[] }).actions.map((a) => [a['verb'], a['item'] ?? a['title'], a['to'] ?? a['target'], a['note']]));
    expect(batches).toEqual([
      [['put', 'Show prices in the list', undefined, undefined]],
      [['link', 'SW-9', 'REQ-1', undefined], ['move', 'REQ-1', 'accepted', 'Yes to REQ-1.']],
      [['move', 'REQ-2', 'declined', 'Not this one.']],
    ]);
    expect([...container.querySelectorAll('.dq-row')].map((r) => r.getAttribute('data-row'))).toEqual(['item:REQ-3']);
  });

  test('takes words in place of a choice, and several picks on a question that allows them', async () => {
    const { sent } = wire({ state: 'done' });
    const first = drawIn(<DeskView view={desk({}, question)} />);
    const send = (c: HTMLElement): HTMLButtonElement => c.querySelector<HTMLButtonElement>('.iq-box .btn.primary')!;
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
    expect(actions.map((a) => [a['verb'], a['item']])).toEqual([['move', 'REQ-1']]);
    expect(actions[0]).toMatchObject({ to: 'triaged', labels: { size: 'medium' } });
  });

  test('a refusal shows on the card and the answer may be sent again', async () => {
    wire({ error: 'The item moved.' }, 409);
    const { container } = drawIn(<DeskView view={desk({}, question)} />);
    fireEvent.change(container.querySelector('.iq-box textarea')!, { target: { value: 'Yes.' } });
    fireEvent.click(container.querySelector('.iq-box .btn.primary')!);
    await settle();
    expect(container.querySelector('.iq .alert')?.textContent).toBe('The item moved.');
    expect(container.querySelector<HTMLButtonElement>('.iq-box .btn.primary')!.disabled).toBe(false);
  });

  describe('after an answer', () => {
    const answered = async (c: HTMLElement, words: string): Promise<void> => {
      fireEvent.change(c.querySelector('.iq-box textarea')!, { target: { value: words } });
      fireEvent.click(c.querySelector('.iq-box .btn.primary')!);
      await settle();
      await settle();
    };
    const asked = (key: string, text: string): StageView => ({ ...question, row: row(`item:${key}`, { asks: text }), card: { ...card, id: `q-${key}`, text }, item: item({ key }) });
    const rows = ['SW-1', 'SW-2', 'SW-3'].map((k) => row(`item:${k}`, { asks: `Which life for ${k}?` }));
    const three = { rows, mentioned: [], counts: { all: 3, approve: 0, answer: 3, do: 0, decide: 0, start: 0, check: 0 }, more: 0 };
    const view = desk({ desk: three }, asked('SW-1', 'Which life for SW-1?'));
    const drawn = (v: ViewOf<'desk'>, refresh: () => void) => (
      <ActsContext.Provider value={acts({ refresh: async () => refresh() })}>
        <DeskView view={v} />
      </ActsContext.Provider>
    );

    test('the next card shows from what the browser holds, the page is read again once, and all is clear only when nothing is left', async () => {
      let refreshed = 0;
      wire({ state: 'done' }, 200, (open) => ({ open, stage: { stage: asked(open.slice(5), `Which life for ${open.slice(5)}?`), at: 2, of: 3 } }));
      const { container, rerender, client } = drawIn(drawn(view, () => refreshed++));
      await settle();
      const seen: string[] = [];
      const watch = new MutationObserver(() => seen.push(container.querySelector('.sg-ask')?.textContent ?? ''));
      watch.observe(container, { childList: true, subtree: true, characterData: true });
      const now = (): (string | null | undefined)[] => [container.querySelector('.sg-head .key, .sg-head a')?.textContent, container.querySelector('.sg-of')?.textContent, container.querySelector('.iq-box textarea') ? 'answers here' : null];
      expect(now()).toEqual(['SW-1', '1 of 3', 'answers here']);
      await answered(container, 'A day.');
      // The page the hub answered with is still the old one: the card comes from the read ahead of it.
      expect(now()).toEqual(['SW-2', '1 of 2', 'answers here']);
      expect(refreshed).toBe(1);
      await answered(container, 'A week.');
      expect(now()).toEqual(['SW-3', '1 of 1', 'answers here']);
      expect(seen).not.toContain('All clear.');
      await answered(container, 'A month.');
      expect(container.querySelector('.sg-ask')?.textContent).toBe('All clear.');
      watch.disconnect();
      // Approvals another system holds are not read yet: nothing says they are clear.
      const none = desk({ desk: { ...three, rows: [], counts: { ...three.counts, all: 0, answer: 0 } }, elsewhere: 'they are being read now' });
      rerender(<QueryClientProvider client={client}>{drawn({ ...none, stage: { empty: true, gone: false } }, () => undefined)}</QueryClientProvider>);
      expect(container.querySelector('#desk-stage')?.textContent).not.toContain('All clear');
    });

    test('a card still being read is named in its place, and an item that asks a second question shows again', async () => {
      wire({ state: 'done' });
      const { container, rerender, client } = drawIn(drawn(view, () => undefined));
      await answered(container, 'A day.');
      const stage = container.querySelector('#desk-stage .stage')!;
      expect([stage.getAttribute('aria-busy'), stage.querySelector('.sg-ask')?.textContent, stage.textContent!.includes('SW-2')]).toEqual(['true', 'Title of item:SW-2', true]);
      expect(container.querySelectorAll('.dq-row')).toHaveLength(2);
      const second = { ...three, rows: [row('item:SW-1', { asks: 'And where does it live?' }), ...rows.slice(1)] };
      rerender(<QueryClientProvider client={client}>{drawn(desk({ desk: second }, asked('SW-2', 'Which life for SW-2?')), () => undefined)}</QueryClientProvider>);
      expect(container.querySelectorAll('.dq-row')).toHaveLength(3);
    });
  });

  test('a proposal keeps the ticked parts, and its act says how many', async () => {
    const { sent } = wire({});
    const accept: Act = { label: 'Approve', key: 'a', icon: 'check', method: 'POST', api: '/api/v1/items/PROP-1/move', body: { to: 'accepted' }, ticks: 'accept', primary: true };
    const s: StageView = { ask: 'Approve this roadmap change?', form: 'proposal', row: row('item:PROP-1', { lane: 'approve', form: 'proposal' }), reason: 'Too large.', evidence: [], cards: [{ id: 'c1', kind: 'new', title: 'Warm the cache' }, { id: 'c2', kind: 'new', title: 'Expire the cache' }], gone: [], stale: [], item: item({ key: 'PROP-1' }), acts: [accept], end: { where: 'nobody', line: 'Nobody is on PROP-1.' }, closed: [] };
    const { container, getByText } = drawIn(<DeskView view={desk({}, s)} />);
    expect(getByText('Approve all 2 parts')).toBeTruthy();
    fireEvent.click(container.querySelector('input[aria-label="Keep change c2"]')!);
    expect(getByText('Approve 1 of 2')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'a' });
    await settle();
    expect(sent[0]?.body).toEqual({ to: 'accepted', accept: ['c1'] });
  });

});

