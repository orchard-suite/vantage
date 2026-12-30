import { describe, expect, test } from 'bun:test';
import type { Thing } from '../calls/catalog.ts';
import { DayCallsSchema } from '../calls/setting.ts';
import type { Line } from '../phone.ts';
import { callsOf } from './calls.ts';

const S = DayCallsSchema.parse({ call: 'queue_call', queue: 'call_queue', customer: { kind: 'store', relation: 'store', said: 'said_store', noun: 'store' }, none: 'no_store', name: 'name_caller' });
const LINES: readonly Line[] = [
  { id: 'orders', name: 'Orders', mine: true, owned: false },
  { id: 'web', name: 'Web', mine: false, owned: true },
];
const W = { day: '2026-03-05', start: new Date('2026-03-05T00:00:00Z'), end: new Date('2026-03-06T00:00:00Z') };
const NOBODY = new Set<string>();
const ref = (blueprint: string, key: string, title: string) => ({ blueprint, key, title });
const call = (key: string, at: string, fields: Record<string, unknown>, relations: Thing['relations'] = {}, queue = 'orders'): Thing => ({
  blueprint: 'queue_call',
  key,
  fields: { started_at: at, caller_number: '+13125550142', outcome: 'unanswered', ...fields },
  relations: { queue: [ref('call_queue', queue, queue)], ...relations },
});
const day = (calls: readonly Thing[], part: Partial<Record<'took' | 'rang' | 'returned', ReadonlySet<string>>> = {}) =>
  new Map(callsOf(calls, LINES, { took: NOBODY, rang: NOBODY, returned: NOBODY, ...part }, S, W, () => undefined).map((a) => [a.key!, a.phone!]));

describe("the calls of a person's day", () => {
  test('a caller still owed a call is dropped at midnight, kept past four days, or shown after someone reached them', () => {
    const got = day([
      call('old', '2026-03-02T15:00:00Z', { callback: 'open' }),
      call('lapsed', '2026-02-28T15:00:00Z', { callback: 'open' }),
      call('reached-before', '2026-03-03T15:00:00Z', { callback: 'called_back', returned_at: '2026-03-04T15:00:00Z' }),
      call('reached-today', '2026-03-04T15:00:00Z', { callback: 'emailed', returned_at: '2026-03-05T15:00:00Z' }),
      call('hidden-number', '2026-03-05T15:00:00Z', { callback: undefined, caller_number: undefined }),
    ]);
    expect([...got.keys()]).toEqual(['old', 'reached-today', 'hidden-number']);
    expect(got.get('old')).toMatchObject({ owed: true, until: '2026-03-06T15:00:00.000Z' });
    expect(got.get('reached-today')!.owed).toBeUndefined();
    expect(got.get('reached-today')!.reached).toMatchObject({ how: 'mail', at: '2026-03-05T15:00:00.000Z' });
    expect(got.get('hidden-number')!.owed).toBeUndefined();
  });

  test("a call lands on the wrong row: a teammate's shown as the reader's, or one on a queue that is not theirs", () => {
    const bob = { agents: [ref('person', 'bob', 'Bob Example')] };
    const talked = { outcome: 'answered', talk_seconds: 240, ended_at: '2026-03-05T15:05:00Z' };
    const got = day(
      [
        call('mine', '2026-03-05T15:00:00Z', talked),
        call('rang-me', '2026-03-05T16:00:00Z', talked, bob),
        call('bobs', '2026-03-05T17:00:00Z', talked, bob),
        call('on-web', '2026-03-05T18:00:00Z', talked, bob, 'web'),
        call('missed-web', '2026-03-05T19:00:00Z', { callback: 'open' }, {}, 'web'),
        call('missed-orders', '2026-03-05T20:00:00Z', { callback: 'open' }),
      ],
      { took: new Set(['mine']), rang: new Set(['rang-me']) },
    );
    expect([...got].map(([k, p]) => [k, p.how, p.mine, p.owned])).toEqual([
      ['mine', 'took', true, false],
      ['rang-me', 'peer', true, false],
      ['on-web', 'peer', false, true],
      ['missed-web', 'missed', false, true],
      ['missed-orders', 'missed', true, false],
    ]);
    expect(got.get('rang-me')!.by).toBe('Bob');
  });

  test("the reader is asked who a caller was when someone already said, or what a person said loses to the catalog's guess", () => {
    const got = day([
      call('nobody-knows', '2026-03-05T10:00:00Z', {}),
      call('no-store', '2026-03-05T11:00:00Z', { no_store: true }),
      call('said', '2026-03-05T12:00:00Z', {}, { store: [ref('store', 'acme', 'Acme')], said_store: [ref('store', 'globex', 'Globex')] }),
    ]);
    expect([...got.values()].map((p) => [p.who, p.customer])).toEqual([[true, undefined], [undefined, undefined], [undefined, 'Globex']]);
  });
});
