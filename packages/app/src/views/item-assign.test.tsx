import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { ItemView } from './item.tsx';
import { api, item } from './item-fixture.ts';

withDom();

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

function wire(): { url: string; method: string; body: unknown }[] {
  const sent: { url: string; method: string; body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: String(init.method), body: JSON.parse(String(init.body)) });
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return sent;
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

function draw(m: ItemModel) {
  const acts: Acts = { act: () => undefined, say: () => undefined, refresh: async () => undefined };
  return drawIn(
    <ActsContext.Provider value={acts}>
      <ItemView view={{ kind: 'item', item: m }} />
    </ActsContext.Provider>,
  ).container;
}

const open = (c: HTMLElement, label: string): HTMLFormElement => {
  fireEvent.click(c.querySelector(`button[aria-label="${label}"]`)!);
  return c.querySelector('form.it-assign')!;
};
const button = (f: HTMLElement, text: string): HTMLButtonElement => [...f.querySelectorAll('button')].find((b) => b.textContent === text)!;

describe('who owns an item and who works on it (VANW-913)', () => {
  test('a reader who may change the owner names one, takes it, or leaves it with nobody', async () => {
    const sent = wire();
    const c = draw(item({ assign: { owner: true, hold: false } }));
    let f = open(c, 'Change the owner');
    // The field offers the organization's people.
    expect([...f.querySelectorAll('datalist option')].map((o) => [o.getAttribute('value'), o.getAttribute('label')])).toEqual([['user@example.com', 'A User']]);
    fireEvent.change(f.querySelector('input[name=person]')!, { target: { value: 'ada@example.com' } });
    fireEvent.submit(f);
    await settle();
    f = open(c, 'Change the owner');
    fireEvent.click(button(f, 'Me'));
    await settle();
    f = open(c, 'Change the owner');
    fireEvent.click(button(f, 'No owner'));
    await settle();
    expect(sent.map((s) => [s.method, s.url, s.body])).toEqual([
      ['PUT', '/api/v1/items', { item: 'SW-4', owner: 'ada@example.com' }],
      ['PUT', '/api/v1/items', { item: 'SW-4', owner: 'me' }],
      ['PUT', '/api/v1/items', { item: 'SW-4', owner: null }],
    ]);
  });

  test('a reader who may set a hold names who works on it, takes it on, and takes one off', async () => {
    const sent = wire();
    const c = draw(item({ holders: ['sam@example.com'], assign: { owner: false, hold: true } }));
    let f = open(c, 'Change who works on it');
    fireEvent.change(f.querySelector('input[name=person]')!, { target: { value: 'blake@example.com' } });
    fireEvent.submit(f);
    await settle();
    f = open(c, 'Change who works on it');
    fireEvent.click(button(f, 'Me'));
    await settle();
    f = open(c, 'Change who works on it');
    fireEvent.click(button(f, 'Take off'));
    await settle();
    expect(sent.map((s) => [s.method, s.url, s.body])).toEqual([
      ['POST', `${api}/hold`, { person: 'blake@example.com' }],
      ['POST', `${api}/hold`, { person: 'me' }],
      ['POST', `${api}/release`, { person: 'sam@example.com' }],
    ]);
  });

  test('the reader reads as You, as owner and as who works on it', () => {
    const c = draw(item({ owner: 'sam@example.com', holders: ['sam@example.com', 'blake@example.com'], me: 'sam@example.com', assign: { owner: false, hold: false } }));
    expect([...c.querySelectorAll('.it-facts .who-line')].map((x) => x.textContent)).toEqual(['SAYou', 'SAYou', 'BLblake']);
  });

  test('a reader who may set neither reads both as facts, with no control', () => {
    const c = draw(item({ holders: ['sam@example.com'], assign: { owner: false, hold: false } }));
    expect(c.querySelector('.it-facts')?.textContent).toContain('Working on it');
    expect(c.querySelector('button[aria-label="Change the owner"]')).toBeNull();
    expect(c.querySelector('button[aria-label="Change who works on it"]')).toBeNull();
    // Nobody works on it and nobody may name one: the line says nothing of it.
    expect(draw(item()).querySelector('.it-facts')?.textContent).not.toContain('Working on it');
  });
});
