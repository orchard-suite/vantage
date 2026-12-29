/**
 * What may be set on picked work (VAN-3180, VAN-5073), as data, so the
 * list's tray and the map's bar offer the same: a state where the picks
 * are all of one kind, what every kind takes, and the ways to put work out
 * of the way. Each is one act on every pick, with how it went after.
 */
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import type { WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import { PRIORITIES } from '../../../hub/src/web/worklist-model.ts';
import { send } from '../lib/api.ts';
import { cap, sizeWord, typeWord } from './orchestrate-model.ts';
import { bringBack, each, item, put, setAside, useOz } from './orchestrate-kit.tsx';
import { didIt } from '../lib/did.ts';

const SETS = ['state', 'type', 'priority', 'size', 'owner', 'tag', 'lineup', 'agents', 'label', 'aside'] as const;
export type SetBy = (typeof SETS)[number];
export const SET_WORD: Readonly<Record<SetBy, string>> = { state: 'State', type: 'Type', priority: 'Priority', size: 'Size', owner: 'Owner', tag: 'Tag', lineup: 'Lineup', agents: 'Hand to my agents', label: 'Another label', aside: 'Set aside' };

/** One choice: a press does it, or opens what it asks for. */
export interface SetLine {
  readonly text: string;
  readonly small?: string;
  /** A list of ticks: every pick has it. */
  readonly on?: boolean;
  readonly pick?: () => void;
  /** What the person types or picks a day for, in place of a press. */
  readonly ask?: SetAsk;
}
export interface SetAsk {
  readonly placeholder: string;
  readonly go: string;
  readonly type?: 'text' | 'date' | 'number';
  /** Nothing typed is an answer: it takes the value off. */
  readonly empty?: true;
  readonly pick: (value: string) => void;
}
export interface SetList {
  readonly id: SetBy;
  readonly lines: readonly SetLine[];
  readonly note?: string;
}

/** The types every picked kind takes; where none says, the ones all work has. */
function typesOf(p: OrchestratePage, kinds: readonly string[]): readonly string[] {
  const lists = kinds.map((k) => p.work?.kinds[k]?.types ?? []);
  const [first, ...rest] = lists;
  return first?.length ? first.filter((t) => rest.every((l) => l.includes(t))) : ['story', 'bug', 'task'];
}

/** What may be set on these rows, each a list of its choices. `close` puts the menu away as an act starts. */
export function useSets(rows: readonly WorkRow[], close: () => void): readonly SetList[] {
  const { p, run } = useOz();
  const kinds = [...new Set(rows.flatMap((r) => r.kind ?? []))];
  const kind = kinds.length === 1 ? p.work?.kinds[kinds[0]!] : undefined;
  const set = (what: string, call: (r: WorkRow) => Promise<unknown>, undo?: (r: WorkRow) => Promise<unknown>): void => {
    close();
    const by = new Map(rows.map((r) => [r.key, r]));
    void run(what, async (say) => {
      const r = await each([...by.keys()], (k) => call(by.get(k)!), (i) => say(`${what}: ${i} of ${by.size}`));
      if (r.landed > 1) didIt('many-at-once');
      return { text: `${what}: ${r.landed} of ${by.size}.${r.refused ? ` Not done: ${r.refused}` : ''}`, ...(undo && r.landed ? { undo: async () => void (await each([...by.keys()], (k) => undo(by.get(k)!))) } : {}) };
    });
  };
  const label = (name: string, what: string, value: string | number | null): void => set(what, (r) => put({ item: r.key, labels: { [name]: value } }));
  const own = (text: string, what: string, owner: string | null): SetLine => ({ text, pick: () => set(what, (r) => put({ item: r.key, owner })) });
  const tag = (t: string): void => set(`Tagging ${t}`, (r) => put({ item: r.key, tags: [...new Set([...(r.tags ?? []), t])] }));
  const untag = (t: string): void => set(`Taking off ${t}`, (r) => put({ item: r.key, tags: (r.tags ?? []).filter((x) => x !== t) }));
  const move = (place: 'first' | 'last' | 'out') => (r: WorkRow) => send('POST', `/api/v1/steering/${encodeURIComponent(p.steer!)}/lineup`, { item: r.key, place });
  const away = rows.length > 0 && rows.every((r) => r.state === 'aside');
  const until = (to: string, words: string): void => set(`Set aside ${words}`, (r) => setAside(r.key, to), (r) => bringBack({ key: r.key, ...(r.state === 'aside' && r.back ? { back: r.back } : {}) }));
  const lists: Readonly<Record<SetBy, () => Omit<SetList, 'id'>>> = {
    state: () => ({ lines: (kind?.states ?? []).map((s) => ({ text: s.label, pick: () => set(`Moving to ${s.label}`, (r) => send('POST', `${item(r.key)}/move`, { to: s.value, note: 'Moved from the work list.' })) })) }),
    type: () => ({ lines: typesOf(p, kinds).map((t) => ({ text: typeWord(t), pick: () => label('type', `Type ${typeWord(t).toLowerCase()}`, t) })) }),
    priority: () => ({ lines: PRIORITIES.map((x) => ({ text: cap(x), pick: () => label('priority', `Priority ${x}`, x) })) }),
    size: () => ({ lines: ['S', 'M', 'L'].map((s) => ({ text: sizeWord(s), pick: () => label('size', `Size ${sizeWord(s).toLowerCase()}`, s) })) }),
    owner: () => ({ lines: [own('Me', 'Giving it to you', 'me'), own('Nobody', 'Taking its owner off', null), { text: 'Someone else', ask: { placeholder: "Someone's email", go: 'Give it', pick: (to) => set(`Giving it to ${to}`, (r) => put({ item: r.key, owner: to })) } }] }),
    tag: () => ({
      lines: [
        ...[...new Set((p.work?.rows ?? []).flatMap((r) => r.tags ?? []))].sort().map((t) => {
          const all = rows.every((r) => r.tags?.includes(t));
          return { text: t, on: all, pick: () => (all ? untag(t) : tag(t)) };
        }),
        { text: 'Another tag', ask: { placeholder: 'Another tag', go: 'Tag', pick: tag } },
      ],
    }),
    lineup: () => ({
      lines: [
        { text: 'First in the lineup', small: 'Builders take it before anything else', pick: () => set('Moving it to the front', move('first')) },
        { text: 'Last in the lineup', pick: () => set('Moving it to the end', move('last')) },
        { text: 'Out of the lineup', pick: () => set('Taking it out of the lineup', move('out')) },
      ],
    }),
    agents: () => ({
      lines: [
        { text: 'My agents take it', small: 'They pick it up when it is ready', pick: () => set('Handing it to your agents', (r) => put({ item: r.key, delegate: true })) },
        { text: 'Take it back from them', pick: () => set('Taking it back', (r) => put({ item: r.key, delegate: false })) },
      ],
    }),
    label: () => ({
      lines: (kind?.labels ?? [])
        .filter((l) => !['priority', 'size', 'shelf'].includes(l.value))
        .map((l) => {
          const number = kind!.numeric.includes(l.value);
          return { text: l.label, ask: { placeholder: `${l.label}, or nothing to clear it`, go: 'Set', empty: true as const, type: l.value === 'due' ? ('date' as const) : number ? ('number' as const) : ('text' as const), pick: (v: string) => label(l.value, v ? `${l.label} ${v}` : `Clearing ${l.label}`, v ? (number ? Number(v) : v) : null) } };
        }),
    }),
    aside: () =>
      away
        ? { lines: [{ text: 'Bring it back', small: 'To where it was', pick: () => set('Bringing it back', bringBack) }] }
        : {
            lines: [
              { text: 'Until I bring it back', pick: () => until('owner', 'until you bring it back') },
              { text: 'Until a day I pick', ask: { placeholder: 'Until a day', go: 'Until then', type: 'date', pick: (d) => until(d, `until ${d}`) } },
              { text: 'Until something finishes', ask: { placeholder: 'Until an item is done, by its key', go: 'Until then', pick: (k) => until(k.toUpperCase(), `until ${k.toUpperCase()} is done`) } },
            ],
            note: 'It stays whole, in the list under Set aside.',
          },
  };
  return SETS.flatMap((id) => {
    if ((id === 'lineup' && p.steer === undefined) || !rows.length) return [];
    const l = { id, ...lists[id]() };
    return l.lines.length ? [l] : [];
  });
}
