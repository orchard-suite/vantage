/**
 * The preview hub's stopped items (preview-hub.ts calls it): five parts
 * agents tried and did not finish, each asking Ada the hub's own question,
 * so her Inbox stacks them into one card (VAN-5044). The hub asks in its
 * own write, as it does when a run stops for good.
 */
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { stoppedQuestion } from '../packages/hub/src/tracking/hub-questions.ts';
import { kindById } from '../packages/hub/src/tracking/kinds.ts';
import { hubAsksOf } from '../packages/hub/src/tracking/questions.ts';
import { membersOf, namedBy } from '../packages/hub/src/tracking/gate.ts';
import { stateById } from '../packages/hub/src/tracking/store.ts';

const STOPS: readonly (readonly [title: string, tries: number, last: string])[] = [
  ['Print the shelf labels from a phone', 3, 'The label printer refused the build host.'],
  ['Count the gift cards each store sold', 2, 'It stopped checking in, so the hub let go of the work for it.'],
  ['Send the shift plan the night before', 3, 'The runner restarted while it worked.'],
  ['Read a receipt number with the camera', 2, 'It ended its turn too soon.'],
  ['Show the queue at every checkout', 2, 'The runner restarted while it worked.'],
];

/** `make` files a part of Ada's and answers its key; `order` names the order that carried them, as a reader sees it. */
export async function seedStops(t: TestApp, ada: { readonly id: string }, make: (title: string) => Promise<string>, order: string): Promise<void> {
  for (const [title, tries, last] of STOPS) {
    const key = await make(title);
    await t.ctx.db.transaction(async (tx) => {
      const rows = await tx.query<{ id: string }>('select id from item_rows where org_id = $1 and key = $2', [DEFAULT_ORG, key]);
      const before = rows[0] && (await stateById(tx, rows[0].id, true));
      const kind = before && (await kindById(tx, before.kindId));
      if (!before || !kind) throw new Error(`no item ${key} to stop`);
      const members = await membersOf(tx, DEFAULT_ORG, kind.definition);
      await hubAsksOf(tx, DEFAULT_ORG, before, [{ kind: 'user', id: ada.id }], stoppedQuestion(order, `${key} (${title})`, tries, [`Dec 14, 2:05 PM: ${last}`]), (x) => namedBy(kind.definition, x, members));
    });
  }
}
