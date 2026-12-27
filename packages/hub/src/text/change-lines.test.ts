import { describe, expect, test } from 'bun:test';
import { changeText, type ChangeResult } from './change.ts';
import { madeThings } from './change-lines.ts';
import { findHead, headLink, readThings } from './read-lines.ts';
import { titledLink } from './links.ts';

const result = (r: Partial<ChangeResult> & Pick<ChangeResult, 'address' | 'status' | 'message'>): ChangeResult => r as ChangeResult;

describe('madeThings', () => {
  test("reads each thing changeText says it made or saved, with its version, its title, and its page", () => {
    const { text } = changeText([
      result({ address: 'harbor/berths', status: 'created', version: '01JXAAAA', link: 'https://hub.example.com/w/harbor/berths', message: 'saved harbor/berths version 01JXAAAA.' }),
      result({ address: 'harbor/runbook', status: 'saved', version: '01JXBBBB', link: 'https://hub.example.com/w/harbor/runbook', message: 'saved harbor/runbook version 01JXBBBB (merged with a change made since you read it). These records moved; cite them as they are now: HAR-1 is HAR-2001.' }),
      result({ address: 'HAR-2001', status: 'created', version: 'r1', link: 'https://hub.example.com/w/harbor/decisions/HAR-2001', message: 'created HAR-2001: Berths open at dawn' }),
      result({ address: 'HAR-2002', status: 'saved', version: 'r2', link: 'https://hub.example.com/w/harbor/decisions/HAR-2002', message: 'saved HAR-2002 (status, body); last updated 2026-12-09' }),
      result({ address: 'harbor/old', status: 'unchanged', version: '01JXCCCC', link: 'https://hub.example.com/w/harbor/old', message: 'unchanged: harbor/old is still version 01JXCCCC.' }),
      result({ address: 'harbor/gone', status: 'refused', message: 'harbor/gone is not saved yet' }),
    ]);
    expect(madeThings(text)).toEqual([
      { verb: 'saved', address: 'harbor/berths', version: '01JXAAAA', link: 'https://hub.example.com/w/harbor/berths' },
      { verb: 'saved', address: 'harbor/runbook', version: '01JXBBBB', link: 'https://hub.example.com/w/harbor/runbook' },
      { verb: 'created', address: 'HAR-2001', title: 'Berths open at dawn', link: 'https://hub.example.com/w/harbor/decisions/HAR-2001' },
      { verb: 'saved', address: 'HAR-2002', link: 'https://hub.example.com/w/harbor/decisions/HAR-2002' },
    ]);
  });

  test("reads the same things from the JSON the hub's API and its MCP door answer, and none from a refusal, a read, or JSON cut short", () => {
    const saved = result({ address: 'harbor/berths', status: 'saved', version: '01JXAAAA', link: 'https://hub.example.com/w/harbor/berths', message: 'saved harbor/berths version 01JXAAAA.' });
    const refused = result({ address: 'harbor/gone', status: 'refused', link: 'https://hub.example.com/w/harbor/gone', message: 'saved harbor/gone version 1' });
    const thing = [{ verb: 'saved' as const, address: 'harbor/berths', version: '01JXAAAA', link: 'https://hub.example.com/w/harbor/berths' }];
    const api = JSON.stringify({ results: [refused, saved] });
    const door = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: changeText([saved]).text }] } });
    expect([`200 OK\n${api}`, `200 OK\n${door}`, `200 OK\nevent: message\ndata: ${door}\n`].map(madeThings)).toEqual([thing, thing, thing]);
    expect(madeThings(`200 OK\n${JSON.stringify({ address: 'harbor/berths', version: '1', text: changeText([saved]).text })}`)).toEqual([]);
    expect(madeThings(`200 OK\n${api.slice(0, -4)}`)).toEqual([]);
  });

  test('a conflict and any other answer make nothing', () => {
    expect(madeThings('conflict: 2 region(s) changed on both sides\nRead the guide first.')).toEqual([]);
  });
});

describe('readThings', () => {
  test("reads each thing a read's head or a find's thing line links, once each, as their writers write them", () => {
    const record = 'https://hub.example.com/w/harbor/decisions/HAR-2001';
    const doc = 'https://hub.example.com/w/harbor/berths';
    const text = [
      `=== HAR-2001#decision  version r1  lines 1-9 of 40${headLink(titledLink('HAR-2001', 'Berths open at [dawn]', record), record, 'body')} ===`,
      'Berths open at dawn.',
      `=== harbor/berths  version 01JX${headLink(undefined, doc, 'nodes: []')} ===`,
      `=== harbor/notes  version 01JY${headLink(undefined, 'https://hub.example.com/w/harbor/notes', 'see https://hub.example.com/w/harbor/notes')} ===`,
      '3 lines in 2 of 2 things',
      findHead('HAR-2001', titledLink('HAR-2001', 'Berths open at dawn', record), record),
      'HAR-2001:12: open at dawn',
      findHead('harbor/tides', undefined, 'https://hub.example.com/w/harbor/tides'),
      'harbor/tides:3: [the tide table](https://hub.example.com/w/harbor/table)',
    ].join('\n');
    expect(readThings(text)).toEqual([
      { address: 'HAR-2001', title: 'Berths open at (dawn)', link: record },
      { address: 'harbor/berths', link: doc },
      { address: 'harbor/tides', link: 'https://hub.example.com/w/harbor/tides' },
    ]);
  });
});
