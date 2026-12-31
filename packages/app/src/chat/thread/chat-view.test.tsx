import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import type { Ability } from '@vantage/host/contract';
import type { SproutAttachment, SproutHosts, SproutModels } from '../../../../hub/src/sprout/contract.ts';
import { page, settle, nextFrame } from '../testing/page.ts';
import { promptBox, promptValue, typeInto } from '../testing/prompt-box.ts';
import { agentName } from '../state/agent-name.ts';
import { events } from '../testing/stream.ts';
import { isMac } from '../composer/dispatch.ts';
import { mount, summary, type Hub } from './chat-view.testing.tsx';

withDom();

/** A message Sprout answered in a turn that ended where the session can go back to. */
const answered = (id: string, text: string, turn: string, point: string, attachments?: readonly SproutAttachment[]) =>
  [
    { kind: 'sent', id, text, ...(attachments ? { attachments } : {}) },
    { kind: 'turn.started', turn, model: 'harbor-large' },
    { kind: 'text', turn, block: 0, delta: `Done: ${text}.` },
    { kind: 'turn.ended', turn, outcome: 'done', model: 'harbor-large', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 1, point },
    { kind: 'state', state: 'done' },
  ] as const;

const box = promptBox;
const type = typeInto;
const isNewChat = (): boolean => document.querySelector('[data-chat-composer-overlay]')?.getAttribute('data-new-chat') === 'true';

