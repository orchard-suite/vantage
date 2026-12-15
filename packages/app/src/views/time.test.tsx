import { expect, test } from 'bun:test';
import { hoursOf } from './time-boxes.tsx';

test('hours a person types in any common form read as the same hours', () => {
  expect([hoursOf('7.5'), hoursOf('7,5'), hoursOf('7:30'), hoursOf(''), Number.isNaN(hoursOf('soon'))]).toEqual([7.5, 7.5, 7.5, 0, true]);
});
