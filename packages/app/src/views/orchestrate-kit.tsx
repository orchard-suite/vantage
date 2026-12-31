/**
 * What the three tabs of Orchestrate share (VAN-3180): the page in view and
 * the way to another address of it, the acts that fill a plan, the popover
 * a button opens, and the short word after an act, with its way back.
 */
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { MoveOption } from '../../../hub/src/tracking/gate.ts';
import { pageHref, type OrchestratePage, type PageAt } from '../../../hub/src/web/orchestrate-page-model.ts';
import type { WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import { splitOf, startedWords } from '../../../hub/src/web/start-words.ts';
import { get, send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { useDismiss } from '../kit/controls.tsx';
import { useFit } from '../kit/picker.tsx';
import { count, type InView, type Names } from './orchestrate-model.ts';
import { readAgain } from './plan-check.ts';
import { picks } from './orchestrate-visit.ts';

const enc = encodeURIComponent;
export const item = (key: string): string => `/api/v1/items/${enc(key)}`;
export const put = <T = { key: string }>(body: Readonly<Record<string, unknown>>): Promise<T> => send<T>('PUT', '/api/v1/items', body);

/** The view a list opens on. */
const DEFAULT_VIEW = 'start';

export type Change = { readonly [K in keyof PageAt]?: PageAt[K] | undefined };

/** The address of the page with some of what it names changed. A tile or a plan in view stays only when named, and the epic a map is inside only on the map. */
export function hrefOf(p: OrchestratePage, change: Change): string {
  const { tab, in: inside, program, view, query, lens, sort, group, cols, rows } = p;
  const kept: Change = { tab, ...(tab === 'map' && !change.tab ? { in: inside } : {}), program, view, query, ...(lens !== 'state' ? { lens } : {}), sort, group, cols, rows };
  const asks = { ...kept, ...change };
  // A list that opens on its board is told apart from it by the view its address names.
  const at = asks.view === DEFAULT_VIEW || !asks.view ? (p.of?.board ? DEFAULT_VIEW : undefined) : asks.view;
  const to = Object.fromEntries(Object.entries({ ...asks, view: at }).filter(([, v]) => v !== undefined && v !== '')) as PageAt;
  return pageHref(p.base, p.mode, to);
}

/** A few words after an act, and the way back from it. */
export interface Told {
  readonly text: string;
  readonly undo?: () => Promise<void>;
  /** The act was refused: the words stay until they are closed or another act starts. */
  readonly refused?: true;
}

export interface Oz {
  readonly p: OrchestratePage;
  readonly v: InView;
  readonly n: Names;
  readonly today: string;
  /** How a long act stands, while it runs. */
  readonly busy: string | undefined;
  readonly go: (change: Change, replace?: boolean) => void;
  readonly tell: (t: Told) => void;
  /** Runs an act: one at a time, the page read again after, the hub's own words when it is refused. */
  readonly run: (what: string, act: (say: (words: string) => void) => Promise<string | Told | void>) => Promise<boolean>;
}

export const OzContext = createContext<Oz | null>(null);
export function useOz(): Oz {
  const oz = useContext(OzContext);
  if (!oz) throw new Error('a part of Orchestrate is drawn outside its page');
  return oz;
}

const why = (e: unknown): string => (e instanceof Error ? e.message : 'That did not land; try again.');

/** The acts of the page and the word after each. */
export function useRuns(): Pick<Oz, 'busy' | 'tell' | 'run'> & { readonly told: Told | undefined; readonly hush: () => void } {
  const { refresh } = useActs();
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [told, tell] = useState<Told | undefined>(undefined);
  const on = useRef(false);
  const run: Oz['run'] = async (what, act) => {
    if (on.current) return false;
    on.current = true;
    setBusy(what);
    tell(undefined);
    let ok = true;
    try {
      const said = await act(setBusy);
      if (said) tell(typeof said === 'string' ? { text: said } : said);
    } catch (e) {
      ok = false;
      tell({ text: why(e), refused: true });
    }
    await refresh();
    on.current = false;
    setBusy(undefined);
    return ok;
  };
  return { busy, told, tell, run, hush: () => tell(undefined) };
}

/** The word after an act, at the foot of the page. One with a way back stays longer, and a refusal stays until it is read. */
export function Toast({ told, hush, run }: { readonly told: Told | undefined; readonly hush: () => void; readonly run: Oz['run'] }) {
  useEffect(() => {
    if (!told || told.refused) return;
    const t = setTimeout(hush, told.undo ? 12_000 : 6_000);
    return () => clearTimeout(t);
  }, [told]);
  if (!told) return null;
  const { undo } = told;
  return (
    <div className="oz-ts" role="status">
      <span>{told.text}</span>
      {undo ? (
        <button type="button" className="btn s" onClick={() => void run('Undoing', undo)}>
          Undo
        </button>
      ) : null}
      <button type="button" className="oz-x" aria-label="Close" onClick={hush}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

/** Calls one thing for each key, in order: how many landed, and each reason once with what it stopped. */
export async function each(keys: readonly string[], call: (key: string) => Promise<unknown>, say?: (done: number) => void): Promise<{ readonly landed: number; readonly refused: string }> {
  let landed = 0;
  const no = new Map<string, string[]>();
  for (const [i, key] of keys.entries()) {
    say?.(i + 1);
    try {
      await call(key);
      landed++;
    } catch (e) {
      no.set(why(e), [...(no.get(why(e)) ?? []), key]);
    }
  }
  return { landed, refused: [...no].map(([w, at]) => `${at.join(', ')}: ${w}`).join('; ') };
}

/** The acts that fill a plan, from the bar of picks, a card on the map, and the new plan box. */
export function usePlans(): {
  /** Puts the work in a plan, in this order, and opens the plan. */
  readonly add: (plan: { readonly key: string; readonly title: string }, keys: readonly string[]) => void;
  /** Makes a plan, fills it, and opens it. */
  readonly make: (title: string, from: string | undefined, keys: readonly string[]) => Promise<boolean>;
  /** Makes a plan of a view's batch, fills it, and has it checked: nothing in it starts until a person starts it. */
  readonly batch: (title: string, from: string, keys: readonly string[]) => Promise<boolean>;
  /** Puts the work one waits on nothing for at work now. */
  readonly start: (keys: readonly string[]) => void;
} {
  const { p, n, run, go } = useOz();
  const fill = async (plan: { readonly key: string; readonly title: string }, keys: readonly string[], say: (w: string) => void): Promise<string> => {
    const r = await each(keys, (k) => put({ item: k, plan: plan.key }), (i) => say(`Adding ${i} of ${keys.length}`));
    picks.clear();
    go({ tab: 'plans', at: plan.key });
    return `${count(r.landed, 'item')} joined ${plan.title}.${r.refused ? ` Not added: ${r.refused}` : ''}`;
  };
  const made = async (title: string, from: string | undefined): Promise<string> => {
    if (!p.newPlan) throw new Error('You have no space of your own to keep a plan in.');
    return (await put({ kind: p.newPlan.kind, title, owner: 'me', ...(from ? { labels: { from } } : {}) })).key;
  };
  return {
    add: (plan, keys) => void run('Adding', (say) => fill(plan, keys, say)),
    batch: (title, from, keys) =>
      run('Making the plan', async (say) => {
        const key = await made(title, from);
        const r = await each(keys, (k) => put({ item: k, plan: key }), (i) => say(`Adding ${i} of ${keys.length}`));
        go({ tab: 'plans', at: key });
        if (r.landed) await readAgain(key);
        return r.refused ? `Not added: ${r.refused}` : undefined;
      }),
    make: (title, from, keys) =>
      run('Making the plan', async (say) => {
        const key = await made(title, from);
        if (keys.length) return fill({ key, title }, keys, say);
        go({ tab: 'plans', at: key });
      }),
    start: (keys) =>
      void run('Starting', async (say) => {
        const rows: { yes?: string | undefined }[] = [];
        const r = await each(keys, async (k) => { await put({ item: k, start: true }); rows.push({ yes: (n.byKey.get(k) ?? p.work?.epics.find((e) => e.key === k))?.yes }); }, (i) => say(`Starting ${i} of ${keys.length}`));
        if (!r.refused) picks.clear();
        const did = splitOf(rows);
        return `${did.asks ? startedWords(did) : `${r.landed} of ${keys.length} started.`}${r.refused ? ` Not started: ${r.refused}` : ''}`;
      }),
  };
}

/** The most writes the hub takes in one call. */
const BATCH = 100;

/** Links some work so it waits on one thing, or takes those links off again: which of it changed, and each reason another did not. */
export async function waitsOn(keys: readonly string[], target: string, remove?: true): Promise<{ readonly changed: readonly string[]; readonly refused: readonly string[] }> {
  const changed: string[] = [];
  const refused: string[] = [];
  for (let i = 0; i < keys.length; i += BATCH) {
    const some = keys.slice(i, i + BATCH);
    const { results } = await send<{ results: readonly { status: string; line: string }[] }>('POST', '/api/v1/items/batch', { actions: some.map((k) => ({ verb: 'link', item: k, rel: 'waits-on', target, ...(remove ? { remove } : {}), key: crypto.randomUUID() })) });
    results.forEach((r, at) => (r.status === 'refused' ? refused.push(r.line) : r.status === 'unchanged' ? undefined : changed.push(some[at]!)));
  }
  return { changed, refused };
}

/** Puts work in a plan, in order, in as few calls as it takes; a put the hub refuses is thrown, in its own words. */
export async function putAll(actions: readonly Readonly<Record<string, unknown>>[]): Promise<void> {
  const refused: string[] = [];
  for (let i = 0; i < actions.length; i += BATCH) {
    const { results } = await send<{ results: readonly { status: string; line: string }[] }>('POST', '/api/v1/items/batch', { actions: actions.slice(i, i + BATCH).map((a) => ({ ...a, verb: 'put', key: crypto.randomUUID() })) });
    refused.push(...results.filter((r) => r.status === 'refused').map((r) => r.line));
  }
  if (refused.length) throw new Error(refused.join(' '));
}

/** The moves open to the reader on one item now. */
const movesOf = (key: string): Promise<{ readonly moves: readonly MoveOption[] }> => get(`${item(key)}/moves`);

/** Moves an item by the first open move that fits, with the note when it needs one. */
export async function moveBy(key: string, fits: (m: MoveOption) => boolean, note: string, what: string): Promise<void> {
  const m = (await movesOf(key)).moves.find(fits);
  if (!m) throw new Error(`it cannot be ${what} from where it stands now.`);
  await send('POST', `${item(key)}/move`, { to: m.to, ...(m.needs.includes('note') ? { note } : {}) });
}

/** Sets an item aside: its shelf label says what brings it back (owner, a day, or an item's key), then it moves to its kind's aside state. */
export async function setAside(key: string, until: string): Promise<void> {
  if (!(await movesOf(key)).moves.some((m) => m.aside)) throw new Error('it cannot be set aside from where it stands now.');
  await put({ item: key, labels: { shelf: until } });
  await moveBy(key, (m) => m.aside === true, 'Set aside, in Orchestrate.', 'set aside');
}

/** Brings work back: to the state it left, and its shelf label comes off. */
export async function bringBack(r: Pick<WorkRow, 'key' | 'back'>): Promise<void> {
  await moveBy(r.key, (m) => (r.back ? m.to === r.back : m.toClass === 'not-started'), 'Brought back, in Orchestrate.', 'brought back');
  await put({ item: r.key, labels: { shelf: null } });
}

/** A button and what it opens under it, or over it at the foot of the page. A pick inside closes it with `close`. */
export function Drop({ label, icon, className = 'btn', title, children, up, wide, right, disabled, chevron = true, open: held, onOpen }: { readonly label: ReactNode; readonly icon?: IconName; readonly className?: string; readonly title?: string; readonly children: (close: () => void) => ReactNode; readonly up?: boolean; readonly wide?: boolean; readonly right?: boolean; readonly disabled?: boolean; readonly chevron?: boolean; readonly open?: boolean; readonly onOpen?: (open: boolean) => void }) {
  const [own, setOwn] = useState(false);
  const open = held ?? own;
  const set = (o: boolean): void => (onOpen ? onOpen(o) : setOwn(o));
  const at = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const close = (): void => set(false);
  useDismiss(open, close, at);
  useFit(open, pop);
  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLElement>('input,button')?.focus();
  }, [open]);
  const keys = (e: React.KeyboardEvent): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const list = [...(pop.current?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href]') ?? [])];
    const i = list.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
  };
  return (
    <span className="oz-drop" ref={at}>
      <button type="button" className={className} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} {...(title ? { title, 'aria-label': title } : {})} onClick={() => set(!open)}>
        {icon ? <Icon name={icon} size={14} /> : null}
        {label}
        {chevron ? <Icon name="chevron" size={11} /> : null}
      </button>
      {open ? (
        <div ref={pop} className={`oz-pop${up ? ' up' : ''}${wide ? ' wide' : ''}${right ? ' right' : ''}`} role="dialog" onKeyDown={keys}>
          {children(close)}
        </div>
      ) : null}
    </span>
  );
}

/** A line of a menu: its name, a small line under it, and a number at its end. */
export function Line({ text, small, n, on, tick, disabled, onPick, href }: { readonly text: ReactNode; readonly small?: ReactNode; readonly n?: number | undefined; readonly on?: boolean; /** A list of ticks: each line shows whether it is on. */ readonly tick?: boolean; readonly disabled?: boolean; readonly onPick?: () => void; readonly href?: string }) {
  const inner = (
    <>
      {tick ? <span className={`ck${on ? ' on' : ''}`} aria-hidden="true" /> : null}
      <span className="t">
        {text}
        {small ? <small>{small}</small> : null}
      </span>
      {n === undefined ? null : <i>{n.toLocaleString('en-US')}</i>}
    </>
  );
  const cls = `oz-ln${on && !tick ? ' on' : ''}`;
  return href ? (
    <a className={cls} href={href} onClick={onPick}>
      {inner}
    </a>
  ) : (
    <button type="button" className={cls} disabled={disabled} {...(on === undefined ? {} : { 'aria-pressed': on })} onClick={onPick}>
      {inner}
    </button>
  );
}

/** A tick box as a press. */
export const Tick = ({ on, label, onPick }: { readonly on: boolean; readonly label: string; readonly onPick: () => void }) => (
  <button
    type="button"
    className={`ck${on ? ' on' : ''}`}
    role="checkbox"
    aria-checked={on}
    aria-label={label}
    onClick={(e) => {
      e.stopPropagation();
      onPick();
    }}
  />
);

/** A menu of two lists: what to pick by, and what it holds. */
export function Panes<T extends string>({ fields, at, set, word, children }: { readonly fields: readonly T[]; readonly at: T; readonly set: (f: T) => void; readonly word: (f: T) => string; readonly children: ReactNode }) {
  return (
    <div className="oz-panes">
      <div>
        {fields.map((f) => (
          <Line key={f} text={word(f)} on={f === at} onPick={() => set(f)} />
        ))}
      </div>
      <div>{children}</div>
    </div>
  );
}

export const Dot = ({ c }: { readonly c: string }) => <i className="dot" style={{ background: `var(--group-${c})` } as CSSProperties} />;

/** Goes to an item's own page. */
export const openItem = (href: string): void => navigate(href);
