/**
 * What the work is, cut where a person reads it (VAN-5017): its opening
 * words, the sections before its Done when, the sections after, and the
 * notes written for the agent that works it, which a person opens only
 * when they want them. A proposal's block of changes is never prose: the
 * page draws its changes as cards.
 */
import type { KeyLinks } from '@vantage/model';
import type { ProposalView } from '../tracking/proposal.ts';
import { proposalAsk, type ChangeCard } from '../tracking/proposal-card.ts';
import type { Prose } from './desk-stage-model.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';

/** The parts of a body, each still Markdown. */
export interface BodyParts {
  readonly lead: string;
  readonly before: string;
  readonly after: string;
  readonly agent: string;
}

const DONE_WHEN = /^#{1,2} done when\b/i;
const FOR_AGENT = /^#{1,2} (for the agent|notes for the agent)\b/i;
const HEADING = /^#{1,2} \S/;

/** A body without its fenced proposal block. */
export const withoutProposal = (body: string): string => body.replace(/```proposal[^\n]*\n[\s\S]*?\n```\n?/g, '').trim();

/**
 * A body in its parts. Its Done when section is left out (the page draws
 * the list itself, where the section stood), as is the agent's section,
 * which comes back on its own.
 */
export function bodyParts(body: string): BodyParts {
  const lines = body.split('\n');
  const sections: { head: string; lines: string[] }[] = [{ head: '', lines: [] }];
  let fence = false;
  for (const l of lines) {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (!fence && HEADING.test(l)) sections.push({ head: l, lines: [l] });
    else sections[sections.length - 1]!.lines.push(l);
  }
  const text = (s: readonly { lines: string[] }[]): string => s.map((x) => x.lines.join('\n')).join('\n').trim();
  const [first, ...rest] = sections;
  const done = rest.findIndex((s) => DONE_WHEN.test(s.head));
  const agentOf = (s: { head: string }): boolean => FOR_AGENT.test(s.head);
  const before = (done < 0 ? rest : rest.slice(0, done)).filter((s) => !agentOf(s));
  const after = (done < 0 ? [] : rest.slice(done + 1)).filter((s) => !agentOf(s));
  const agent = rest.filter(agentOf).map((s) => ({ head: s.head, lines: s.lines.slice(1) }));
  return { lead: text([first!]), before: text(before), after: text(after), agent: text(agent) };
}

/** The page's own drawing of a body and a proposal: Markdown made HTML, with each key a link. */
export interface WorkBody {
  readonly kind: 'work';
  readonly lead?: Prose;
  readonly before?: Prose;
  readonly after?: Prose;
  readonly agent?: Prose;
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

/** What the work is, in its parts, as HTML; a part with nothing written is absent. */
export function workBody(key: string, body: string, links: KeyLinks): WorkBody {
  const p = bodyParts(withoutProposal(body));
  const html = (part: string, md: string): { readonly html: string } => ({ html: bodyHtml(`${key}-${part}`, md, links) });
  return { kind: 'work', ...(p.lead ? { lead: html('b', p.lead) } : {}), ...(p.before ? { before: html('bb', p.before) } : {}), ...(p.after ? { after: html('ba', p.after) } : {}), ...(p.agent ? { agent: html('bg', p.agent) } : {}) };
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
