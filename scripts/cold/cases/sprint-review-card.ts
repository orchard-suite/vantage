import { deskOf } from '../../../packages/hub/src/desk/held.ts';
import { stageOf } from '../../../packages/hub/src/desk/stage.ts';
import { reviewSays } from '../../../packages/hub/src/review/contract.ts';
import type { ColdCase } from '../case.ts';
import { finishedSprint } from '../world.ts';

/** The one card a finished sprint puts in its owner's Inbox, with what each answer does open (VAN-3211). */
export default {
  description: "The card in Ada's Inbox that asks her to review a sprint of hers that finished.",
  what: 'card',
  text: async (w) => {
    const key = await finishedSprint(w);
    const { desk, mine } = await deskOf(w.t.ctx, w.reader, (slug) => slug);
    const row = desk.rows.find((r) => r.form === 'review' && r.key === key);
    if (!row) throw new Error(`no review of ${key} waits on its owner`);
    const s = await stageOf(w.t.ctx, w.reader, row, mine, []);
    if (s.form !== 'review') throw new Error(`the row opened a ${s.form}`);
    return [
      `Title of the card: Review ${s.review.plan}`,
      `What happened: ${s.review.plan} finished. ${reviewSays(s.review)}`,
      ...s.review.pictures.map((x) => `Picture: ${x.name}`),
      ...s.acts.map((a) => `Choice: ${a.label} (${a.result}). ${a.outcome?.before ?? ''}`),
    ].join('\n');
  },
} satisfies ColdCase;
