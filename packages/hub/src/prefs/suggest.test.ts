/** Suggestions on a draft quote only what the draft and the layers hold, and are charged as one small ask. */
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { suggestionsOf, suggestStanding } from './suggest.ts';

const draft = 'Answer in short bullet points.\nNever push to main.\nCall the Harbor team by its full name.';

describe('standing suggestions', () => {
  test('keep the repeats and clashes the draft holds, and drop a line the model made up', () => {
    const answer = JSON.stringify({
      repeats: [{ line: 'Answer in short bullet points.', layer: 'estate', their: 'Answer in short bullets.' }],
      clashes: [
        { line: 'Never push to main.', layer: 'domain engineering', their: 'Work on main.' },
        { line: 'Delete every record.', layer: 'estate', their: 'Never delete a record.' },
      ],
      trimmed: 'Call the Harbor team by its full name.',
    });
    expect(suggestionsOf(`Here it is:\n${answer}`, draft)).toEqual({
      repeats: [{ line: 'Answer in short bullet points.', layer: 'estate', their: 'Answer in short bullets.' }],
      clashes: [{ line: 'Never push to main.', layer: 'domain engineering', their: 'Work on main.' }],
      trimmed: 'Call the Harbor team by its full name.',
    });
  });

  test('a draft with no layer above it costs nothing, and one with layers is one ask', async () => {
    const t = await bare();
    const me = await t.bearer('ada');
    let asked = 0;
    const ask = async () => {
      asked++;
      return { text: JSON.stringify({ repeats: [], clashes: [], trimmed: draft }), model: 'claude-test', usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 } };
    };
    expect(await suggestStanding(t.ctx, me.principal, draft, [], ask)).toEqual({ repeats: [], clashes: [], trimmed: draft });
    expect(asked).toBe(0);
    await suggestStanding(t.ctx, me.principal, draft, [{ layer: 'estate', name: 'estate', text: 'Work on main.' }], ask);
    expect(asked).toBe(1);
    expect((await t.ctx.db.query<{ ask: string }>('select ask from ai_asks where user_id = $1', [me.principal.userId])).map((r) => r.ask)).toEqual(['standing']);
  });
});
