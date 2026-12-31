import { expect, test } from 'bun:test';
import { encodeMentions, mentionQuery } from './mention.ts';

test('a mention starts only at an @ that opens a word, and a picked name becomes its own id, the longer name winning', () => {
  // an @ at the start or after a space starts a mention, up to the caret
  {
    expect(mentionQuery('hi @se', 6)).toEqual({ start: 3, query: 'se' });
    expect(mentionQuery('@', 1)).toEqual({ start: 0, query: '' });
    expect(mentionQuery('ask @First R', 12)).toEqual({ start: 4, query: 'First R' });
    expect(mentionQuery('user@example.com', 16)).toBeUndefined();
    expect(mentionQuery('@first\nnext', 11)).toBeUndefined();
    expect(mentionQuery('no mention', 5)).toBeUndefined();
  }
  // a picked name becomes its id, a longer name winning over one inside it
  {
    const picked = new Map([['First', 'u9'], ['First Reader', 'u1'], ['Readwell', 'u3']]);
    expect(encodeMentions('@First Reader and @Readwell, see', picked)).toBe('<@u1> and <@u3>, see');
    // Only a whole name is a name: not the start of a longer one, and not a part of an address.
    expect(encodeMentions('@Firstly, first@Readwell.example.com and @Readwell.', picked)).toBe('@Firstly, first@Readwell.example.com and <@u3>.');
  }
});

