/**
 * The world the cold reader's cases read: the shop of the eval worlds
 * (evals/worlds/shop.ts), where Bob works on the price cache and has asked
 * Ada, who owns it, one question. Ada is the reader: every page is read as
 * the hub serves it to her, unless a case reads it as Dee, who joined the
 * shop today and holds nothing yet.
 */
import { pageText } from '../../packages/app/src/testing/page-text.tsx';
import { createToken } from '../../packages/hub/src/auth/tokens.ts';
import { cardOn, cardText } from '../../packages/hub/src/desk/explain.ts';
import { caseHub } from '../../packages/hub/src/evals/case-hub.ts';
import { bootOf, testApp } from '../../packages/hub/src/testing.ts';
import { findItem } from '../../packages/hub/src/tracking/access.ts';
import { itemTransaction } from '../../packages/hub/src/tracking/feed.ts';
import { membersOf, namedBy } from '../../packages/hub/src/tracking/gate.ts';
import { hubLines, type HubLine } from '../../packages/hub/src/tracking/hub-question-lines.ts';
import { stateOf } from '../../packages/hub/src/tracking/kinds.ts';
import { hubAsksOf } from '../../packages/hub/src/tracking/questions.ts';
import { stateById } from '../../packages/hub/src/tracking/store.ts';
import { shop } from '../../evals/worlds/shop.ts';
import type { ColdWorld } from './case.ts';

/** Makes the world on a hub in memory; `close` ends it. */
export async function coldWorld(env: Readonly<Record<string, string>> = {}): Promise<ColdWorld & { close(): Promise<void> }> {
  const t = await testApp({ env: { ...env } });
  const hub = caseHub(t.ctx);
  const ada = await hub.as('ada');
  const made = await shop(hub, ada);
  await made.bob.call('vantage_item', {
    actions: [
      {
        item: made.cache,
        ask: '**How long should a price stay in the cache?** Prices change every Monday. The till reads them about a thousand times a day.',
        header: 'Cache life',
        why: 'The cache cannot be finished until it has a life for a price.',
        choices: [
          { label: 'An hour', line: 'Prices are never more than an hour old. The database is read a thousand times a day.' },
          { label: 'Until Monday', line: 'The database is read once a week. The cache is cleared when prices change.', pick: true, because: 'Prices change only on Mondays.' },
        ],
      },
    ],
  });
  const dee = await hub.as('dee');
  const bearer = async (userId: string) => ({ authorization: `Bearer ${(await createToken(t.ctx.db, { orgId: ada.principal.orgId, userId, kind: 'personal', name: 'cold reader' })).plaintext}` });
  const headers = { ada: await bearer(ada.userId), dee: await bearer(dee.userId) };
  return {
    t,
    hub,
    ada,
    reader: ada.principal,
    shop: made,
    async page(path, as = 'ada') {
      const r = await t.app.request(path, { headers: headers[as] });
      if (r.status !== 200) throw new Error(`${path} answered ${r.status}`);
      const boot = bootOf(await r.text());
      return pageText(boot.page, boot.frame);
    },
    async pathOf(key) {
      const url = /^url: (\S+)$/m.exec(await ada.call('vantage_read', { addresses: [key] }))?.[1];
      if (!url) throw new Error(`${key} names no page`);
      return new URL(url).pathname;
    },
    async close() {
      await hub.close();
      await t.ctx.db.close().catch(() => undefined);
    },
  };
}

/** One of the hub's own questions, asked of Ada on the saved-cart item, as the card she reads. */
export async function hubLineCard(w: ColdWorld, line: HubLine): Promise<string> {
  const p = w.reader;
  const f = await findItem(w.t.ctx, p, w.shop.cart);
  const def = f.kind.definition;
  const members = await membersOf(w.t.ctx.db, p.orgId, def);
  const q = hubLines(f.item.key, f.item.title)[line];
  await itemTransaction(w.t.ctx.db, async (tx) => {
    const s = await stateById(tx, f.item.id, true);
    if (s) await hubAsksOf(tx, p.orgId, s, [{ kind: 'user', id: w.ada.userId }], q, (x) => namedBy(def, x, members));
  });
  const now = await findItem(w.t.ctx, p, w.shop.cart);
  const asked = now.item.questions.at(-1);
  const on = asked ? await cardOn(w.t.ctx, p, now, asked.id) : undefined;
  if (!on) throw new Error(`the hub asked nothing for ${line}`);
  return cardText(now.item, stateOf(def, now.item.state)?.text ?? now.item.state, on.card);
}
