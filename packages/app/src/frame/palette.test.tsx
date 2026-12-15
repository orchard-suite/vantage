import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { wire, withWire } from '../testing/wire.ts';
import { filterHref, phraseClause, type ListFilter } from './list-filter.ts';

withDom();
withWire();

const LIST: ListFilter = { action: '/w/harbor/work', keep: { view: 'all' }, query: 'state: review' };

describe('the palette', () => {

  test('a list adds a clause once, and a phrase of words is quoted', () => {
    expect(phraseClause('active directory')).toBe('"active directory"');
    expect(phraseClause('replica')).toBe('replica');
    expect(filterHref(LIST, 'state: review')).toBe('/w/harbor/work?view=all&query=state%3A+review');
  });
});
