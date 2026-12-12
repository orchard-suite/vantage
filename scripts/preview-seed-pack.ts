/**
 * The preview's review round (VAN-3161). The Beacon goals kind names a
 * review due at the end of this month, so its round is open whenever the
 * preview runs, and a weekly check-in. Once the worker gave Ada's space
 * its task list, the day's pass files her asks; a job drafts each goal's
 * comment and her narrative from the record; and she writes one comment
 * herself, so the pack shows a draft beside her own words.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { dayOf } from '../packages/hub/src/day.ts';
import { fileAsks } from '../packages/hub/src/tracking/checkpoint-ask.ts';
import { askOf } from '../packages/hub/src/tracking/checkpoint-read.ts';
import { keepCheckpoint } from '../packages/hub/src/tracking/checkpoint.ts';

/** The review this month closes: the mid-year one in the first half, the year-end one in the second. */
const review = (now: Date): { id: string; name: string } => (now.getUTCMonth() < 6 ? { id: 'mid-year', name: 'Mid-year review' } : { id: 'year-end', name: 'Year-end review' });

/** The `goals:` block of the preview's goal kind, as one line of YAML. */
export function reviewYaml(now: Date): string {
  const r = review(now);
  return `goals: { checkpoints: [ { id: ${r.id}, name: ${r.name}, due: { month: ${now.getUTCMonth() + 1} }, opens: 31, system: the review system, goal: [ { id: status, name: Status, reads: percent, map: [ { from: 100, says: Completed }, { from: 70, says: On Track }, { from: 0, says: In Progress } ] }, { id: comment, name: Comment, drafted: true, ask: 'What you did, and what it changed.', max: 600 } ], person: [ { id: overall, name: Overall percent, reads: percent }, { id: story, name: Narrative, drafted: true, ask: 'The year in a paragraph.' } ] }, { id: check-in, name: Weekly check-in, every: week, goal: [ { id: confidence, name: Confidence, reads: confidence } ] } ] }`;
}

const DRAFTS = [
  'Ninety-two of a hundred stores read prices from the cache. The last eight wait on the network refit in the spring.',
  'Checkout answered in under a second at 85 of 100 stores, down from three seconds in January. The slow ones share one old till model.',
  'Forty stores print their own labels. The printers shipped two weeks late, so the rest follow next quarter.',
];

/** Files Ada's asks for today, drafts her pack as a job would, and has her write one comment herself. */
export async function seedPack(t: TestApp, ada: Principal, goalKeys: readonly string[]): Promise<void> {
  const now = new Date();
  const r = review(now);
  const round = String(now.getUTCFullYear());
  await fileAsks(t.ctx, ada.orgId, dayOf());
  const job: Principal = { ...ada, background: { kind: 'routine', ref: 'goals' } };
  for (const [i, text] of DRAFTS.entries()) await keepCheckpoint(t.ctx, job, goalKeys[i]!, { checkpoint: r.id, occurrence: round, fields: { comment: text } }, crypto.randomUUID());
  await keepCheckpoint(t.ctx, ada, goalKeys[0]!, { checkpoint: r.id, occurrence: round, fields: { comment: 'Every store but eight reads its prices from the cache now. A price change reaches the shelf in a minute, where it took a night.' } }, crypto.randomUUID());
  const ask = await askOf(t.ctx.db, ada.orgId, ada.userId, r.id, round);
  if (ask) await keepCheckpoint(t.ctx, job, ask.key, { checkpoint: r.id, fields: { story: 'Prices and checkout carried the year: both are near done, and stores feel it. Labels slipped with the printers and close next quarter.' } }, crypto.randomUUID());
}
