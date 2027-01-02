/** The card of an Orrery action's form (VAN-5109): what its frame is told and heard saying, and what the card says through to the run. */
import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { act, cleanup, render } from '@testing-library/react';
import type { FormMove, FormStand } from '../../../../hub/src/sprout/form-shape.ts';
import { conversationOf } from '../testing/stream.ts';
import { page, settle } from '../testing/page.ts';
import { heardFrom } from './form-frame.tsx';
import { FormCtx, FormRow } from './form-row.tsx';

withDom();
afterEach(async () => {
  cleanup();
  await settle();
});

const WEB = 'https://orrery.example.com';
const CARD = { action: 'hire', title: 'New employee', about: 'Jane Doe', web: WEB, added: { inputs: { first: 'Jane' } } };
const RUN = { kind: 'run', run: 'run_1', state: 'succeeded', word: 'Done', over: true, on: null } as const;

function mount(stand?: FormStand) {
  const moves: FormMove[] = [];
  const on = { read: async () => ({ fill: { entity: null, inputs: { first: 'Jane' } } }), move: async (_: string, m: FormMove) => void moves.push(m) };
  const draw = (seq: number, added: Record<string, unknown>, standing = stand) => (
    <FormCtx value={on}>
      <FormRow row={{ kind: 'form', id: 'frm_1', entry: { kind: 'form', id: 'frm_1', seq, at: '2027-01-02T12:00:00Z', turn: 't1', card: { ...CARD, added: { inputs: added } }, ...(standing ? { stand: standing } : {}) } }} />
    </FormCtx>
  );
  const view = render(draw(1, { first: 'Jane' }));
  const frame = view.container.querySelector('iframe');
  const told: unknown[] = [];
  if (frame) Object.defineProperty(frame, 'contentWindow', { value: { postMessage: (m: unknown, to: string) => told.push([m, to]) } });
  /** The framed page says something; `origin` is where the message comes from. */
  const says = async (data: object, origin = WEB) => {
    const e = new MessageEvent('message', { data: { from: 'orrery-embed', ...data }, origin });
    Object.defineProperty(e, 'source', { value: frame!.contentWindow });
    await act(async () => void window.dispatchEvent(e));
    await settle();
  };
  return { moves, told, frame, says, redraw: (seq: number, added: Record<string, unknown>, standing?: FormStand) => view.rerender(draw(seq, added, standing)), card: () => page().getByLabelText(/New employee/, { selector: 'section' }) };
}

test("the frame opens Orrery's form, is given what was kept and then only what Sprout adds, and hears nobody but Orrery", async () => {
  const s = mount();
  expect(s.frame!.getAttribute('src')).toMatch(/^https:\/\/orrery\.example\.com\/embed\/actions\/hire\?look=(dark|light)$/);
  await s.says({ type: 'ready', title: 'x' }, 'https://elsewhere.example.com');
  expect(s.told).toEqual([]);
  await s.says({ type: 'ready', title: 'x' });
  expect(s.told.at(-1)).toEqual([{ from: 'orrery-embed', type: 'fill', entity: null, inputs: { first: 'Jane' } }, WEB]);
  s.redraw(2, { store: 'North Gate' });
  await settle();
  expect(s.told.at(-1)).toEqual([{ from: 'orrery-embed', type: 'fill', inputs: { store: 'North Gate' } }, WEB]);
});

test('the card counts what is left, and the form sent from here stays in its frame through the run, whose end it tells the hub', async () => {
  const s = mount();
  await s.says({ type: 'ready' });
  await s.says({ type: 'holds', entity: null, inputs: { first: 'Jane' }, missing: ['Store', 'Manager'], wrong: [] });
  expect(s.card().textContent).toContain('2 left to fill in');
  await s.says({ type: 'holds', entity: null, inputs: { first: 'Jane' }, missing: [], wrong: [] });
  expect(s.card().textContent).toContain('Ready');
  await s.says({ type: 'run', ...RUN });
  s.redraw(1, { first: 'Jane' }, RUN);
  await settle();
  expect(s.card().textContent).toContain('You submitted this');
  expect(s.card().textContent).toContain('Done');
  expect(s.card().textContent).toContain('New employee: Jane Doe');
  // What the run gave back is in that page alone: another address would lose it.
  expect(s.frame!.isConnected).toBe(true);
  expect(s.frame!.getAttribute('src')).toContain('/embed/actions/hire');
  // What was typed before is not sent after the run.
  expect(s.moves).toEqual([RUN]);
});

test('a run that still goes opens as the run; one that is over, and a form thrown away, need no frame', () => {
  expect(mount({ ...RUN, state: 'pending', word: 'Waiting for approval', over: false }).frame!.getAttribute('src')).toContain('/embed/runs/run_1');
  cleanup();
  expect(mount(RUN).frame).toBeNull();
  expect(page().getByRole('link').getAttribute('href')).toBe(`${WEB}/runs/run_1`);
  cleanup();
  const gone = mount({ kind: 'discarded' });
  expect([gone.frame, gone.card().textContent]).toEqual([null, 'Orrery formDiscardedNew employee']);
});

test('a message that is not whole, or not marked as Orrery says it, is not heard', () => {
  expect(heardFrom({ type: 'discard' })).toBeUndefined();
  expect(heardFrom({ from: 'orrery-embed', type: 'holds', inputs: {} })).toBeUndefined();
  expect(heardFrom({ from: 'orrery-embed', type: 'scheduled', title: 'x', href: 'javascript:alert(1)' })).toBeUndefined();
  expect(heardFrom({ from: 'orrery-embed', type: 'height', height: 1e9 })).toEqual({ type: 'height', height: 4000 });
});

test('more in the same turn stays where the form is; in a later turn the card comes down to it', () => {
  const form = (turn: string) => ({ kind: 'form', form: 'frm_1', turn, card: CARD }) as const;
  const sent = (id: string) => ({ kind: 'sent', id, text: id }) as const;
  const order = (...e: Parameters<typeof conversationOf>[0]) => conversationOf(e).entries.flatMap((x) => (x.kind === 'form' || x.kind === 'message' ? [x.id] : []));
  expect(order(sent('m1'), form('t1'), sent('m2'), form('t1'))).toEqual(['m1', 'frm_1', 'm2']);
  expect(order(sent('m1'), form('t1'), sent('m2'), form('t2'))).toEqual(['m1', 'm2', 'frm_1']);
});
