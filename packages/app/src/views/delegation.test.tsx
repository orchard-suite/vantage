import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ActStand, PolicyAct } from '../../../hub/src/tracking/standing.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { applyPreset, DelegationView } from './delegation.tsx';

withDom();
withWire();

const ACTS: readonly PolicyAct[] = ['file', 'link', 'close', 'rule'];
const stands = (o: Partial<Record<PolicyAct, ActStand>>): Record<PolicyAct, ActStand> => Object.fromEntries(ACTS.map((a) => [a, o[a] ?? 'ask'])) as Record<PolicyAct, ActStand>;

const BASE: ViewOf<'delegation'> = {
  kind: 'delegation',
  agent: { id: 'agt_1', name: 'beacon', person: 'Ada Example', host: null },
  title: 'Delegation',
  sub: 'Granted Dec 1 by Ada Example',
  number: 1,
  fixed: { where: 'Shop', over: { kind: 'scope', id: 'shop', name: 'Shop' } },
  scopes: [],
  kinds: [],
  acts: [
    { act: 'file', words: 'file an item' },
    { act: 'link', words: 'link items' },
    { act: 'close', words: 'close an item' },
    { act: 'rule', words: 'rule' },
  ],
  stands: stands({ file: 'alone', close: 'never' }),
  was: stands({ file: 'alone', close: 'never' }),
  presets: [{ id: 'board', label: 'Keeps the board', alone: ['file', 'link', 'rule'] }],
  ruleLock: 'Rules here keep decisions for people (by default)',
  lockWords: 'Rules here keep decisions for people',
  ends: '2027-06-30',
  today: '2026-12-05',
  quiet: 30,
};

const row = (c: HTMLElement, act: string) => c.querySelector(`.dg-act[data-act=${act}]`)!;
const pick = (c: HTMLElement, act: string, value: ActStand) => fireEvent.click(row(c, act).querySelector(`[data-value=${value}]`)!);

describe('the delegation editor', () => {
  test('says the terms in plain words, and what changed as the person picks', () => {
    const c = drawIn(<DelegationView view={BASE} />).container;
    expect(c.querySelector('.dg-plain p')?.textContent).toBe('beacon may file an item without asking in Shop until 2027-06-30.');
    expect(c.querySelector('.dg-diff')?.textContent).toBe('Nothing yet');
    pick(c, 'link', 'alone');
    expect(c.querySelector('.dg-plain p')?.textContent).toBe('beacon may file an item and link items without asking in Shop until 2027-06-30.');
    expect([...c.querySelectorAll('.dg-diff li')].map((l) => l.textContent)).toEqual(['- link items: ask first', '+ link items: alone']);
  });

  test('a lock holds ruling at Ask first, and a preset leaves it there', () => {
    const c = drawIn(<DelegationView view={BASE} />).container;
    expect(row(c, 'rule').hasAttribute('data-locked')).toBe(true);
    expect(row(c, 'rule').querySelector<HTMLButtonElement>('[data-value=alone]')?.disabled).toBe(true);
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Keeps the board')!);
    expect(row(c, 'rule').querySelector('[aria-pressed=true]')?.textContent).toBe('Ask first');
    expect(row(c, 'close').querySelector('[aria-pressed=true]')?.textContent).toBe('Never');
    expect(applyPreset(stands({}), ['file'], () => false).file).toBe('alone');
  });

  test('a change saves its terms, and a new one says where it acts', async () => {
    const sent = wire(() => ({}));
    const c = drawIn(<DelegationView view={BASE} />).container;
    fireEvent.submit(c.querySelector('form')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/delegations/1', method: 'PATCH', body: { policy: ['file'], never: ['close'], ends: '2027-06-30', quiet: 30 } });
    expect(location.pathname).toBe('/agents/agt_1');

    const fresh: ViewOf<'delegation'> = { ...BASE, number: null, fixed: null, was: null, ruleLock: null, scopes: [{ value: 'shop', name: 'Shop', note: 'program', depth: 0, ruleLocked: true }], kinds: [{ value: 'SW', name: 'SW Shop work', note: 'Harbor', depth: 0, ruleLocked: false }] };
    const n = drawIn(<DelegationView view={fresh} />).container;
    expect(row(n, 'rule').hasAttribute('data-locked')).toBe(true);
    fireEvent.click(n.querySelector('input[value="kind:SW"]')!);
    expect(row(n, 'rule').hasAttribute('data-locked')).toBe(false);
    fireEvent.submit(n.querySelector('form')!);
    await settle();
    expect(sent[1]).toMatchObject({ url: '/api/v1/delegations', method: 'POST', body: { agent: 'agt_1', kind: 'SW', policy: ['file'] } });
  });

  test('refuses to save with nothing alone', () => {
    const c = drawIn(<DelegationView view={{ ...BASE, stands: stands({}) }} />).container;
    fireEvent.submit(c.querySelector('form')!);
    expect(c.querySelector('[role=alert]')?.textContent).toBe('Pick at least one act it may take alone. To take every act from it, revoke the delegation.');
  });
});
