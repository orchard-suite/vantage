/**
 * What the work is, cut where a person reads it (VAN-5017, VAN-5084): its
 * opening words, which the page shows; then each section under its own
 * heading, which the page folds to one line; and the notes written for the
 * agent that works it. Its Done when section is the page's own list. A
 * proposal's block of changes is never prose: the page draws its changes
 * as cards.
 */
import { plainText } from '../decisions/lead.ts';
import type { KeyLinks } from '@vantage/model';
import type { ProposalView } from '../tracking/proposal.ts';
import { proposalAsk, type ChangeCard } from '../tracking/proposal-card.ts';
import type { Prose } from './desk-stage-model.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import type { ItemFile } from '../tracking/item-pages.ts';
import { embedsFrom } from './item-files.ts';

/** The parts of a body, each still Markdown. */
export interface BodyParts {
  readonly lead: string;
  /** Each section under a heading, in the order written, without its Done when and its notes for the agent. */
  readonly sections: readonly { readonly title: string; readonly text: string }[];
  readonly agent: string;
}

const DONE_WHEN = /^#{1,2} done when\b/i;
const FOR_AGENT = /^#{1,2} (for the agent|notes for the agent)\b/i;
const HEADING = /^#{1,2} \S/;

/** A body without its fenced proposal block. */
export const withoutProposal = (body: string): string => body.replace(/```proposal[^\n]*\n[\s\S]*?\n```\n?/g, '').trim();

/**
 * A body in its parts. Its Done when section is left out (the page draws
 * the list itself), as is the agent's section, which comes back on its own.
 */
export function bodyParts(body: string): BodyParts {
  const sections: { head: string; lines: string[] }[] = [{ head: '', lines: [] }];
  let fence = false;
  for (const l of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (!fence && HEADING.test(l)) sections.push({ head: l, lines: [] });
    else sections[sections.length - 1]!.lines.push(l);
  }
  const text = (s: { readonly lines: readonly string[] }): string => s.lines.join('\n').trim();
  const [first, ...rest] = sections;
  const agentOf = (s: { readonly head: string }): boolean => FOR_AGENT.test(s.head);
  return {
    lead: text(first!),
    sections: rest.filter((s) => !DONE_WHEN.test(s.head) && !agentOf(s)).map((s) => ({ title: s.head.replace(/^#{1,2}\s+/, '').replace(/[\s:#]+$/, ''), text: text(s) })),
    agent: rest.filter(agentOf).map(text).join('\n\n').trim(),
  };
}

/** One section of what the work is, as the page folds it: its heading, how many things it lists or how it opens, and its words. */
export interface BodySection {
  readonly id: string;
  readonly title: string;
  /** How many things it lists, when it is a list. */
  readonly n?: number;
  /** How it opens: its first sentence, or the first thing it lists. */
  readonly first?: string;
  readonly html: string;
}

/** The page's own drawing of a body: Markdown made HTML, with each key a link. */
export interface WorkBody {
  readonly kind: 'work';
  readonly lead?: Prose;
  /** Its first sentence, in plain words: what the work is for. */
  readonly purpose?: string;
  readonly sections: readonly BodySection[];
  readonly agent?: Prose & { readonly n?: number; readonly first?: string };
}

/** The longest opening a fold line says before it cuts it. */
const FIRST_MAX = 80;

/** How a section reads on its fold line: the count of what it lists, and its first sentence in plain words. */
function glance(text: string): { n?: number; first?: string } {
  const lines = text.split('\n').filter((l) => l.trim());
  const listed = /^([-*+]|\d+[.)])\s+/;
  const n = listed.test(lines[0] ?? '') ? lines.filter((l) => listed.test(l)).length : 0;
  const plain = (lines[0] ?? '').replace(listed, '').replace(/[`*_>#]|!?\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  const sentence = /^(.+?[.!?])(\s|$)/.exec(plain)?.[1] ?? plain;
  const first = sentence.length > FIRST_MAX ? `${sentence.slice(0, FIRST_MAX - 1).replace(/\s+\S*$/, '')}\u2026` : sentence.replace(/[.\s]+$/, '');
  return { ...(n ? { n } : {}), ...(first ? { first } : {}) };
}

/** The first sentence of the words it opens with; none where it opens with a list, a table, or code. */
function purposeOf(lead: string): { purpose?: string } {
  const first = lead.split(/\n\s*\n/)[0]!.trim();
  if (/^([-*+>|]|\d+[.)]|```|~~~|!\[)/.test(first)) return {};
  const plain = plainText(first.replace(/\s+/g, ' '));
  const purpose = /^.+?[.!?](?= |$)/.exec(plain)?.[0] ?? plain;
  return purpose ? { purpose } : {};
}

/** A change card as the page draws it: a new item's words as HTML. */
export type ProposalCard = Omit<ChangeCard, 'lead' | 'rest'> & { readonly lead?: Prose; readonly rest?: Prose };

/** A proposal on its item's page: the question it asks its owner, its reason, what it rests on, and each change as a card. */
export interface ProposalModel {
  readonly view: ProposalView;
  readonly open: boolean;
  readonly ask: string;
  readonly reason?: Prose;
  readonly evidence?: Prose;
  readonly cards: readonly ProposalCard[];
}

/** What the work is, in its parts, as HTML; a part with nothing written is absent. The item's own files draw where it embeds them. */
export function workBody(key: string, body: string, links: KeyLinks, files: readonly ItemFile[] = []): WorkBody {
  const attached = embedsFrom(key, files);
  const p = bodyParts(withoutProposal(body));
  const html = (part: string, md: string): { readonly html: string } => ({ html: bodyHtml(`${key}-${part}`, md, links, attached) });
  // A section's fold is remembered by its heading, so one a person opened stays open on every item that has it.
  const id = (title: string): string => `body:${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}`;
  return {
    kind: 'work',
    ...(p.lead ? { lead: html('b', p.lead), ...purposeOf(p.lead) } : {}),
    sections: p.sections.filter((x) => x.text).map((x, i) => ({ id: id(x.title), title: x.title, ...glance(x.text), html: html(`s${i}`, x.text).html })),
    ...(p.agent ? { agent: { ...html('bg', p.agent), ...glance(p.agent) } } : {}),
  };
}

/** A proposal as its page draws it. */
export function proposalModel(key: string, view: ProposalView, open: boolean, links: KeyLinks): ProposalModel {
  return {
    view,
    open,
    ask: proposalAsk(view.cards),
    ...(view.reason ? { reason: { html: keyedHtml(view.reason, links) } } : {}),
    ...(view.evidence.length ? { evidence: { html: view.evidence.map((e) => keyedHtml(e.replace(/#[\w-]+$/, ''), links, true)).join('<span class="ip-sep"></span>') } } : {}),
    cards: view.cards.map(({ lead, rest, ...c }, i) => ({ ...c, ...(lead ? { lead: { html: keyedHtml(lead, links) } } : {}), ...(rest ? { rest: { html: bodyHtml(`${key}-c${i}`, rest, links) } } : {}) })),
  };
}
