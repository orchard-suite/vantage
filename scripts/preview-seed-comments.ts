/**
 * The preview hub's comments (VAN-5068): a deck in Beacon whose slides are
 * HTML, and Ada's four comments on two of its slides, sent to Sprout in one
 * conversation, so the message, its pictures, and the marks on the slides
 * have something to draw. The slides' parts and pictures come from the
 * renderer the preview runs.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import type { PartAnchor } from '../packages/hub/src/page-comments/contract.ts';
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import type { SentBatch } from '../packages/hub/src/page-comments/contract.ts';
import { doWork } from '../packages/hub/src/page-comments/work.ts';
import { titleFrom } from '../packages/hub/src/sprout/instructions.ts';
import { offerWork, saveDraft, sealBatch, setResults } from '../packages/hub/src/page-comments/store.ts';
import { batchMessage } from '../packages/hub/src/page-comments/text.ts';
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import { append, createConversation, type Owner } from '../packages/hub/src/sprout/store.ts';

type Call = (method: string, path: string, body?: unknown) => Promise<unknown>;

export const SLIDE_CSS = `html,body{width:1920px;height:1080px;margin:0}body{box-sizing:border-box;padding:96px 104px;background:#f4f1ea;color:#1d1b17;font:400 30px/1.45 Inter,Helvetica,Arial,sans-serif;display:flex;flex-direction:column}
.kick{font-size:24px;font-weight:600;letter-spacing:.04em;color:#2f7a4c;margin:0 0 14px}h1{font-size:68px;line-height:1.1;margin:0 0 56px;font-weight:600}
.cols{display:grid;gap:36px;flex:1;min-height:0}.two{grid-template-columns:1fr 1fr}.three{grid-template-columns:1fr 1fr 1fr}
.card{background:#fffdf8;border:2px solid #d3ccbc;border-radius:22px;padding:40px 42px}.card h2{font-size:38px;margin:0 0 20px;font-weight:600}.card p{margin:0 0 18px;color:#5c574d}
ul{margin:0;padding:0;list-style:none}li{padding:15px 0;border-top:2px solid #e3ddd0}li:first-child{border-top:0}
.note{margin-top:36px;background:#e2efe3;border-radius:16px;padding:24px 32px;color:#1b5636;font-weight:500}`;

export const slidePage = (body: string): string => `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="deck.css"><body>${body}</body>`;

export const RELEASE_SLIDES: Readonly<Record<string, string>> = {
  'slides/open.html': slidePage('<p class="kick">Beacon</p><h1>How a release reaches every store</h1><div class="cols two"><section class="card"><h2>One path</h2><p>Every change takes the same road, from the shop floor to the shelf label.</p></section><section class="card"><h2>One record</h2><p>Every step is written down where anyone can read it.</p></section></div>'),
  'slides/release.html': slidePage('<p class="kick">Today</p><h1>What a release really does</h1><div class="cols two"><section class="card"><h2>Waits for a yes</h2><ul><li>New store equipment</li><li>Anything that costs money</li></ul></section><section class="card"><h2>Live within minutes</h2><ul><li>Prices and labels</li><li>The settings of the Orders API</li><li>Which stores see a new page</li></ul></section></div><p class="note">A release is one press. What it changes depends on where it lands.</p>'),
  'slides/next.html': slidePage('<p class="kick">Next</p><h1>What it takes to get there</h1><div class="cols three"><section class="card"><h2>Works today</h2><ul><li>Prices from one place</li><li>Labels print by themselves</li></ul></section><section class="card"><h2>Switch on this week</h2><ul><li>The new shelf page</li><li>Refund notices</li></ul></section><section class="card"><h2>Still to build</h2><ul><li>A read level for store staff</li><li>Refund rules in one place</li><li>A trial run before a release</li></ul></section></div><p class="note">Two stores check a release by hand before it goes out.</p>'),
};

export const RELEASE_PAGE = `${['open', 'release', 'next'].map((id, i) => `## ${['How a release reaches every store', 'What a release really does', 'What it takes to get there'][i]} {#${id}}\n\nlayout: drawn\n\n![${id}](slides/${id}.html)\n`).join('\n')}`;

/** A part of a slide by its name and where it sits. */
const part = (slide: number, title: string, name: string, x: number, y: number, w: number, h: number): PartAnchor => {
  const region = { x: x / 1920, y: y / 1080, w: w / 1920, h: h / 1080 };
  return { kind: 'slide', view: 'tour', slide, region, words: name, title, parts: [{ name, region }] };
};
const RELEASE = 'What a release really does', NEXT = 'What it takes to get there';

const ASKED: readonly { readonly body: string; readonly anchor: PartAnchor }[] = [
  { body: "Shouldn't the settings of the Orders API wait for a yes first? Same for which stores see a new page. How do my agents change those for me if I have no way to approve it, and I don't want them to change a store without a plan? I will still need their help to keep the settings right as we add stores, and I want to see each change before it goes out.", anchor: part(1, RELEASE, 'Live within minutes', 978, 277, 838, 554) },
  { body: 'do this', anchor: part(2, NEXT, 'Switch on this week', 686, 277, 547, 554) },
  { body: 'do this', anchor: part(2, NEXT, 'Still to build', 1269, 277, 547, 554) },
  { body: 'Which two stores check by hand? Should we keep that, or let every store take a release the same way?', anchor: part(2, NEXT, 'Two stores check a release by hand before it goes out.', 104, 867, 1712, 91) },
];

