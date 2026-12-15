/** What the bridge tells its agent from a beat (VAN-3080, VAN-5017): what it took back, and what people said and did to its run. */
import { expect, test } from 'bun:test';
import { beatNews } from './bridge.ts';

test('a stop, a resume, and a steer each reach the agent as a line before its next answer, and a quiet beat says nothing', () => {
  // a quiet beat says nothing
  {
    expect(beatNews({ back: [], taken: [] })).toBeUndefined();
  }
  // a stop, a resume, and a steer each become a line the agent reads before its next answer
  {
    const said = beatNews({ back: [], taken: [], stopped: [{ item: 'SW-1', by: 'Ada Example' }], resumed: { by: 'Ada Example', items: ['SW-1'] }, heard: [{ item: 'SW-2', by: 'Sam Sample', text: 'Keep the old reads.' }] })!;
    expect(said.split('\n')).toEqual([
      'Ada Example stopped this run on SW-1: stop working on it now, leave a note of where you stopped, and tell your person.',
      'Ada Example resumed this run: claim SW-1 again and go on where you stopped.',
      'Sam Sample steers you on SW-2: Keep the old reads.',
    ]);
  }
});

