/**
 * What an item asks of the reader, in a sentence or two, for the summary
 * Sprout writes of it (desk/summary.ts). The summary is one for everyone, so
 * this part is the hub's own: worked out from the page's one card and the
 * steps in the item's way, for this reader, with no model, and true again
 * each time the page is read.
 */
import { escapeHtml } from './html.ts';
import type { CardRow, ItemFacts, OneCard } from './item-acts.ts';
import { headerOf, list } from './item-epic.ts';
import type { StartStep } from './item-start.ts';

export const NOTHING = 'Nothing right now.';
/** How many things are named before the rest are counted. */
const NAMED = 3;

const dot = (s: string): string => (/[.!?](<\/a>)?$/.test(s) ? s : `${s}.`);
interface Asked {
  readonly header: string;
  readonly text: string;
}

/** Things by name, the first few of them, then how many more. */
const some = (all: readonly string[]): string => list(all.length > NAMED + 1 ? [...all.slice(0, NAMED), `${all.length - NAMED} more`] : all);

/** One of the reader's own steps on other work, as a link where it is done. */
function linkOf(s: StartStep): string {
  const words = escapeHtml(headerOf(s));
  return s.open ? `<a href="${escapeHtml(s.open.href)}">${words}</a>` : words;
}

/** The reader's own steps on other work: what they do with their hands, what they answer, then the rest, each in its own words. */
function elsewhere(all: readonly StartStep[]): string[] {
  const asked = all.filter((s) => s.card && s.id.startsWith('q:'));
  const steps = asked.filter((s) => s.card!.step);
  const answers = asked.filter((s) => !s.card!.step);
  const rest = all.filter((s) => !asked.includes(s));
  return [
    ...(steps.length ? [`${steps.length === 1 ? 'One step is' : `${steps.length} steps are`} yours: ${some(steps.map(linkOf))}`] : []),
    ...(answers.length ? [`${answers.length === 1 ? 'One question waits' : `${answers.length} questions wait`} for your answer, on ${some(answers.map((s) => s.html.replace(/^Answer the question on /, '')))}`] : []),
    ...(rest.length ? [some(rest.map((s) => (s.id.startsWith('w:') ? `Start ${s.html}` : s.html)))] : []),
  ].map(dot);
}

/** What the item itself asks of the reader, which its card below holds. */
function here(m: Pick<ItemFacts, 'agents' | 'author'>, card: CardSays): string | undefined {
  const words = (all: readonly Asked[]): string => escapeHtml(dot(some(all.map((c) => headerOf({ card: c })))));
  const q = m.agents?.runs.question;
  const more = m.agents?.runs.more ?? [];
  if (q && more.length && card.at === 'answer') return `It waits on each of these, on the card below: ${words([q, ...more].flatMap((x) => (x.steps?.length ? x.steps.map((s) => ({ header: 'Step', text: s.text })) : [x])))}`;
  if (q && card.at === 'step') {
    const all = q.steps && q.steps.length > 1 ? q.steps.map((s) => ({ header: 'Step', text: s.text })) : [q];
    return `${all.length > 1 ? `${all.length} steps are` : 'One step is'} yours, on the card below: ${words(all)}`;
  }
  if (q && card.at === 'answer') return `Answer the question on the card below: ${words([q])}`;
  const approvals = m.agents?.runs.approvals ?? [];
  if (approvals.length) return `Give your approval on the card below: ${words(approvals)}`;
  if (card.pill.look === 'ask') return `${escapeHtml(dot(card.say))}${card.rows.length ? ` ${dot(some(card.rows.map((r) => r.html)))}` : ''}`;
  if (card.pill.look === 'stop' && m.author) return 'It stopped. The card below has what you can do about it.';
  return undefined;
}

type CardSays = Pick<OneCard, 'at' | 'pill' | 'say' | 'bar'> & { readonly rows: readonly Pick<CardRow, 'html'>[] };

/** What the reader does next, as HTML with its links; "Nothing right now." when nothing waits on them. A goal is reached by the work under it, so its start is no act of theirs. */
export function todoOf(m: Pick<ItemFacts, 'agents' | 'blockers' | 'author' | 'goal' | 'owner' | 'me'>, card: CardSays): string {
  // Work in line starts by itself, and so does what it waits on: none of it is the reader's to start.
  // A start that brings in what is in its way starts the rest too.
  const brings = card.bar.some((b) => b.kind === 'chain');
  const steps = elsewhere((m.blockers?.steps ?? []).filter((s) => s.yours && !((card.at === 'in-line' || brings) && s.id.startsWith('w:'))));
  // A card about other work names the reader's steps there in its rows, so they are said once.
  const own = steps.length && card.rows.length ? undefined : here(m, card);
  const said = [...(own ? [own] : []), ...steps];
  if (said.length) return said.join(' ');
  // A request is its desk's to answer: its owner's, or the team's while nobody has it.
  if (card.at === 'desk' && card.bar.some((b) => b.kind === 'write') && (!m.owner || m.owner === m.me)) return m.owner ? 'Reply or ask a question, on the card below.' : 'Nobody has it yet. Take it, reply, or ask a question, on the card below.';
  const [start] = m.goal ? [] : card.bar.flatMap((b) => ((b.kind === 'start' || b.kind === 'chain' || b.kind === 'later') && b.tone === 'primary' ? [b.label] : []));
  return start ? `Nothing waits on you. Press “${escapeHtml(start)}” on the card below to set it going.` : NOTHING;
}
