/** A Sprout turn a person started joins their journal's waiting turns when it ends; a turn the hub started does not (JNL-5002). */
import { describe, expect, test } from 'bun:test';
import { ended, rig } from './run-rig.ts';
import { enqueue } from './store.ts';
import { blockStart, done, messageStart, textDelta, until, type Step } from './testing.ts';

const answering =
  (text: string): Step =>
  async ({ say }) => {
    say(messageStart());
    say(blockStart(0, 'text'));
    say(textDelta(0, text));
    say(done(0.01));
  };

describe("a Sprout turn and the person's journal", () => {
  test("a finished turn the person started waits for their journal job with their words and Sprout's answer", async () => {
    const r = await rig([answering('The orders ship Friday.'), answering('Scheduled reply.')]);
    await enqueue(r.ctx.db, r.row.id, 'When do the orders ship?');
    await r.run.pump();
    await r.until(ended(1));
    const turns = await until(
      () => r.ctx.db.query<{ source: string; conversation: string; words: string; state: string }>('select source, conversation, words, state from journal_turns'),
      (rows) => rows.length > 0,
    );
    expect(turns).toEqual([{ source: 'sprout', conversation: r.row.id, words: 'Person: When do the orders ship?\n\nAgent: The orders ship Friday.', state: 'waiting' }]);
    // A turn the hub started on a schedule is not the person's.
    await enqueue(r.ctx.db, r.row.id, 'The morning check', { scheduled: true });
    await r.run.pump();
    await r.until(ended(2));
    await Bun.sleep(50);
    expect(await r.ctx.db.query('select id from journal_turns')).toHaveLength(1);
    await r.run.close();
    await r.ctx.db.close();
  });
});
