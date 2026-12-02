/**
 * The summary card over a visual diff: which versions it spans, how many
 * versions and how many people and agents lie between them, what changed
 * in the view (from the hub's compare), and a way to restore the older
 * one. The legend in the diff's bar names the marks the picture uses.
 */
import { button, h } from './dom.ts';
import type { DiffChange, HubVersion } from './hub.ts';

/** How many changes the card lists before it says how many more there are. */
export const CARD_CHANGES = 8;

export interface DiffSpan {
  /** The versions' numbers, oldest first, counted from the first version as v1. */
  readonly from: number;
  readonly to: number;
  /** Versions after the older one, up to and with the newer one. */
  readonly versions: number;
  /** The people and agents who wrote those versions. */
  readonly authors: number;
}

/** What lies between two versions of a list that runs newest first. */
export function diffSpan(versions: readonly HubVersion[], a: HubVersion, b: HubVersion): DiffSpan {
  const num = (v: HubVersion): number => versions.length - versions.indexOf(v);
  const [older, newer] = num(a) <= num(b) ? [a, b] : [b, a];
  const between = versions.filter((v) => num(v) > num(older) && num(v) <= num(newer));
  return { from: num(older), to: num(newer), versions: between.length, authors: new Set(between.map((v) => v.authorLabel ?? 'someone')).size };
}

/** The legend of the diff picture's marks, for the diff's bar. */
export function diffLegend(): HTMLElement {
  const l = h('span', 'v-diff-legend');
  for (const [cls, word] of [['appeared', 'Added'], ['vanished', 'Removed'], ['moved', 'Moved'], ['relabelled', 'Renamed']] as const) {
    const item = h('span', 'v-diff-key');
    item.append(h('i', `v-swatch ${cls}`), document.createTextNode(word));
    l.appendChild(item);
  }
  return l;
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The card itself; `changes` is undefined while the compare is read, and a string when it failed. */
export function diffCard(span: DiffSpan, changes: readonly DiffChange[] | string | undefined, restore: (() => void) | undefined): HTMLElement {
  const card = h('section', 'v-diffcard');
  card.setAttribute('aria-label', `What changed from v${span.from} to v${span.to}`);
  const head = h('div', 'v-diffcard-h');
  head.append(h('b', undefined, `v${span.from} to v${span.to}`), h('span', undefined, `${plural(span.versions, 'version')}, ${span.authors} ${span.authors === 1 ? 'person or agent' : 'people and agents'}`));
  const list = h('ul', 'v-diffcard-list');
  if (changes === undefined) list.appendChild(h('li', 'v-muted', 'Reading the changes.'));
  else if (typeof changes === 'string') list.appendChild(h('li', 'v-muted', `The diff could not be read: ${changes}`));
  else if (!changes.length) list.appendChild(h('li', 'v-muted', 'No changes in this view.'));
  else {
    for (const c of changes.slice(0, CARD_CHANGES)) {
      const li = h('li');
      li.append(h('i', `v-swatch ${c.kind.replace(/^edge-/, '')}`), h('span', undefined, c.text));
      list.appendChild(li);
    }
    if (changes.length > CARD_CHANGES) list.appendChild(h('li', 'v-muted', `and ${changes.length - CARD_CHANGES} more, listed in History`));
  }
  card.append(head, list);
  if (restore) {
    const acts = h('div', 'v-diffcard-acts');
    acts.appendChild(button(`Restore v${span.from}`, restore, `Save v${span.from} as the newest version`, 'v-btn'));
    card.appendChild(acts);
  }
  return card;
}