const box = (id: string, name: string): PartAnchor => ({ kind: 'box', view: 'flow', ids: [id], names: [name] });
const DRAWN: readonly { readonly body: string; readonly anchor: PartAnchor }[] = [
  { body: 'This moved to the new cluster.', anchor: box('orders-api', 'Orders API') },
  { body: 'This goes through the queue.', anchor: { kind: 'line', view: 'flow', id: 'rel-1-0', from: 'Orders API', to: 'Payments', label: 'takes the money' } },
  { body: 'Say who owns it.', anchor: box('storefront', 'Storefront') },
  { body: 'Refunds take two days now.', anchor: box('payments', 'Payments') },
  { body: 'Add the size of each order.', anchor: box('orders-api', 'Orders API') },
  { body: 'Is this still here?', anchor: box('payments', 'Payments') },
  { body: 'Name the page it opens.', anchor: box('storefront', 'Storefront') },
];

const DIAGRAM = `title: How an order is paid
nodes:
  - { name: Storefront, type: web }
  - { name: Orders API, type: api }
  - { name: Payments, type: api }
relations:
  - { from: storefront, to: orders-api, label: places the order, tags: [pay] }
  - { from: orders-api, to: payments, label: takes the money, tags: [pay] }
views:
  - { id: flow, title: How an order is paid, question: Who takes the money?, include: { tags: [pay] } }
`;

type Results = Parameters<typeof setResults>[3];

export async function seedComments(t: TestApp, call: Call, owner: Owner, space: string): Promise<void> {
  const b64 = (s: string): string => Buffer.from(s).toString('base64');
  const assets = Object.fromEntries([['slides/deck.css', SLIDE_CSS] as const, ...Object.entries(RELEASE_SLIDES)].map(([p, s]) => [p, b64(s)]));
  /** One deck of the three slides, and where it is kept. */
  const slides = async (name: string): Promise<string> => ((await call('POST', `/workspaces/${space}/documents`, { name, yaml: `title: ${name}\nviews:\n  - { id: tour, kind: deck, title: ${name}, file: pages/tour.md }\n`, pages: { 'pages/tour.md': RELEASE_PAGE }, assets })) as { document: { slug: string } }).document.slug;
  const drawn = (await call('POST', `/workspaces/${space}/documents`, { name: 'How an order is paid', yaml: DIAGRAM })) as { document: { slug: string } };
  const p: Principal = { ...owner, subject: 'ada', teamIds: [], surface: 'browser', via: 'session' };

  let n = 0;
  /** One conversation that took a page's comments, and what came of them. */
  const sent = async (slug: string, title: string, asked: typeof ASKED, results: (b: SentBatch) => Results, reply?: (b: SentBatch) => string): Promise<SentBatch> => {
    const at = `/w/${space}/${slug}`;
    for (const c of asked) await saveDraft(t.ctx.db, owner, `seedcomment${++n}`, { page: at, title, address: `${space}/${slug}`, anchor: c.anchor, body: c.body, pictures: [] });
    const talk = await createConversation(t.ctx.db, owner, '', SHARED_HOST);
    const batch = (await sealBatch(t.ctx.db, owner, at, talk.id, undefined))!;
    await append(t.ctx.db, talk.id, [
      { kind: 'titled', title: titleFrom(batchMessage(batch)) },
      { kind: 'sent', id: `msg_seed_comments_${n}`, text: batchMessage(batch) },
      ...(reply ? [{ kind: 'turn.started' as const, turn: `turn_seed_${n}`, model: 'claude-model' }, { kind: 'text' as const, turn: `turn_seed_${n}`, block: 0, delta: reply(batch) }, { kind: 'turn.ended' as const, turn: `turn_seed_${n}`, outcome: 'done' as const, model: 'claude-model', tokens: { input: 2100, output: 180, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.04, ms: 6200 }] : []),
      { kind: 'state' as const, state: 'done' as const },
    ]);
    await setResults(t.ctx.db, owner.userId, batch.id, results(batch));
    return batch;
  };

  const deck = await slides('How a release works');
  const work = ['A read level for store staff', 'Refund rules in one place', 'A trial run before a release'];
  await sent(await slides('How a release starts'), 'How a release starts', ASKED, () => []);
  await sent(drawn.document.slug, 'How an order is paid', DRAWN, () => [{ n: 1, result: 'changed', answer: 'It says the new cluster now.' }, { n: 6, result: 'needs-you', answer: 'It is, but nothing calls it. Take it off?' }]);
  const last = await sent(
    deck,
    'How a release works',
    ASKED,
    () => [
      { n: 2, result: 'changed', answer: 'Sprout switched both on.' },
      { n: 4, result: 'answered', answer: 'The two busiest. Once a trial run exists, both can take a release like the rest.' },
    ],
    (b) => `[2](comments/${b.id}#2)[3](comments/${b.id}#3)Both lists are now work, and the slide says so.\n\n[1](comments/${b.id}#1)Should a change to either one wait for your yes?`,
  );
  await offerWork(t.ctx.db, owner.userId, last.comments[0]!.id, [{ title: 'Changes to the Orders API settings wait for a yes', done: ['A change to the settings waits for a yes.'], kind: 'BCD' }]);
  await setResults(t.ctx.db, owner.userId, last.id, [{ n: 1, result: 'needs-you', answer: 'Yes, both should wait. This needs a builder.' }]);
  await doWork(t.ctx, p, last, last.comments[2]!, work.map((title, i) => ({ title, done: [`${title} is live.`], kind: 'BCD', ...(i === 2 ? { after: [1] } : {}) })), true).catch((err: unknown) => console.warn('the comments seed filed no work:', err));
}

/** Sends what is for a running slide renderer to it; anything else goes on to `next`. */
export function rendererEndpoint(renderer: string | undefined, next: typeof fetch): typeof fetch {
  if (!renderer) return next;
  return Object.assign((input: string | URL | Request, init?: RequestInit) => (String(input instanceof Request ? input.url : input).startsWith(renderer) ? fetch(input, init) : next(input, init)), { preconnect: () => undefined });
}
