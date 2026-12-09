import { describe, expect, test } from 'bun:test';
import { changeText, type ChangeResult } from './change.ts';
import { madeThings } from './change-lines.ts';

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

  test('a conflict and any other answer make nothing', () => {
    expect(madeThings('conflict: 2 region(s) changed on both sides\nRead the guide first.')).toEqual([]);
  });
});
