import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { itemBody, type ItemPageModel } from './item-page.ts';
import type { Card } from '../tracking/read.ts';
import { setTimeZone } from '../day.ts';

afterEach(() => {
  setSystemTime();
  setTimeZone('UTC');
});

const card = (over: Partial<Card> = {}): Card => ({
  key: 'SHOP-50',
  kind: 'SHOP',
  kindName: 'Shop roadmap',
  title: 'Move every shop app onto the shared pipeline',
  state: 'building',
  stateText: 'Building',
  class: 'in-progress',
  since: '2026-11-29',
  asker: 'user@example.com',
  owner: null,
  scope: null,
  holders: ['user@example.com'],
  watchers: [],
  watching: false,
  labels: { from: 'SHOP-5004', horizon: 'next' },
  ref: null,
  revision: null,
  parent: null,
  counts: { notes: 0, files: 0, links: 0, events: 1 },
  moves: [],
  version: 1,
  hasBody: true,
  runs: 0,
  ...over,
});

const page = (c: Card): string => {
  const m: ItemPageModel = { card: c, body: 'Every app calls the kit.', moves: [], notes: [], history: [], links: [], files: [], author: true, held: true, watching: false, keys: { get: (k) => ({ url: `/w/shop/work/${k}` }) } };
  return itemBody(undefined, '', m);
};

describe('an item page in plain words', () => {
  test('it says where the item stands, since when, and who works it until when, on the estate clock', () => {
    setSystemTime(new Date('2026-11-30T02:00:00Z'));
    setTimeZone('America/Chicago');
    const html = page(card({ working: { by: 'an agent for user@example.com', until: '2026-11-30T02:40:00Z' } }));
    expect(html).toContain('<b>Building</b> <span class="since">since today</span>');
    expect(html).toContain('Nobody owns it. user@example.com holds it. an agent for user@example.com is working on it until today, 8:40 PM CST.');
  });

  test('work it waits on that has not started is a warning, and the forecast reads as two dates', () => {
    setSystemTime(new Date('2026-11-29T18:00:00Z'));
    const html = page(card({ outlook: { p50: '2026-12-02', p85: '2026-12-03', basis: 'Based on how long 82 past items took.', waits: [{ key: 'SHOP-49', title: 'Build the pipeline kit.', class: 'not-started' }] } }));
    expect(html).toContain('<b>Waits on <a href="/w/shop/work/SHOP-49">SHOP-49</a></b><a href="/w/shop/work/SHOP-49">SHOP-49</a>, Build the pipeline kit, has not started. This work is under way, but it cannot finish before that does.');
    expect(html).toContain('<small>Likely by</small><strong>Wed, Dec 2</strong>');
    expect(html).toContain('<small>Almost surely by</small><strong>Thu, Dec 3</strong>');
    expect(html).toContain('Based on how long 82 past items took. Counted from when <a href="/w/shop/work/SHOP-49">SHOP-49</a> finishes.');
  });

  test('work it waits on that is under way warns of nothing, and the raw forecast line is not repeated', () => {
    const html = page(card({ forecast: '50% by 2026-12-02', outlook: { p50: '2026-12-02', p85: '2026-12-03', basis: 'Based on how long 3 past items took.', waits: [{ key: 'SHOP-49', title: 'Build the kit', class: 'in-progress' }] } }));
    expect(html).not.toContain('item-wait');
    expect(html).not.toContain('50% by');
  });

  test('labels read as headings, a key in one is a link, and the body sits under its own heading', () => {
    const html = page(card());
    expect(html).toContain('<span class="caps">From</span><b><a href="/w/shop/work/SHOP-5004">SHOP-5004</a></b>');
    expect(html).toContain('<h2>About this work</h2>');
  });
});
