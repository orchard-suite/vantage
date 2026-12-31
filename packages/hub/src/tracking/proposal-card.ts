/**
 * One change of a proposal (VAN-3028) drawn on what it changes (VAN-5017):
 * a new item as the card it would be on its list, with its list, its
 * labels, its first lines, and how many Done when lines it carries; a
 * change to an item as that item with its field, old to new. The Inbox's
 * review stage and the item's own page draw the same card.
 */
import { criteriaOf } from './criteria.ts';
import type { Resolved } from './proposal.ts';

export interface ChangeCard {
  readonly id: string;
  readonly kind: 'new' | 'field' | 'drop' | 'link' | 'order' | 'done' | 'page';
  readonly key?: string;
  readonly title: string;
  readonly field?: string;
  readonly from?: string;
  readonly to?: string;
  /** A report's reason the work is done (VAN-3118). */
  readonly note?: string;
  /** A report's proof, each as the hub keeps it. */
  readonly proof?: readonly string[];
  /** A new item's list, by its name. */
  readonly where?: string;
  /** A new item's labels as a person reads them: each as its name and value. */
  readonly tags?: readonly string[];
  /** A new item's description: its opening words, and the rest. */
  readonly lead?: string;
  readonly rest?: string;
  /** How many Done when lines a new item carries. */
  readonly doneWhen?: number;
  /** A stale page's change (VAN-3047): each exact swap, and why the page is out of date. */
  readonly page?: { readonly href: string; readonly edits: readonly { readonly old: string; readonly new: string }[]; readonly why: readonly string[] };
}

const value = (v: unknown): string => (v === undefined || v === null ? 'none' : String(v));
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A description split where its opening paragraph ends. */
function opening(body: string): { readonly lead?: string; readonly rest?: string } {
  const text = body.trim();
  if (!text || text.startsWith('#')) return text ? { rest: text } : {};
  const end = text.search(/\n\s*\n/);
  const lead = (end < 0 ? text : text.slice(0, end)).replace(/\s*\n\s*/g, ' ');
  const rest = end < 0 ? '' : text.slice(end).trim();
  return { lead, ...(rest ? { rest } : {}) };
}

/** A resolved change as a card on what it changes. */
export function changeCard(r: Resolved): ChangeCard {
  const c = r.change;
  if (c.do === 'kind') return { id: c.id, kind: 'field', title: `${c.space}/${c.document}`, field: 'kind', to: r.setup?.line.replace(/^\S+\s+/, '') ?? (c.base ? 'changed' : 'new') };
  if (c.do === 'board') return { id: c.id, kind: 'field', title: `${c.space} ${c.board} board`, field: `view ${c.view}`, to: c.remove ? 'removed' : 'set' };
  if (c.do === 'dashboard') return { id: c.id, kind: 'field', title: `${c.space} dashboard ${c.dashboard}`, field: 'dashboard', to: 'removed' };
  if (c.do === 'query') return { id: c.id, kind: 'field', title: `${c.space} saved query ${c.query}`, field: 'shared', to: 'no longer shared' };
  if (c.do === 'page') return { id: c.id, kind: 'page', title: r.page!.at.document.name, to: c.edits.length ? 'changed and confirmed' : 'right as it stands, and confirmed', page: { href: `/w/${r.page!.address}`, edits: r.page!.edits.map((e) => ({ old: e.old, new: e.new })), why: r.page!.why } };
  if (c.do === 'create') {
    const labels = Object.entries(c.labels ?? {});
    const done = c.body ? criteriaOf(c.body, []).length : 0;
    return {
      id: c.id,
      kind: 'new',
      title: c.title,
      ...(labels.length ? { field: labels.map(([k, v]) => `${k} ${v}`).join(', '), tags: labels.map(([k, v]) => `${cap(k)}: ${v}`) } : {}),
      ...(c.parent || r.joins ? { to: [...(c.parent ? [`part of ${c.parent}`] : []), ...(r.joins ? [`in ${r.joins.key} (${r.joins.title})`] : [])].join(', ') } : {}),
      ...(r.kind ? { where: r.kind.name } : {}),
      ...(c.body ? opening(c.body) : {}),
      ...(done ? { doneWhen: done } : {}),
    };
  }
  const s = r.target!.item;
  const base = { id: c.id, key: s.key, title: s.title };
  switch (c.do) {
    case 'arrange':
      return { ...base, kind: 'order', to: `${c.items.map((k) => k.trim().toUpperCase()).join(', ')}${c.why ? `: ${c.why}` : ''}` };
    case 'label':
      return { ...base, kind: 'field', field: c.label, from: value(s.labels[c.label]), to: value(c.to) };
    case 'plan': {
      const to = r.planning?.to;
      return { ...base, kind: 'field', field: 'plan', from: r.planning?.from ?? 'none', to: to ? (to.key ? `${to.key} (${to.title})` : `${to.title}, a new plan`) : 'none' };
    }
    case 'order':
      return { ...base, kind: 'order', to: c.place === 'first' || c.place === 'last' ? `${c.place} in its list` : 'before' in c.place ? `before ${c.place.before}` : `after ${c.place.after}` };
    case 'link':
      return { ...base, kind: 'link', field: c.rel, to: `${c.remove ? 'no longer ' : ''}${r.made ? `${r.made.title}, which this proposal files` : c.target}${c.why ? `: ${c.why}` : ''}` };
    case 'drop':
      return { ...base, kind: 'drop', field: 'state', from: s.state, to: r.to ?? 'dropped' };
    case 'report':
      return { ...base, kind: 'done', field: 'state', from: s.state, to: r.to ?? 'done', note: c.note, proof: c.proof };
    case 'promote':
      return { ...base, kind: 'new', field: 'criterion', to: `criterion ${c.criterion} as a part of it` };
    case 'demote':
      return { ...base, kind: 'drop', field: 'state', from: s.state, to: `a criterion of ${r.reshape?.also[0]?.f.item.key ?? 'its parent'}` };
    case 'split':
      return { ...base, kind: 'drop', field: 'split', from: s.state, to: c.into.map((x) => x.title).join('; ') };
    case 'merge':
      return { ...base, kind: 'drop', field: 'merge', from: s.state, to: `merged into ${c.into.toUpperCase()}` };
  }
}

/** The one question a proposal asks its owner: where its new items go, or how many changes it makes. */
export function proposalAsk(cards: readonly ChangeCard[]): string {
  const n = cards.length;
  const items = (k: number): string => (k === 1 ? 'an item' : `${k} items`);
  const where = new Set(cards.map((c) => (c.kind === 'new' && !c.key ? (c.where ?? '') : '-')));
  if (where.size === 1 && !where.has('-')) {
    const w = [...where][0];
    return w ? `Add ${items(n)} to the ${w}?` : `Add ${items(n)} to the plan?`;
  }
  if (n === 1 && cards[0]!.page) return cards[0]!.page.edits.length ? 'Change this page, and confirm it?' : 'Confirm that this page is still right?';
  return n === 1 ? 'Make this change to the plan?' : `Make these ${n} changes to the plan?`;
}
