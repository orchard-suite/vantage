/** Every text vantage_item takes says who reads it, so a new kind of message cannot reach a person unread (VAN-0014 point 5). The fields are item-tool.ts's, named here so a change to them runs this. */
import { expect, test } from 'bun:test';
import { ITEM_READERS, itemTexts, textsOf, withTexts } from './item-readers.ts';

test('every text field an agent can send says who reads it, and no declared field is gone', () => {
  const sent = itemTexts();
  expect([...sent.keys()].filter((f) => !(f in ITEM_READERS)).map((f) => `${f}: say who reads it in item-readers.ts`)).toEqual([]);
  expect(Object.keys(ITEM_READERS).filter((f) => !sent.has(f))).toEqual([]);
});

test('the texts of an action come out by their declared paths, and other words go back in their places alone', () => {
  const sent = { item: 'SHOP-1', ask: 'Which?', choices: [{ label: 'A', line: 'one', pick: true }], suggest: { why: { estimate: 'small' } } };
  const texts = textsOf(sent);
  expect(texts.map((t) => [t.at, t.path])).toEqual([['item', 'item'], ['ask', 'ask'], ['choices.0.label', 'choices.*.label'], ['choices.0.line', 'choices.*.line'], ['suggest.why.estimate', 'suggest.why.*']]);
  expect(withTexts(sent, new Map([['choices.0.line', 'two'], ['suggest.why.estimate', 'a day']]))).toEqual({ ...sent, choices: [{ label: 'A', line: 'two', pick: true }], suggest: { why: { estimate: 'a day' } } });
});
