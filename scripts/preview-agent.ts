/**
 * The agent the preview hub's chats run on: a scripted one, since the
 * preview holds no model. It plays the part an agent plays in each of the
 * guide's films (guide/walks), and what it says it did it does: the deck,
 * the changed slide, and the proposal are written through the hub's own
 * API. Asked anything else, it says that it has no model.
 */
import { ReferenceHost, type Act } from '../packages/host/src/index.ts';
import type { SproutModel } from '../packages/hub/src/sprout/contract.ts';
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { setResults } from '../packages/hub/src/page-comments/store.ts';
import { holdShared, shareHost } from '../packages/hub/src/sprout/shared-runtime.ts';
import { openKeys } from '../packages/hub/src/tracking/plan-refresh.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { HANDBOOK } from './preview-seed-docs.ts';
import { RELEASE_PAGE, RELEASE_SLIDES, SLIDE_CSS, slidePage } from './preview-seed-comments.ts';

type Call = (method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const b64 = (s: string): string => Buffer.from(s).toString('base64');

/** The deck a film comments on: how a price reaches a shelf, with one box that says too much. */
const LONG = 'The store system checks the new price against the last one, and when the change is bigger than one part in five it waits for the store manager to say yes on the till before it goes any further.';
const SHORT = 'A big change waits for the store manager to say yes.';
const checkSlide = (words: string): string =>
  slidePage(`<p class="kick">In the store</p><h1>A price is checked before it shows</h1><div class="cols two"><section class="card"><h2>The check</h2><p>${words}</p></section><section class="card"><h2>The label</h2><p>The shelf label prints by itself. A clerk swaps it on the next round.</p></section></div>`);
const PRICE_SLIDES: Readonly<Record<string, string>> = {
  'slides/open.html': slidePage('<p class="kick">Prices</p><h1>How a price change reaches a shelf</h1><div class="cols three"><section class="card"><h2>1. Set it</h2><p>A buyer changes the price once.</p></section><section class="card"><h2>2. Check it</h2><p>Each store checks it.</p></section><section class="card"><h2>3. Show it</h2><p>The label prints by itself.</p></section></div>'),
  'slides/check.html': checkSlide(LONG),
};
const PRICE_PAGE = '## How a price change reaches a shelf {#open}\n\nlayout: drawn\n\n![open](slides/open.html)\n\n## A price is checked before it shows {#check}\n\nlayout: drawn\n\n![check](slides/check.html)\n';
const PRICE_DECK = 'How a price change reaches a shelf';
const RELEASE_DECK = 'How a release reaches every store';

const files = (slides: Readonly<Record<string, string>>): Record<string, string> => Object.fromEntries([['slides/deck.css', SLIDE_CSS] as const, ...Object.entries(slides)].map(([p, s]) => [p, b64(s)]));
const deckYaml = (title: string): string => `title: ${title}\nviews:\n  - { id: tour, kind: deck, title: ${title}, file: pages/tour.md }\n`;

export interface Stage {
  readonly t: TestApp;
  readonly admin: Principal;
  /** The hub's API as the person the preview signs in, on her agent's token. */
  readonly call: Call;
  /** The space the decks go to. */
  readonly decks: string;
}

/** What the films need that no page of the preview shows by itself. */
export async function seedStage(s: Stage): Promise<void> {
  await s.call('POST', `/workspaces/${s.decks}/documents`, { name: PRICE_DECK, yaml: deckYaml(PRICE_DECK), pages: { 'pages/tour.md': PRICE_PAGE }, assets: files(PRICE_SLIDES) });
}

/** Has something explained as a deck. */
async function* explain(s: Stage): AsyncGenerator<Act> {
  yield { wait: 500 };
  yield { tool: 'mcp__vantage__vantage_find', input: { q: 'release process' }, output: 'platform/release-process: 6 lines' };
  yield { tool: 'mcp__vantage__vantage_read', input: { address: 'platform/release-process' }, output: 'Every change takes the same road.' };
  const made = (await s.call('POST', `/workspaces/${s.decks}/documents`, { name: RELEASE_DECK, yaml: deckYaml(RELEASE_DECK), pages: { 'pages/tour.md': RELEASE_PAGE }, assets: files(RELEASE_SLIDES) })) as { document: { slug: string } };
  const at = `/w/${s.decks}/${made.document.slug}`;
  yield { tool: 'mcp__vantage__vantage_write', input: { address: `${s.decks}/${made.document.slug}` }, output: `Saved ${at}` };
  yield { say: `I made three slides for the store managers: [${RELEASE_DECK}](${at}).\n\nThey say what a release does, what waits for a yes, and what is still to come. See something off? Press **Comment** under a slide and point at it.` };
}

/** Answers the comments sent on a thing of the guide: the price deck's long box says it short, and the handbook names its channel. */
async function* comments(s: Stage, words: string): AsyncGenerator<Act> {
  const batch = /comments\/(cmb_\w+|[\w-]+)`/.exec(words)?.[1];
  const slug = /\]\((\/w\/[^/]+\/([^/)?#]+))/.exec(words)?.[2];
  if (!batch || !slug) return yield { say: 'I could not find that comment.' };
  yield { tool: 'mcp__vantage__vantage_read', input: { address: `comments/${batch}` }, output: 'One comment.' };
  const path = `/workspaces/${s.decks}/documents/${slug}`;
  const head = (await s.call('GET', path)) as { document?: { headVersionId?: string }; version?: { id: string } };
  const expectedVersion = head.version?.id ?? head.document?.headVersionId;
  const page = slug === HANDBOOK.slug;
  const change = page
    ? { pages: { [HANDBOOK.path]: HANDBOOK.text(HANDBOOK.names) }, message: 'Name the channel' }
    : { pages: { 'pages/tour.md': PRICE_PAGE }, assets: { 'slides/check.html': b64(checkSlide(SHORT)) }, message: 'Say the check in one line' };
  await s.call('PUT', `${path}/pages`, { ...change, ...(expectedVersion ? { expectedVersion } : {}) });
  yield { tool: 'mcp__vantage__vantage_patch', input: { address: `${s.decks}/${slug}/${page ? HANDBOOK.path : 'slides/check.html'}` }, output: 'Saved.' };
  await setResults(s.t.ctx.db, s.admin.userId, batch, [{ n: 1, result: 'changed', answer: `It now says: ${page ? HANDBOOK.names : SHORT}` }]);
  yield { say: page ? `[1](comments/${batch}#1) names the channel now.` : `[1](comments/${batch}#1) is one short line now.` };
}

/** Reads a plan again, and proposes the order its work goes in. */
async function* refresh(s: Stage, conversation: string): AsyncGenerator<Act> {
  const [plan] = await s.t.ctx.db.query<{ id: string; key: string; slug: string }>('select i.id, i.key, w.slug from sprout_conversations c join items i on i.id = c.item_id join workspaces w on w.id = i.workspace_id where c.id = $1', [conversation]);
  if (!plan) return yield { say: 'I could not find that plan.' };
  const keys = await openKeys(s.t.ctx, s.admin, plan.id);
  yield { wait: 700 };
  for (const [i, k] of keys.entries()) {
    yield { say: `${i ? '\n' : ''}${k}: stands.\n` };
    yield { wait: 900 };
  }
  const body = `Every item stands. One goes first, since the others build on it.\n\n\`\`\`proposal\nreason: Every item stands, and one goes first.\nrefresh: { plan: ${plan.key}, read: [${keys.join(', ')}], causes: [] }\nchanges:\n  - { id: c1, do: link, item: ${keys[0]}, rel: waits-on, target: ${keys.at(-1)}, why: It builds on it. }\n  - { id: c2, do: arrange, plan: ${plan.key}, items: [${[...keys].reverse().join(', ')}], why: What the others build on goes first. }\n\`\`\`\n`;
  await s.call('PUT', '/items', { kind: `${plan.slug}/work/proposals`, title: 'What the other price work needs is built first', body });
  yield { say: '\nEvery item stands. I put them in a better order: one goes first, since the others build on it. Look at the changes on the plan and press Apply.' };
}

/** Longer than anyone looks at a preview. */
const WORKS_MS = 12 * 3_600_000;

/** Builds an item it was handed. It stays at work, since a screen of an item someone just started shows an agent on it. */
async function* build(): AsyncGenerator<Act> {
  yield { say: 'I read the item. I start with the one line of Done when that says how you will know, and I ask you here if I get stuck.\n' };
  yield { wait: WORKS_MS };
  yield { say: `\n${NO_MODEL}` };
}

/** Answers the question the guide's practice asks. */
async function* late(): AsyncGenerator<Act> {
  yield { say: 'One milestone is at risk: Desk beta. The forecast lands after its date. Three items on its way wait for your answer, so start with those.' };
}

/** Writes a prompt others can run, as Sprout does when a person asks for one. */
async function* prompt(): AsyncGenerator<Act> {
  yield { wait: 400 };
  yield { say: 'Here it is. Press the button to try it, or copy it into the runbook.\n\n```prompt Find what filled the disk\nLook at the disks on store-1 and store-2 for the last 7 days.\nTell me which folder grew the most and when it started.\nDo not delete anything.\n```\n' };
}

const NO_MODEL = 'This is a preview. It has no model behind it, so I can only show you around.';

function play(s: Stage, words: string, conversation: string): AsyncIterable<Act> {
  if (/Read this plan again\.\s*$/.test(words)) return refresh(s, conversation);
  if (/Each comment's result is kept at/.test(words)) return comments(s, words);
  if (/as a short deck/i.test(words)) return explain(s);
  if (/what is late/i.test(words)) return late();
  if (/prompt (for|in) (the|a) (page|runbook)/i.test(words)) return prompt();
  return (async function* (): AsyncGenerator<Act> {
    yield { wait: 400 };
    if ((await s.t.ctx.db.query("select 1 from sprout_conversations where id = $1 and works = 'start'", [conversation])).length) return yield* build();
    yield { say: /what should I do first/i.test(words) ? 'Answer the two questions in your Inbox first. Three builders have stopped until you do.' : NO_MODEL };
  })();
}

const LEVELS = ['low', 'medium', 'high'] as const;

/** The models a person may pick on the preview. */
export const STAGE_MODELS: readonly SproutModel[] = [
  { value: 'opus', name: 'Opus 5.6', description: 'For hard questions', efforts: LEVELS },
  { value: 'sonnet', name: 'Sonnet 5.6', description: 'For everyday work', efforts: LEVELS },
  { value: 'haiku', name: 'Haiku 5.5', description: 'Quick, for small asks', efforts: [] },
];

/** A chat gives its place back this long after its turn, as on a real host: every film and practice is one person's, who may hold only a few open. */
const RESTS_MS = 3000;

/** Puts every chat of the preview on this agent, through the hub at `url`, for as long as the preview runs. */
export async function holdStage(s: Stage, url: string): Promise<void> {
  const token = await shareHost(s.t.ctx, s.admin);
  const start = (): ReturnType<ReferenceHost['open']> => new ReferenceHost({ person: '', can: ['model', 'effort', 'switch'], idleMs: RESTS_MS, play: (words, conversation) => play(s, words, conversation) }).open();
  void holdShared({ url, token, start, signal: new AbortController().signal });
}
