import { withDom } from '../testing/dom.ts';
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { FloorRun } from '../../../hub/src/floor/read.ts';
import { ActsContext } from '../lib/acts.tsx';
import { drawIn } from '../testing/frame.tsx';
import { RUN, RUN_AT } from '../testing/floor-runs.ts';
import { settle, wire, withWire } from '../testing/wire.ts';
import { FloorCard } from './floor-card.tsx';

withDom();
withWire();

// The card reads the clock; the run started 41 minutes before it, however long the suite takes to get here.
beforeAll(() => setSystemTime(Date.parse(RUN_AT) + 41 * 60_000));
afterAll(() => setSystemTime());

const card = (r: FloorRun, refresh: () => Promise<void> = async () => undefined): HTMLElement =>
  drawIn(
    <ActsContext.Provider value={{ act: () => undefined, say: () => undefined, refresh }}>
      <FloorCard r={r} reader="u1" />
    </ActsContext.Provider>,
  ).container;
const button = (c: HTMLElement, text: string): HTMLButtonElement | undefined => [...c.querySelectorAll('button')].find((b) => b.textContent === text);

describe('the Floor card', () => {
  test('a working run: face, key chip, last act, time, spend, Steer and Stop', () => {
    const c = card(RUN);
    expect(c.querySelector('.fcard[data-run=run-a] .ag-face')).not.toBeNull();
    expect(c.querySelector('.on .key')?.getAttribute('href')).toBe('/w/beacon/work/BCN-1');
    expect(c.querySelector('.now b')?.textContent).toBe('Moved todo → doing');
    expect(c.querySelector('.fc-took')?.textContent).toContain('41 m');
    expect(c.querySelector('.meter')?.textContent).toBe('$1.12 spent');
    expect(button(c, 'Steer')).toBeDefined();
    expect(button(c, 'Stop')).toBeDefined();
    expect(button(c, 'Resume')).toBeUndefined();
  });

  test('a last act on another item than the one it holds names that item', () => {
    const c = card({ ...RUN, last: { what: 'released: the run finished its work on it', key: 'BCN-7', workspace: 'beacon', at: RUN_AT } });
    expect(c.querySelector('.now')?.textContent).toStartWith('Last, on BCN-7: released: the run finished its work on it at');
    expect(c.querySelector('.now .key')?.getAttribute('href')).toBe('/w/beacon/work/BCN-7');
  });

  test('a stopped run offers Resume while it beats, and only its page once it has ended', () => {
    const stopped: FloorRun = { ...RUN, state: 'stopped', claimed: false, stop: { how: 'stopped', by: 'Ada Example', at: RUN_AT, resumable: true } };
    const c = card(stopped);
    expect(button(c, 'Resume')).toBeDefined();
    expect(c.querySelector('.now b')?.textContent).toBe('Ada Example');
    const gone = card({ ...stopped, live: false, stop: { how: 'exited', at: RUN_AT, resumable: false } });
    expect(gone.querySelectorAll('button')).toHaveLength(0);
    expect(gone.querySelector('.fact a')?.textContent).toBe("See the agent's work");
  });

  test('Stop posts to the run, says so, and reads the page again; Steer sends its words', async () => {
    let refreshed = 0;
    const sent = wire(() => ({}));
    const c = card(RUN, async () => void refreshed++);
    fireEvent.click(button(c, 'Stop')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/runs/run-a/stop', method: 'POST' });
    expect(c.querySelector('.fc-say')?.textContent).toBe('Stopped.');
    expect(refreshed).toBe(1);
    fireEvent.click(button(c, 'Steer')!);
    fireEvent.change(c.querySelector('.steer input')!, { target: { value: 'Cache only reads' } });
    fireEvent.submit(c.querySelector('.steer')!);
    await settle();
    expect(sent[1]).toEqual({ url: '/api/v1/runs/run-a/steer', method: 'POST', body: { text: 'Cache only reads' } });
    expect(c.querySelector('.fc-say')?.textContent).toBe('Sent. The agent sees it soon.');
  });
});
