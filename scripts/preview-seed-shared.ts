/**
 * The preview hub's comments everyone reads (VAN-3048): a page of Ada's, a
 * deck, and a record, with a thread in each state a reader meets: one
 * Sprout answered with an edit that waits for Ada, one whose words changed
 * after it was written, one just opened, and one settled with what came of
 * it. People write theirs through the hub's API; Sprout's replies go
 * through the one function its own tool calls.
 */
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import type { Actor } from '../packages/hub/src/comments.ts';
import type { MentionScope } from '../packages/hub/src/mentions.ts';
import { recordMentionScope } from '../packages/hub/src/mentions.ts';
import type { PassageAnchor } from '../packages/hub/src/page-comments/contract.ts';
import { postShared } from '../packages/hub/src/page-comments/post.ts';
import { patch } from '../packages/hub/src/text/change.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
interface Reader {
  readonly headers: Headers;
  readonly email: string;
  readonly principal: Principal;
}

const OPENING = `# Opening a store

The first hour decides the day. Do these in order, and call the desk when one does not work.

## Before the doors open

Turn on every till and wait for the green light. A till with a red light did not get its prices overnight.

Count the cash in each drawer. Write the total on the sheet by the safe.

## Returns and refunds

A return takes two days to reach the shopper's card. Give them the printed slip, and keep a copy in the blue folder.

A refund over 100 dollars needs a second person to press Approve.

## When the power goes out

Move the cold goods first. The backup runs the lights and two tills for one hour.
`;

const passage = (text: string): PassageAnchor => ({ kind: 'passage', text, start: OPENING.indexOf(text), end: OPENING.indexOf(text) + text.length, prefix: '', suffix: '' });

export async function seedShared(t: TestApp, call: Call, who: { readonly ada: Reader; readonly sam: Reader; readonly bob: Reader }, space: { readonly id: string; readonly slug: string }): Promise<void> {
  const { ada, sam, bob } = who;
  const make = async (name: string, kind: string, text: string) => ((await call(ada.headers, 'POST', `/workspaces/${space.slug}/documents`, { name, yaml: `title: ${name}\nviews:\n  - { id: main, kind: ${kind}, title: ${name}, file: pages/main.md }\n`, pages: { 'pages/main.md': text } })) as { document: { id: string; slug: string } }).document;
  const say = async (by: Reader, on: string, body: Record<string, unknown>): Promise<string> => ((await call(by.headers, 'POST', `${on}/comments`, body)) as { id: string }).id;
  const sprout = (by: Reader, scope: MentionScope, replyTo: string, text: string, edit?: { old: string; new: string }) => {
    const actor: Actor = { orgId: by.principal.orgId, userId: by.principal.userId, who: 'sprout', surface: 'mcp', agent: 'sprout' };
    return postShared(t.ctx, by.principal, actor, scope, { text, replyTo, ...(edit ? { edit } : {}) });
  };

  const guide = await make('Opening a store', 'doc', OPENING);
  const on = `/workspaces/${space.slug}/documents/${guide.slug}`;
  const scope: MentionScope = { workspace: space, document: { ...guide, name: 'Opening a store' } };
  const refund = await say(sam, on, { view: 'main', anchor: passage("A return takes two days to reach the shopper's card."), text: '@Sprout the bank changed this in the spring. Is two days still right?' });
  await sprout(sam, scope, refund, 'No. The bank takes five days since April. Here is the line with the new time.', { old: "A return takes two days to reach the shopper's card.", new: "A return takes five days to reach the shopper's card." });
  const hour = await say(bob, on, { view: 'main', anchor: passage('two tills for one hour'), text: 'We timed it last week and got 40 minutes.' });
  await say(sam, on, { view: 'main', anchor: passage('the sheet by the safe'), text: `<@${ada.email}> the sheet moved to the desk. Should we say so?` });
  const slip = await say(sam, on, { view: 'main', anchor: passage('keep a copy in the blue folder'), text: 'Which folder is it at the small stores?' });
  await say(ada, on, { replyTo: slip, text: 'The same blue one. It hangs behind the till.' });
  await call(ada.headers, 'POST', `${on}/comments/${slip}/resolve`, { resolved: true, note: 'Every store has the blue folder' });
  await patch(t.ctx, ada.principal, [{ address: `${space.slug}/${guide.slug}/pages/main.md`, old: 'the lights and two tills for one hour', new: 'the lights and one till for 40 minutes' }], { message: 'What the backup really runs', surface: 'browser' });
  await say(ada, on, { replyTo: hour, text: 'Thank you. The page says 40 minutes now, for one till.' });

  const deck = await make('Store opening talk', 'deck', '## Why the first hour counts\n\nMost lost sales happen before ten.\n\n## Three things to check\n\nTills, cash, and cold goods.\n');
  await say(bob, `/workspaces/${space.slug}/documents/${deck.slug}`, { anchor: { kind: 'slide', view: 'main', slide: 1, id: 'three-things-to-check', region: { x: 0, y: 0, w: 1, h: 1 }, words: 'Tills, cash, and cold goods.', title: 'Three things to check', whole: true }, text: 'Can we add the front door to this list?' });

  const { decision } = (await call(ada.headers, 'POST', '/registries/BEA/decisions', { category: 3, decidedOn: '2026-11-24', title: 'Every store opens from one checklist', context: 'Each store kept a list of its own, and new staff learned a different one each time.', decision: 'Every store opens from the checklist on the Opening a store page. A store may add a step, and never takes one away.', consequences: 'The page has one owner, who answers for it.', deciders: [ada.email] })) as { decision: { ref: string } };
  const rule = await say(bob, `/decisions/${decision.ref}`, { anchor: { ...passage('A store may add a step'), start: 0, end: 22 }, text: '@Sprout who approves a step a store adds?' });
  await sprout(bob, await recordMentionScope(t.ctx, bob.principal, decision.ref, 'viewer'), rule, 'The record does not say. The page has one owner, so the owner is the natural person to approve it.');
}
