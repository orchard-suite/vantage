/**
 * The preview hub's Sprout, for the words it writes on a page: a summary of
 * an item, the story of a change that waits, a reply on a desk's ticket, or an
 * explanation of a card. The preview has no model, so the answer is this script's own, made from the facts the hub handed it, and
 * the hub holds it to those facts as it would Sprout's.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import type { ReadAsk } from '../packages/hub/src/sprout/desk-read.ts';
import { explains } from '../packages/hub/src/sprout/explain-run.ts';
import { SUMMARY_JOB } from '../packages/hub/src/desk/summary.ts';
import { APPROVAL_JOB } from '../packages/hub/src/desk/approval-words.ts';
import { DRAFT_JOB } from '../packages/hub/src/service-desk/draft.ts';
import type { Written } from '../packages/hub/src/desk/summary-words.ts';

/** A credential no call is ever made on, so the pages that need Sprout show as they do on a hub that has it. */
export const SPROUT_ENV: Record<string, string> = { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'preview', AI_MODEL: 'claude-preview', SPROUT_HOSTED_PER_PERSON: '12' };
/** About as long as a short call takes, so the page shows its wait. */
const THINKS_MS = 2_500;

/** The first words a pattern finds in the facts. */
const read = (facts: string, what: RegExp): string => what.exec(facts)?.[1] ?? '';

/** What it says of the items the guide and the pictures show, by title. */
const SAYS: Readonly<Record<string, (facts: string) => Written>> = {
  'A clerk changes a price at the till, beside the sale': (f) => ({
    lead: 'Clerks change a price on a screen of its own, so they leave the sale while the shopper waits. This gives the till a price panel beside the sale. A clerk fixes the price there and goes on. Most of the panel is built, and the parts that are left are small.',
    pick: '',
    stands: `${read(f, /(\d+) shipped/)} of ${read(f, /Its parts: (\d+)/)} parts have shipped. ${read(f, /(\d+) ready to start/)} more are ready, and nobody is on them.`,
    way: `The spend limit is reached, so no agent starts new parts. Other work must also ship first: [${read(f, /\[(\d+)\] A clerk finds any product/)}].`,
  }),
  'The label shows the new address when a customer moves': (f) => ({
    lead: 'A label is printed from the address a customer gave with the order. When they move before it ships, the parcel goes to the old door. This makes the label read the newest address at the moment it prints.',
    pick: '',
    stands: `An agent is building it now. ${read(f, /Its checks: (\d+ of \d+) are met/)} checks are met. Still to do: a parcel already packed keeps the label it has.`,
    way: '',
  }),
};

const summary = (facts: string): Written => {
  const title = read(facts, /The work: (.+)/);
  return SAYS[title]?.(facts) ?? { lead: `${title}.`, pick: '', stands: `It is in ${read(facts, /Where it stands: ([^,\n]+)/)}.`, way: '' };
};

const SHOP = {
  lead: 'The shop is getting ready for its spring sale. On busy days in November, the sign-in cache filled up, and shoppers were signed out while they were buying. The team then decided to give sign-ins a cache of their own, one that can grow. This change makes the cache again at a bigger size, with a private path to it. It also keeps 3 copies of the website running, not 1, and lets the website read the keys of the shop. An old store of export files goes away. Nothing has run yet.',
  pick: 'The agent asks for this now so the cache is ready before the sale. A yes signs every shopper out once and deletes the old export files for good. A no keeps the small cache, so busy days can still sign shoppers out.',
  told: { a: 'deletes the old export files for good', b: 'This change makes the cache again', c: 'lets the website read the keys of the shop' },
};

/** A change nobody gave a story: what it does, and that nobody wrote down where it came from. */
const change = (facts: string): typeof SHOP | { lead: string; pick: string; told: Record<string, string> } => {
  if (/Shoppers stay signed in/.test(facts)) return SHOP;
  const musts = [...facts.matchAll(/^- ([a-z])\) ([^:\n]+): (.+)$/gm)].map(([, id, head, what]) => ({ id: id!, says: `${what!.replace(/[.,;:].*$/, '')} ${/^Gets/.test(head!) ? 'is a right this change gives' : 'goes away'}` }));
  return {
    lead: ['Nobody wrote down where this change came from.', ...musts.map((m) => `In it, ${m.says}.`), 'Nothing has run yet.'].join(' '),
    pick: 'A yes runs it as it stands. A no leaves everything as it is.',
    told: Object.fromEntries(musts.map((m) => [m.id, m.says])),
  };
};

/** A reply on a ticket: what the next step of its list has the desk say. */
const reply = (facts: string): { reply: string } => {
  const who = read(facts, /Who asked: (.+)/);
  if (/to ask again/.test(facts)) return { reply: `Hello ${who}, did you get a chance to look at this? One short answer is enough, and I will take it from there.` };
  if (/next: Red: send a new drawer/.test(facts)) return { reply: `Thank you for trying that, ${who}. A red light means the drawer has to be changed, so I am sending you a new one. Please use the till beside it until the new drawer is in. I will write again {when}.` };
  return { reply: `Thank you, ${who}. I am looking at this now, and I will write again {when}.` };
};

const ask: ReadAsk = async (req) => {
  await new Promise((r) => setTimeout(r, THINKS_MS));
  const said = req.system.endsWith(DRAFT_JOB) ? reply(req.prompt) : req.system.endsWith(SUMMARY_JOB) ? summary(req.prompt) : req.system.endsWith(APPROVAL_JOB) ? change(req.prompt) : { what: 'The work stopped to ask a person one thing.', do: 'Read the question above and pick an answer.', left: 'An agent goes on from there.' };
  return { text: JSON.stringify(said), model: req.model, usage: { input: 900, output: 120, cacheRead: 0, cacheWrite: 0 } };
};

/** Writes what people press for while the preview runs. */
export const startSprout = (t: TestApp): Promise<void> => explains(t.ctx, ask).start();
