/**
 * The preview hub's approved work whose ground moved (preview-hub.ts calls
 * it): two items in a space of their own, one under four changes and one
 * under a single new rule, so the card that shows what changed and takes
 * the answer (VAN-3111) has both of its shapes.
 */
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { updateDecision } from '../packages/hub/src/decisions/write.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const KIND = 'title: Refund work\nkind: { prefix: RFW, name: Refund work, base: agentic-work, parts: [RFW] }\nviews: []\n';

/** `scope` is the scope whose rules bind the space. */
export async function seedChanged(t: TestApp, call: Call, ada: { readonly headers: Headers; readonly principal: Principal; readonly email: string }, scope: string): Promise<void> {
  const db = t.ctx.db;
  const { slug, id: space } = (await call(ada.headers, 'POST', '/workspaces', { name: 'Refund lab' })) as { slug: string; id: string };
  await db.query('update workspaces set scope = $2 where id = $1 or slug = $3', [space ?? '', scope, slug]);
  await call(ada.headers, 'POST', `/workspaces/${slug}/documents`, { name: 'Refund work', yaml: KIND });
  await call(ada.headers, 'POST', `/workspaces/${slug}/registries`, { prefix: 'RFD', name: 'Refund decisions' });
  const record = async (title: string, decision: string, line?: string): Promise<string> =>
    ((await call(ada.headers, 'POST', '/registries/RFD/decisions', { category: 2, decidedOn: '2026-11-24', context: 'Why it was needed.', consequences: 'What follows.', deciders: [ada.email], title, decision, ...(line ? { position: { line, binding: 'must', binds: ['agents', 'systems'] } } : {}) })) as { decision: { ref: string } }).decision.ref;
  const approved = async (title: string, link: string | undefined, minutes: number): Promise<string> => {
    const { key } = (await call(ada.headers, 'PUT', '/items', { kind: 'RFW', title, owner: ada.email, delegate: true, labels: { size: 'small' }, body: `${title}, so a shopper is not left to wonder.\n\n## Done when\n\n- A shopper sees it on their own order.\n` })) as { key: string };
    if (link) await call(ada.headers, 'POST', `/items/${key}/links`, { rel: 'decision', target: link });
    for (const to of ['shaping', 'ready']) await call(ada.headers, 'POST', `/items/${key}/move`, { to });
    // The approval sits before the changes by as long as a person would wait.
    await db.query("update item_rows set footing = jsonb_set(footing, '{at}', to_jsonb(to_char(now() at time zone 'utc' - make_interval(mins => $2), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))) where key = $1", [key, minutes]);
    return key;
  };
  const back = (ref: string, days: number) =>
    db.query("with d as (update decisions set accepted_at = accepted_at - make_interval(days => $2) where number = $1 and registry_id = (select id from decision_registries where prefix = 'RFD') returning id) update decision_revisions set created_at = created_at - make_interval(days => $2) where decision_id in (select id from d)", [Number(ref.split('-')[1]), days]);

  const ledger = await record('Every refund goes through the ledger', '1. A refund is one entry in the ledger.\n2. Its receipt is printed at the till and may go to the shopper by mail when a clerk asks for it.\n3. Nobody edits an entry.');
  const settle = await record('A refund settles fast', 'A refund settles in a day.', 'A refund settles in a day, after the clerk who took the return reads it, and never twice');
  await approved('Show a shopper where their refund is', ledger, 60 * 24 * 9);
  await updateDecision(t.ctx, ada.principal, ledger, { decision: '1. A refund is one entry in the ledger.\n2. Its receipt is printed at the till, within the limits the print rules set.\n3. Nobody edits an entry.', message: 'print rules hold the receipt' }, 'author', { ruled: true });
  await updateDecision(t.ctx, ada.principal, settle, { position: { line: 'A refund settles in an hour, after the clerk who took the return reads it, and never twice', binding: 'must', binds: ['agents', 'systems'] }, message: 'an hour is enough' }, 'author', { ruled: true });
  const audit = await record('Every refund can be traced to the person who gave it', 'Each refund names its clerk.', 'Every refund keeps the name of the clerk who gave it, for as long as the ledger keeps the entry');
  await back(ledger, 3);
  await back(settle, 1);
  await back(audit, 7);
  await approved('Tell a shopper the moment their refund lands', undefined, 43);
  await record("Only the refund team's agents may read card numbers, until the old till is gone", 'Card numbers are read by one team.', "Only the refund team's own agents may read a card number, one at a time, until the old till is retired");
}
