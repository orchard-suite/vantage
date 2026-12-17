import { describe, expect, test } from 'bun:test';
import { GO_ACTS, goLink, readGo } from './acts.ts';

describe('the front door (VAN-5076)', () => {
  test('renaming or dropping an act or an input breaks every door outside that links to it', () => {
    const contract = Object.fromEntries(Object.entries(GO_ACTS).map(([act, d]) => [act, [...d.inputs]]));
    // An act may take a new input: add it here. Never take one away or rename one.
    expect(contract).toEqual({
      tell: ['say', 'mail', 'subject', 'from', 'url', 'item'],
      ask: ['say', 'mail', 'subject', 'from', 'url', 'item'],
      file: ['kind', 'title', 'say', 'mail', 'subject', 'from', 'url'],
    });
  });

  test("a link a door builds reads back whole, and one with an input its act does not take is refused", () => {
    const mail = '<CAB+x=1@mail.example.com>';
    const link = new URL(goLink('https://hub.example.com/', 'tell', { mail, subject: 'Re: the till & the "basket"', from: 'A user' }));
    expect(link.pathname).toBe('/go/tell');
    expect(readGo('tell', link.searchParams)).toEqual({ ok: true, act: 'tell', inputs: { mail, subject: 'Re: the till & the "basket"', from: 'A user' } });
    expect(readGo('tell', new URLSearchParams({ kind: 'shop/work/bugs' }))).toEqual({ ok: false, why: 'tell takes no kind' });
    expect(readGo('tell', new URLSearchParams({ subject: 'no mail' })).ok).toBe(false);
  });
});
