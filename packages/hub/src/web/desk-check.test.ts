/** A check card reads what done means from the item's Done when bullets (VAN-0009); the app draws the card. */
import { describe, expect, test } from 'bun:test';
import { criteriaLines } from '../tracking/criteria.ts';

const BODY = `From SHOP-2001.

## Done when

- The cache warms on deploy.
- Pages load in under a **second**.

## Notes

- not a done line
`;

describe('a check card', () => {
  test('reads the Done when bullets and nothing after them', () => {
    expect(criteriaLines(BODY)).toEqual(['The cache warms on deploy.', 'Pages load in under a second.']);
    expect(criteriaLines('No sections here.')).toEqual([]);
  });
});