describe('the chat page', () => {

  test('the first message starts a conversation, docks the box at once, and shows the words until the hub does', async () => {
    const { f, h, moves } = mount();
    h.hold = () => undefined;
    await type('Draw the shop');
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter' });
    // At once: the words are in the conversation, the box is empty and docked.
    expect(isNewChat()).toBe(false);
    expect(promptValue()).toBe('');
    expect(page().getByText('Draw the shop')).not.toBeNull();
    expect(page().getByText('Sending')).not.toBeNull();
    await settle();
    expect(h.calls).toEqual(['start', 'send c1 Draw the shop']);
    // The message says which zone the device is in, so Sprout knows the person's day.
    expect(h.zones).toEqual([Intl.DateTimeFormat().resolvedOptions().timeZone]);
    // Away from the dock, a message names no page.
    expect(h.pages).toEqual([undefined]);
    expect(moves).toEqual(['open c1']);
    expect(isNewChat()).toBe(false);
    expect(f.sources.map((s) => s.url)).toEqual(['/api/sprout/conversations/c1/events']);

    f.last().opens();
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'text', turn: 't1', block: 0, delta: 'Drawing it now.' }]));
    await nextFrame();
    expect(page().getAllByText('Draw the shop')).toHaveLength(1);
    expect(page().queryByText('Sending')).toBeNull();
    expect(page().getByText('Drawing it now.')).not.toBeNull();

    // While the turn runs, an empty box offers Stop.
    fireEvent.click(page().getByRole('button', { name: 'Stop generation' }));
    await settle();
    expect(h.calls.at(-1)).toBe('stop c1');
  });

  test('a new pick of what a screen reader hears takes hold mid-turn, and replays nothing already written', async () => {
    const { f, prefer } = mount({ id: 'c1', summary: summary({ state: 'working' }) });
    const heard = (): string => document.querySelector('[data-chat-announce=detail]')?.textContent ?? '';
    const text = (block: number, delta: string) => ({ kind: 'text', turn: 't1', block, delta }) as const;
    const reads = (call: string) => ({ kind: 'tool.started', turn: 't1', call, name: 'mcp__vantage__vantage_read', input: { addresses: ['shop/till'] } }) as const;
    f.last().opens();
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }]));
    await nextFrame();
    f.last().sends(...events([text(0, 'I will read the till first.'), reads('r1')], 4));
    await nextFrame();
    expect(heard()).toBe('');
    act(() => prefer({ 'sprout.aloud': 'messages' }));
    await nextFrame();
    expect(heard()).toBe('');
    f.last().sends(...events([text(2, 'The till has two drawers.'), reads('r2')], 6));
    await nextFrame();
    expect(heard()).toBe('Sprout: The till has two drawers.');
  });

  test("in the dock, each message names the page it was written on, so Sprout knows where the person is", async () => {
    const { h } = mount({ embedded: true, page: { href: '/w/harbor/work/HAR-12', title: 'Fix the dock lights' } });
    await type('What is left here?');
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter' });
    await settle();
    expect(h.calls).toEqual(['start', 'send c1 What is left here?']);
    expect(h.pages).toEqual([{ href: '/w/harbor/work/HAR-12', title: 'Fix the dock lights' }]);
  });

  test("the dock's new chat for today finds or makes the person's conversation for the day with its first message", async () => {
    const { h } = mount({ embedded: true, today: true });
    await type('Good morning. Start my day.');
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter' });
    await settle();
    expect(h.calls).toEqual(['today', 'send c1 Good morning. Start my day.']);
  });

  test('a new chat offers no plan switch and starts with its message alone, and a message sent now while Sprout answers says so', async () => {
    const { f, h } = mount();
    // Sprout dropped plan mode (VAN-5092).
    expect(page().queryByRole('button', { name: /Plan/ })).toBeNull();
    await type('Plan the shop');
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter' });
    await settle();
    expect(h.calls).toEqual(['start', 'send c1 Plan the shop']);
    f.last().opens();
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Plan the shop' }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }]));
    await nextFrame();
    await type('No, the dock');
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter', ...(isMac() ? { metaKey: true } : { ctrlKey: true }) });
    await settle();
    expect(h.calls.slice(2)).toEqual(['send c1 No, the dock now']);
  });

  test.each([false, true])('a refused send leaves the conversation and gives the words back, unless others were typed meanwhile (%p)', async (typedMeanwhile) => {
    const { h } = mount({ id: 'c1', summary: summary({ seq: 0 }) });
    h.refuse = 'Slow down: too many messages.';
    await type('Draw the shop');
    fireEvent.click(page().getByRole('button', { name: 'Submit message' }));
    await settle();
    expect(page().getByText('Sending')).not.toBeNull();
    if (typedMeanwhile) await type('And the dock');
    h.hold?.();
    await settle();
    expect(page().queryByText('Sending')).toBeNull();
    expect(promptValue()).toBe(typedMeanwhile ? 'And the dock' : 'Draw the shop');
    expect(page().getByText('The message was not sent')).not.toBeNull();
    expect(page().getByText('Slow down: too many messages.')).not.toBeNull();
  });

  test('a conversation draws from its initiative, and going back to one draws it at once', async () => {
    const { f, show } = mount({ id: 'c1' });
    f.last().sends(...events([{ kind: 'titled', title: 'The shop' }, { kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'text', turn: 't1', block: 0, delta: 'Here it is.' }]));
    await nextFrame();
    expect(page().getByRole('button', { name: 'Conversation actions for The shop' })).not.toBeNull();
    expect(page().getByText('Here it is.')).not.toBeNull();
    expect(isNewChat()).toBe(false);

    show('c2');
    expect(page().queryByText('Here it is.')).toBeNull();
    show('c1');
    expect(page().getByText('Here it is.')).not.toBeNull();
    expect(f.sources.at(-1)?.url).toBe('/api/sprout/conversations/c1/events?after=3');
  });

  test('a picture pasted in the box sends with no words: it goes up first, and the message names it and shows it', async () => {
    const { h } = mount({ hosts: { hosts: [], default: { host: 'sandbox' }, shared: { can: ['files'] } } });
    // The box takes a picture once the hub said where the chat runs.
    await act(async () => undefined);
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'shop.png', { type: 'image/png' }));
    await act(async () => void fireEvent.paste(box(), { clipboardData }));
    expect(page().getByRole('button', { name: 'Remove shop.png' })).not.toBeNull();
    expect((page().getByRole('button', { name: 'Submit message' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter' });
    await waitFor(() => expect(h.calls).toEqual(['start', 'attach c1 shop.png', 'send c1  +shop.png']));
    expect(page().queryByRole('button', { name: 'Remove shop.png' })).toBeNull();
    expect(page().getByRole('button', { name: 'Preview shop.png' })).not.toBeNull();
  });

  test('a send the hub refuses puts its files back in the box beside its words', async () => {
    const { h, files } = mount({ id: 'c1', summary: summary({ seq: 0 }) });
    h.refuse = 'no room';
    act(() => void files.add('c1', [new File(['# Orders'], 'notes.md', { type: 'text/markdown' })]));
    await type('Read this');
    fireEvent.click(page().getByRole('button', { name: 'Submit message' }));
    await settle();
    expect(h.calls).toEqual(['attach c1 notes.md', 'send c1 Read this +notes.md']);
    h.hold?.();
    await settle();
    expect(promptValue()).toBe('Read this');
    expect(files.files('c1').map((f) => f.file.name)).toEqual(['notes.md']);
  });

  test('a new chat starts in the space picked over the box, and a start the hub refuses gives the words and the space back', async () => {
    const { h, drafts } = mount();
    await type('Count the stock');
    fireEvent.click(page().getByRole('combobox', { name: 'Space: none' }));
    await settle();
    fireEvent.click(page().getByRole('option', { name: 'Harbor' }));
    await settle();
    expect(page().getByRole('combobox', { name: 'Space: Harbor' })).toBeTruthy();
    const starts = h.start;
    h.start = async () => Promise.reject(new Error('no room'));
    fireEvent.click(page().getByRole('button', { name: 'Submit message' }));
    await settle();
    expect(drafts.read('')).toEqual({ prompt: 'Count the stock', space: 'harbor' });
    h.start = starts;
    fireEvent.click(page().getByRole('button', { name: 'Submit message' }));
    await settle();
    expect(h.calls).toEqual(['start in harbor', 'send c1 Count the stock']);
    // The next new chat is in no space until its person says so.
    expect(drafts.read('').space).toBeUndefined();
  });

  test('deleting asks first, then removes the conversation and opens the new chat', async () => {
    const { f, h, moves } = mount({ id: 'c1' });
    f.last().sends(...events([{ kind: 'titled', title: 'The shop' }, { kind: 'sent', id: 'm1', text: 'Draw the shop' }]));
    await nextFrame();
    fireEvent.click(page().getByRole('button', { name: 'Conversation actions for The shop' }));
    await settle();
    fireEvent.click(page().getByRole('menuitem', { name: 'Delete' }));
    await settle();
    expect(page().getByRole('alertdialog')).not.toBeNull();
    expect(h.calls).toEqual([]);
    fireEvent.click(page().getByRole('button', { name: 'Delete' }));
    await settle();
    expect(h.calls).toEqual(['remove c1']);
    expect(moves).toEqual(['new']);
  });

  test('/clear arms a fresh session for the next message, which the notice can take back; on a new chat it only empties the box', async () => {
    const { f, h, show } = mount({ id: 'c1' });
    f.last().sends(...events([{ kind: 'sent', id: 'm0', text: 'Draw the shop' }, { kind: 'state', state: 'done' }]));
    await nextFrame();
    await type('/clear');
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter' });
    expect(promptValue()).toBe('');
    expect(page().getByText('Your next message starts a fresh session')).not.toBeNull();
    fireEvent.click(page().getByRole('button', { name: 'Keep the current session' }));
    expect(page().queryByText('Your next message starts a fresh session')).toBeNull();

    await type('/clear ');
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter' });
    await type('Start over');
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter' });
    await nextFrame();
    expect(h.calls).toEqual(['send c1 Start over fresh']);
    expect(page().queryByText('Your next message starts a fresh session')).toBeNull();

    // The conversation marks where the new session began.
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Start over', fresh: true }], 3));
    await nextFrame();
    expect(page().getByRole('separator', { name: 'New session' })).not.toBeNull();

    show(null);
    await type('/clear');
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter' });
    await nextFrame();
    expect(promptValue()).toBe('');
    expect(h.calls).toEqual(['send c1 Start over fresh']);
    expect(page().queryByText('Your next message starts a fresh session')).toBeNull();
  });

  test('a turn the hub cut short offers Resume from an empty box, and the conversation marks where it went on', async () => {
    const { f, h } = mount({ id: 'c1' });
    const cut = { kind: 'turn.ended', turn: 't1', outcome: 'failed', model: 'harbor-large', tokens: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 1, error: 'The hub restarted too many times while this turn ran. Resume goes on with it.' } as const;
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, cut, { kind: 'state', state: 'failed' }]));
    await nextFrame();
    // A turn that ended by itself offers nothing to resume.
    expect(page().queryByRole('button', { name: 'Resume conversation' })).toBeNull();

    f.last().sends(...events([{ kind: 'sent', id: 'm2', text: 'Draw the dock' }, { kind: 'turn.started', turn: 't2', model: 'harbor-large' }, { ...cut, turn: 't2', resumable: true }, { kind: 'state', state: 'failed' }], 5));
    await nextFrame();
    fireEvent.click(page().getByRole('button', { name: 'Resume conversation' }));
    await nextFrame();
    expect(h.calls).toEqual(['resume c1']);

    // Enter on the empty box resumes too, once the first press is answered.
    fireEvent.keyDown(box(), { key: 'Enter', code: 'Enter' });
    await nextFrame();
    expect(h.calls).toEqual(['resume c1', 'resume c1']);

    f.last().sends(...events([{ kind: 'sent', id: 'm3', text: 'Draw the dock', resumes: 't2' }, { kind: 'state', state: 'working' }], 9));
    await nextFrame();
    expect(page().getByRole('separator', { name: 'Resumed' })).not.toBeNull();
    expect(page().getAllByText('Draw the dock')).toHaveLength(1);
    expect(page().queryByRole('button', { name: 'Resume conversation' })).toBeNull();
  });

  test('a turn that turns out to be a big job says so over the box while it works, with a Stop', async () => {
    const { f, h } = mount({ id: 'c1' });
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'state', state: 'working' }, { kind: 'turn.grew', turn: 't1', usd: 20, steps: 400, costUsd: 4.1 }]));
    await nextFrame();
    expect(page().getByText('It has passed $4.10, and it may spend up to $20.00.')).not.toBeNull();
    fireEvent.click(page().getByRole('button', { name: 'Stop' }));
    await nextFrame();
    expect(h.calls).toEqual(['stop c1']);
    f.last().sends(...events([{ kind: 'turn.ended', turn: 't1', outcome: 'stopped', model: 'harbor-large', tokens: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 5, ms: 1 }, { kind: 'state', state: 'done' }], 5));
    await nextFrame();
    expect(page().queryByText('This is a bigger job. Sprout is still working.')).toBeNull();
  });

  test('a turn a limit cut short holds a card over the box through what comes after it, whose Resume names that turn', async () => {
    const { f, h } = mount({ id: 'c1' });
    const ended = { kind: 'turn.ended', outcome: 'done', model: 'harbor-large', tokens: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 5, ms: 1 } as const;
    const done = { kind: 'state', state: 'done' } as const;
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { ...ended, turn: 't1', outcome: 'stopped', limit: 'cost', resumable: true }, done]));
    await nextFrame();
    expect(page().getByRole('alert').textContent).toContain('Press Resume, or tell Sprout to keep going.');

    // While Sprout answers something else it waits, and says which message it was on.
    f.last().sends(...events([{ kind: 'sent', id: 'm2', text: 'What is due?' }, { kind: 'turn.started', turn: 't2', model: 'harbor-large' }, { kind: 'state', state: 'working' }], 5));
    await nextFrame();
    expect(page().getByRole('alert').textContent).toContain('It was working on “Draw the shop”.');
    expect(page().getByRole('button', { name: 'Resume' }).hasAttribute('disabled')).toBe(true);
    f.last().sends(...events([{ ...ended, turn: 't2' }, done], 8));
    await nextFrame();
    fireEvent.click(page().getByRole('button', { name: 'Resume' }));
    await nextFrame();
    fireEvent.click(page().getByRole('button', { name: 'Put this turn away' }));
    await nextFrame();
    expect(h.calls).toEqual(['resume c1 t1', 'resume.drop c1 t1']);
    f.last().sends(...events([{ kind: 'resume.dropped', turn: 't1' }], 10));
    await nextFrame();
    expect(page().queryAllByRole('alert').map((x) => x.textContent)).toEqual([]);

    // One that reached its person's allowance goes on by itself once that resets, when they ask.
    const at = new Date(Date.now() + 3_600_000).toISOString();
    f.last().sends(...events([{ kind: 'sent', id: 'm3', text: 'Count it' }, { kind: 'turn.started', turn: 't3', model: 'harbor-large' }, { ...ended, turn: 't3', outcome: 'stopped', limit: 'allowance', resumable: true, resetsAt: at }, done], 11));
    await nextFrame();
    fireEvent.click(page().getByRole('button', { name: 'Resume at reset' }));
    f.last().sends(...events([{ kind: 'resume.set', turn: 't3', until: at }], 15));
    await nextFrame();
    expect(page().getByRole('alert').textContent).toContain('Sprout goes on by itself then.');
    fireEvent.click(page().getByRole('button', { name: 'Do not resume' }));
    await nextFrame();
    expect(h.calls.slice(2)).toEqual(['resume.later c1 t3 true', 'resume.later c1 t3 false']);
  });

  test('Edit from here asks first, then goes back before the message and returns its words and files to the box', async () => {
    const { f, h, files } = mount({ id: 'c1' });
    const notes = { id: `${'b'.repeat(64)}.md`, name: 'notes.md', mimeType: 'text/markdown', size: 8 };
    f.last().sends(...events([...answered('m1', 'Draw the shop', 't1', 'p1'), ...answered('m2', 'Read the dock notes', 't2', 'p2', [notes])]));
    await nextFrame();
    // A thumb goes with its answer's turn, and the hub's word of it marks it pressed.
    fireEvent.click(page().getAllByRole('button', { name: 'Bad answer' })[0]!);
    await settle();
    expect(h.calls.splice(0)).toEqual(['rate c1 t1 down']);
    const edits = page().getAllByRole('button', { name: 'Edit from here' });
    expect(edits).toHaveLength(2);
    fireEvent.click(edits[1]!);
    await settle();
    expect(page().getByRole('alertdialog')).not.toBeNull();
    expect(h.calls).toEqual([]);
    fireEvent.click(within(page().getByRole('alertdialog')).getByRole('button', { name: 'Edit from here' }));
    await nextFrame();
    expect(h.calls).toEqual(['file c1 notes.md', 'rewind c1 m2']);
    expect(promptValue()).toBe('Read the dock notes');
    expect(files.files('c1').map((file) => file.file.name)).toEqual(['notes.md']);
  });

  test("a new chat's picks go with its start in one step; its persona stays from then on, and its model only where the place cannot change one", async () => {
    const models: SproutModels = { models: [{ value: 'harbor-large', name: 'Harbor Large', description: '', efforts: ['low', 'high'] }, { value: 'quay-fast', name: 'Quay Fast', description: '', efforts: ['low', 'high'] }], default: 'harbor-large', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } };
    const begin = async (can: readonly Ability[]): Promise<Hub> => {
      const { h } = mount({ models, personas: { personas: ['shopkeeper', 'clerk'], follows: 'shopkeeper' }, hosts: { hosts: [], default: { host: 'sandbox' }, shared: { can } } });
      await settle();
      fireEvent.click(page().getByRole('button', { name: 'Model: Harbor Large' }));
      await settle();
      fireEvent.click(page().getByRole('option', { name: 'Quay Fast' }));
      await settle();
      fireEvent.click(page().getByRole('radio', { name: 'High' }));
      await settle();
      fireEvent.click(page().getByRole('button', { name: 'Persona: shopkeeper' }));
      await settle();
      fireEvent.click(page().getByRole('menuitemradio', { name: 'clerk' }));
      await settle();
      expect(h.calls).toEqual([]);
      await type('Count the stock');
      fireEvent.click(page().getByRole('button', { name: 'Submit message' }));
      await settle();
      // One start carries every pick: none is sent alone.
      expect(h.calls).toEqual(['start quay-fast high as clerk', 'send c1 Count the stock']);
      return h;
    };
    await begin(['model', 'effort', 'persona']);
    expect(page().getByRole('note', { name: 'Model: Quay Fast, High thinking, set when the chat began' })).toBeTruthy();
    expect(page().getByRole('note', { name: 'Persona: clerk, set when the chat began' })).toBeTruthy();
    expect(page().queryByRole('button', { name: /^(Model|Persona):/ })).toBeNull();
    cleanup();
    const h = await begin(['model', 'effort', 'switch', 'persona']);
    expect(page().getByRole('note', { name: 'Persona: clerk, set when the chat began' })).toBeTruthy();
    fireEvent.click(page().getByRole('button', { name: /^Model: Quay Fast/ }));
    await settle();
    fireEvent.click(page().getByRole('option', { name: 'Harbor Large' }));
    await settle();
    expect(h.calls.slice(2)).toEqual(['model c1']);
  });

  test('a new chat shows the picks its place named', async () => {
    const models: SproutModels = { models: [{ value: 'harbor-large', name: 'Harbor Large', description: '', efforts: ['low', 'high'] }], default: 'harbor-large', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } };
    const personas = { personas: ['shopkeeper', 'clerk'], follows: 'shopkeeper' };
    mount({ models, personas, hosts: { hosts: [], default: { host: 'sandbox' }, shared: { can: ['persona'] } } });
    await settle();
    expect(page().queryByRole('button', { name: /^Model:/ })).toBeNull();
    expect(page().getByRole('button', { name: 'Persona: shopkeeper' })).toBeTruthy();
  });

  test("a persona's name stands in for Sprout in its conversation, and only there", async () => {
    const personas = { personas: ['shopkeeper', 'clerk'], follows: 'shopkeeper', called: { clerk: 'Juniper' } };
    const hosts: SproutHosts = { hosts: [], default: { host: 'sandbox' }, shared: { can: ['persona'] } };
    mount({ personas, hosts });
    await settle();
    expect(page().getByRole('textbox', { name: 'Message Sprout' })).toBeTruthy();
    fireEvent.click(page().getByRole('button', { name: 'Persona: shopkeeper' }));
    await settle();
    fireEvent.click(page().getByRole('menuitemradio', { name: 'clerk' }));
    await settle();
    expect(page().getByRole('textbox', { name: 'Message Juniper' })).toBeTruthy();
    expect(page().queryByText(/Sprout/)).toBeNull();
    // A machine of the person's own runs its own agent, which no persona names.
    expect(['sandbox', 'laptop'].map((host) => agentName(personas, { host, persona: 'clerk' }))).toEqual(['Juniper', 'Sprout']);
  });

  test('with more than one place, the line under the box picks where a new chat runs; with one it is not there', async () => {
    const own = { name: 'keeper', title: 'keeper', sprout: true } as const;
    const place = { hosts: [], default: { host: 'sandbox', template: 'keeper' }, templates: [own] };
    const one = mount({ hosts: place });
    await settle();
    expect(document.querySelector('[data-chat-runs-on]')).toBeNull();
    one.unmount();
    const { h } = mount({ hosts: { ...place, templates: [own, { name: 'builder', title: 'builder' }], hosts: [{ machine: 'till-1', agent: 't3-code', here: false }] } });
    await settle();
    fireEvent.click(page().getByRole('button', { name: 'Runs on: Sprout, in the Vantage Hub' }));
    await settle();
    expect(page().getAllByRole('menuitemradio').map((r) => r.textContent)).toEqual(['SproutDefault', 'Builder', 'till-1Asleep or offline']);
    fireEvent.click(page().getByRole('menuitemradio', { name: 'Builder' }));
    await settle();
    expect(page().getByRole('button', { name: 'Runs on: Builder, in its own sandbox' })).toBeTruthy();
    await type('Count the stock');
    fireEvent.click(page().getByRole('button', { name: 'Submit message' }));
    await settle();
    expect(h.calls[0]).toBe('start on sandbox/builder');
  });

  test('a new chat on a place that named no pick shows none, and still runs', async () => {
    const models: SproutModels = { models: [{ value: 'harbor-large', name: 'Harbor Large', description: '', efforts: ['low', 'high'] }], default: 'harbor-large', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } };
    const { h } = mount({ models, personas: { personas: ['shopkeeper', 'clerk'], follows: 'shopkeeper' }, hosts: { hosts: [], default: { host: 'sandbox' } } });
    await settle();
    expect(page().queryByRole('button', { name: /^(Model|Persona):/ })).toBeNull();
    await type('Count the stock');
    fireEvent.click(page().getByRole('button', { name: 'Submit message' }));
    await settle();
    expect(h.calls[1]).toBe('send c1 Count the stock');
  });

});
