import { describe, expect, test } from 'bun:test';
import { createFreshSessionArms, isClearComposerCommand } from './fresh-session.ts';

describe('a fresh session armed by /clear', () => {
  test('is kept for its conversation alone, and a send takes back only the arm it read', () => {
    let clock = 1;
    const arms = createFreshSessionArms(() => clock++);
    let told = 0;
    arms.subscribe(() => told++);
    arms.arm('c1');
    expect(arms.read('c1')).toBe(1);
    expect(arms.read('c2')).toBeUndefined();
    // Armed again while a send was on its way: that send's arm is not this one.
    arms.arm('c1');
    arms.disarm('c1', 1);
    expect(arms.read('c1')).toBe(2);
    arms.disarm('c1');
    expect(arms.read('c1')).toBeUndefined();
    arms.disarm('c1');
    expect(told).toBe(3);
  });

  test('/clear is the command only as the whole message', () => {
    expect(isClearComposerCommand('/clear')).toBe(true);
    expect(isClearComposerCommand('  /CLEAR \n')).toBe(true);
    expect(isClearComposerCommand('/clear the dock')).toBe(false);
    expect(isClearComposerCommand('/clearly')).toBe(false);
    expect(isClearComposerCommand('please /clear')).toBe(false);
  });
});
