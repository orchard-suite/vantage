/**
 * The palette (VAN-5017, VAN-5044): Cmd K or `/` anywhere, or the search
 * field in the top bar. One box answers what is typed four ways. The first
 * row asks the person's chief of staff the phrase (VAN-5021
 * point 7); a phrase that starts with ? or reads as a sentence has it
 * chosen. A person whose name starts with the words comes next, and is
 * chosen as they arrive, so Enter opens their page (VAN-5102). Then live
 * results from /api/v1/palette under Work (each item
 * with its state), Records, Docs, the reader's own files, Filter (the phrase as a filter on the work list
 * on the page), and Go to (spaces, people, and the commands that match).
 * Arrow keys move, Enter opens, and Tab turns the chosen result into a
 * filter on the list; Enter with nothing chosen opens the full search.
 * Text that reads as a query takes the words every list bar takes: it lists
 * the items the query names, Cmd Enter opens Orchestrate on the
 * chosen one, where it starts, and Tab puts the query on the list. Above
 * Work, the themes the words name (an epic, a tag, a sprint) each open
 * where that theme's work is (VAN-3180).
 */
import { adminMenu, CONTROL_ROOM, pagesOf } from '../../../hub/src/web/settings-model.ts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PaletteAnswer, PaletteHit, PaletteMark } from '../../../hub/src/palette/search.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { PersonFace, Ring, Seal, type RingClass, type SealStatus } from '../kit/marks.tsx';
import { get } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { readsAsQuery } from '../../../hub/src/tracking/query.ts';
import { RAIL } from './rail.tsx';
import { dock } from './dock-store.ts';
import type { FileRow } from '../../../hub/src/files/file-model.ts';
import { kindWord } from '../../../hub/src/files/file-model.ts';
import { dayOf, nearDay } from '../../../hub/src/day.ts';
import { FileMark } from '../kit/file-marks.tsx';
import { filterHref, listFilter, phraseClause } from './list-filter.ts';
import { useItemCommands, type ItemCall, type ItemCommand } from './palette-item.ts';
import { didIt } from '../lib/did.ts';
import { searched } from '../lib/searched.ts';

export type CreateForm = 'item' | 'record' | 'diagram' | 'page';
export type PaletteAct = 'theme' | 'panel' | 'chat' | `create:${CreateForm}`;

interface Command {
  readonly label: string;
  readonly icon: IconName;
  /** Where it goes, or what it does on this page. */
  readonly href?: string;
  readonly act?: PaletteAct;
}

export const COMMANDS: readonly Command[] = [
  { label: 'Go to Today', icon: 'home', href: `${RAIL.today}?show=today` },
  { label: 'Go to the Inbox', icon: 'inbox', href: RAIL.inbox },
  { label: 'Go to Orchestrate', icon: 'road', href: RAIL.orchestrate },
  { label: 'Go to all work', icon: 'list', href: `${RAIL.orchestrate}?tab=work` },
  { label: 'Go to the Library', icon: 'book', href: RAIL.library },
  { label: 'Open my starred documents', icon: 'star', href: '/library?query=is%3A%20starred' },
  { label: 'Go to Preferences', icon: 'sliders', href: RAIL.settings },
  { label: 'Open what waits for my answer', icon: 'check', href: '/inbox?tab=answer' },
  { label: 'Open your requests', icon: 'send', href: '/inbox?tab=requests' },
  { label: 'Open mentions of me', icon: 'at', href: '/inbox?tab=mentioned' },
  { label: 'Open what others shared with me', icon: 'users', href: '/library?query=is%3A%20shared' },
  { label: 'Open analytics across my spaces', icon: 'chart', href: '/analytics/~' },
  { label: 'Open my friction score', icon: 'chart', href: '/friction' },
  { label: 'Open the showcases of finished work', icon: 'book', href: '/showcases' },
  { label: 'Start a conversation with Sprout', icon: 'chat', act: 'chat' },
  { label: 'Create an item', icon: 'plus', act: 'create:item' },
  { label: 'Write a record', icon: 'record', act: 'create:record' },
  { label: 'Start a diagram', icon: 'diagram', act: 'create:diagram' },
  { label: 'Write a page', icon: 'page', act: 'create:page' },
  { label: 'Switch between light and dark', icon: 'sun', act: 'theme' },
  { label: 'Fold or open the Spaces panel', icon: 'spaces', act: 'panel' },
];

/** The words with the first place the typed text sits in them marked. */
export function Lit({ text, q }: { readonly text: string; readonly q: string }) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/** A hit's mark: a state ring, a record's seal, a space's tile, a person's face, or a document's icon. */
export function HitMark({ m }: { readonly m: PaletteMark }) {
  if ('ring' in m) return <Ring cls={m.ring as RingClass} />;
  if ('seal' in m) return <Seal status={m.seal as SealStatus} />;
  if ('space' in m) return <span className={`spacetile fam-${m.fam}`}>{m.letter}</span>;
  if ('person' in m) return <PersonFace who={m.person} size="sm" />;
  return <Icon name={m.icon} size={14} />;
}

type Row = { readonly hit: PaletteHit; readonly asked?: true } | { readonly cmd: Command } | { readonly item: ItemCommand } | { readonly ask: string } | { readonly filter: string } | { readonly file: FileRow };

/** A phrase that starts with ?, or words with a space in them, read as a question for Sprout. */
export const asksSprout = (q: string): boolean => q.startsWith('?') || (/\S\s+\S/.test(q) && !readsAsQuery(q));
/** The phrase without the ? that marks it a question. */
const phraseOf = (typed: string): string => typed.trim().replace(/^\?\s*/, '');
type Found = keyof Omit<PaletteAnswer, 'q' | 'query'>;
/** Where each kind of result sits: Work, Records, Docs, and Go to; Filter sits between Docs and Go to. */
const WORK: readonly Found[] = ['items'];
const RECORDS: readonly Found[] = ['records'];
const DOCS: readonly Found[] = ['docs'];
const GO: readonly Found[] = ['spaces', 'people'];
/** The themes work gathers under, each opening Orchestrate where it is (VAN-3180). */
const THEMES: readonly (readonly [Found, string])[] = [
  ['epics', 'Epic'],
  ['tags', 'Tag'],
  ['sprints', 'Plan'],
];

/** The commands whose words hold what was typed. */
/** Admin's pages, for a reader who opens Admin: the Control room and each room by name (VAN-5075 point 6). */
const adminCommands = (leads: boolean | undefined): readonly Command[] => [{ label: `Open the ${CONTROL_ROOM.label}`, icon: CONTROL_ROOM.icon, href: CONTROL_ROOM.href }, ...adminMenu(leads).flatMap((g) => g.lines.flatMap((x) => pagesOf(x).map((t, i): Command => ({ label: `Open Admin: ${x.label}${i || t.label !== x.label ? ` (${t.label})` : ''}`, icon: x.icon, href: t.href }))))];

/** Orchestrate across every program the reader may see, opened on one item: its card on the map, where it starts, or its plan. */
const orchestrateAt = (key: string): string => `${RAIL.orchestrate}?${new URLSearchParams({ mode: 'everything', at: key }).toString()}`;

/** A kind's name for many of it, as the head over a query's items says it. */
const many = (n: number, kind: string | undefined): string => {
  const one = (kind ?? 'item').toLowerCase();
  if (n === 1) return `1 ${one}`;
  return `${n} ${/[^aeiou]y$/.test(one) ? `${one.slice(0, -1)}ies` : /(s|x|ch|sh)$/.test(one) ? `${one}es` : `${one}s`}`;
};

/** An item a builder may still take: not done and not set aside. */
const startable = (h: PaletteHit): boolean => 'ring' in h.mark && (h.mark.ring === 'not-started' || h.mark.ring === 'in-progress');

/** How many of the reader's own files the palette lists; the search page and the files tab have the rest. */
const FILES_EACH = 4;

/** The reader's own files whose name holds the words (VAN-5028 point 12), from the hub's rows, asked for apart so the other groups never wait for them. */
function useKnownFiles(q: string): { readonly q: string; readonly files: readonly FileRow[] } {
  const [found, setFound] = useState<{ readonly q: string; readonly files: readonly FileRow[] }>({ q: '', files: [] });
  useEffect(() => {
    if (!q) return setFound({ q: '', files: [] });
    const stop = new AbortController();
    const t = setTimeout(() => {
      get<{ files?: readonly FileRow[] }>(`/api/v1/files/known?q=${encodeURIComponent(q)}`, stop.signal)
        .then((r) => setFound({ q, files: (r.files ?? []).slice(0, FILES_EACH) }))
        .catch(() => undefined);
    }, 120);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, [q]);
  return found;
}

export const commandsFor = (q: string, admin = false, leads?: boolean): Command[] => [...COMMANDS, ...(admin ? adminCommands(leads) : [])].filter((c) => !q || c.label.toLowerCase().includes(q.toLowerCase()));

export function Palette({ open, start, admin = false, leads, onClose, onAct, onItem }: { readonly open: boolean; readonly start: string; readonly admin?: boolean; readonly leads?: boolean | undefined; readonly onClose: () => void; readonly onAct: (a: PaletteAct) => void; readonly onItem?: (call: ItemCall) => void }) {
  // Read first, while the row or card that had focus still has it.
  const itemCmds = useItemCommands(open && !!onItem);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(start);
  const [answer, setAnswer] = useState<PaletteAnswer | null>(null);
  const files = useKnownFiles(open && !asksSprout(typed.trim()) && !readsAsQuery(phraseOf(typed)) ? phraseOf(typed) : '');
  const [sel, setSel] = useState(-1);
  /** The reader chose a row since they last typed, so an answer never moves their choice. */
  const chose = useRef(false);
  const choose = (i: number): void => {
    chose.current = true;
    setSel(i);
  };
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setTyped(start);
      d.showModal?.();
      input.current?.focus();
      input.current?.select();
    } else if (!open && d.open) d.close();
  }, [open, start]);
  // Asks a little after the reader pauses, and drops an answer that arrives after a newer question.
  const q = phraseOf(typed);
  const asking = asksSprout(typed.trim());
  const querying = !asking && readsAsQuery(q);
  const list = open ? listFilter() : null;
  const askedFor = typed.trim().startsWith('?');
  useEffect(() => {
    chose.current = false;
    setSel(asking || querying ? 0 : -1);
    if (!open || !q) {
      setAnswer(null);
      return;
    }
    const stop = new AbortController();
    const t = setTimeout(() => {
      get<PaletteAnswer>(`/api/v1/palette?q=${encodeURIComponent(q)}`, stop.signal)
        .then(setAnswer)
        .catch(() => undefined);
    }, 120);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, [q, open, asking, querying]);
  // The people named stand right under the first row.
  const named = answer && answer.q === q && !askedFor ? answer.people.filter((h) => h.first) : [];
  useEffect(() => {
    if (named.length && !chose.current) setSel(1);
  }, [named.length, answer]);
  const rows: Row[] = [];
  const parts: ReactNode[] = [];
  const option = (r: Row, body: ReactNode): ReactNode => {
    const i = rows.push(r) - 1;
    return (
      <div key={`o${i}`} id={`pal-${i}`} className={`it${i === sel ? ' on' : ''}`} role="option" aria-selected={i === sel} onMouseMove={() => i !== sel && choose(i)} onClick={() => run(r)}>
        {body}
      </div>
    );
  };
  const head = (key: string, name: string): void => {
    parts.push(
      <div key={key} className="gh">
        {name}
      </div>,
    );
  };
  if (q && !querying)
    parts.push(
      option(
        { ask: q },
        <>
          <span className="mk ask">
            <Icon name="briefcase" size={14} />
          </span>
          <span className="t">
            Ask my chief of staff: <b>{q}</b>
          </span>
          <kbd className="r">?</kbd>
        </>,
      ),
    );
  const hits = (kinds: readonly Found[]): PaletteHit[] => (answer && answer.q === q ? kinds.flatMap((k) => answer[k]) : []);
  const hitRow = (h: PaletteHit, asked?: true) =>
    option(
      { hit: h, ...(asked ? { asked } : {}) },
      <>
        <span className="mk">
          <HitMark m={h.mark} />
        </span>
        <span className="t">
          {h.key ? (
            <>
              <a className="key" href={h.href} tabIndex={-1}>
                <Lit text={h.key} q={q} />
              </a>{' '}
            </>
          ) : null}
          <Lit text={h.title} q={q} />
        </span>
        {asked && rows.length === sel && startable(h) ? (
          <span className="r">
            Start <kbd>⌘↵</kbd>
          </span>
        ) : (
          <span className="r">{h.state ?? h.where ?? ''}</span>
        )}
      </>,
    );
  const group = (key: string, name: string, list: readonly PaletteHit[]): void => {
    if (!list.length) return;
    head(key, name);
    for (const h of list) parts.push(hitRow(h));
  };
  const asked = answer && answer.q === q ? answer.query : undefined;
  if (asked) {
    head('query', asked.error ? 'This query does not read' : many(asked.total, asked.kind));
    if (asked.error)
      parts.push(
        <p key="qerr" className="none">
          {asked.error}
        </p>,
      );
    for (const h of asked.rows) parts.push(hitRow(h, true));
  }
  group('people', 'People', named);
  for (const [k, name] of THEMES) group(k, name, hits([k]));
  group('work', 'Work', hits(WORK));
  group('records', 'Records', hits(RECORDS));
  group('docs', 'Docs', hits(DOCS));
  if (q && files.q === q && files.files.length) {
    head('files', 'Your files');
    for (const f of files.files)
      parts.push(
        option(
          { file: f },
          <>
            <span className="mk">
              <FileMark name={f.name} size={20} />
            </span>
            <span className="t">
              <Lit text={f.name} q={q} />
              <small>
                {kindWord(f.name)}
                {f.modified ? `, changed ${nearDay(dayOf(f.modified))}` : ''}
              </small>
            </span>
            <span className="r">Open</span>
          </>,
        ),
      );
  }
  if (q && list && !querying) {
    head('filter', 'Filter');
    parts.push(
      option(
        { filter: phraseClause(q) },
        <>
          <span className="mk">
            <Icon name="filter" size={14} />
          </span>
          <span className="t">
            This list, by <b>{q}</b>
          </span>
          <kbd className="r">Tab</kbd>
        </>,
      ),
    );
  }
  const mine = itemCmds.filter((c) => !q || c.label.toLowerCase().includes(q.toLowerCase()));
  if (mine.length) {
    head('item', 'This item');
    for (const c of mine)
      parts.push(
        option(
          { item: c },
          <>
            <span className="mk">
              <Icon name="check" size={14} />
            </span>
            <span className="t">
              <Lit text={c.label} q={q} />
            </span>
            <span className="r" />
          </>,
        ),
      );
  }
  const cmds = querying ? [] : commandsFor(q, admin, leads);
  const go = hits(GO).filter((h) => !named.includes(h));
  if (go.length || cmds.length) {
    head('go', 'Go to');
    for (const h of go) parts.push(hitRow(h));
    for (const c of cmds)
      parts.push(
        option(
          { cmd: c },
          <>
            <span className="mk">
              <Icon name={c.icon} size={14} />
            </span>
            <span className="t">
              <Lit text={c.label} q={q} />
            </span>
            <span className="r" />
          </>,
        ),
      );
  }
  if (answer && answer.q === q && !asked && !hits([...WORK, ...DOCS, ...GO, ...THEMES.map(([k]) => k)]).length && !cmds.length && !mine.length && !files.files.length)
    parts.push(
      <p key="none" className="none">
        Nothing you can open matches. Press Enter to search everything.
      </p>,
    );
  // A search ends as its words are cleared or the palette closes on them, unless they went on to the search page, Sprout, a filter, or a command (VAN-3127). Escape clears the box before it closes it.
  const ended = useRef<{ readonly words: string; readonly found: boolean } | undefined>(undefined);
  if (open && q) {
    const any = hits([...WORK, ...RECORDS, ...DOCS, ...GO, ...THEMES.map(([k]) => k)]).some((h) => !h.quotes) || (files.q === q && files.files.length > 0);
    ended.current = answer?.q === q && !querying && !askedFor && (any || asking || files.q === q) ? { words: q, found: any } : undefined;
  }
  useEffect(() => {
    if ((open && q) || !ended.current) return;
    // One letter left in the box is a word being erased.
    if (ended.current.words.length > 1) searched(ended.current.words, ended.current.found);
    ended.current = undefined;
  }, [open, q]);
  function run(r: Row): void {
    if (!('hit' in r || 'file' in r)) ended.current = undefined;
    onClose();
    if ('ask' in r) {
      didIt('quick-question');
      return dock.toChief(r.ask);
    }
    if (querying) didIt('power-search');
    if ('filter' in r) return list ? navigate(filterHref(list, r.filter)) : undefined;
    if ('item' in r) {
      const c = r.item.call;
      if (typeof c !== 'function') return onItem?.(c);
      const title = (prompt('New title') ?? '').trim();
      return title ? onItem?.(c(title)) : undefined;
    }
    const href = 'hit' in r ? r.hit.href : 'file' in r ? `/files/${encodeURIComponent(r.file.id)}` : r.cmd.href;
    if (href) navigate(href);
    else if ('cmd' in r && r.cmd.act) onAct(r.cmd.act);
  }
  /** The clause the chosen row adds to the list, or the phrase's when nothing is chosen. */
  const clauseOf = (r: Row | undefined): string | undefined => (querying ? q : !r ? (q ? phraseClause(q) : undefined) : 'filter' in r ? r.filter : 'hit' in r ? r.hit.filter : undefined);
  const keys = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      choose(Math.min(rows.length - 1, sel + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      choose(Math.max(-1, sel - 1));
    } else if (e.key === 'Tab' && !e.shiftKey && list) {
      const clause = clauseOf(rows[sel]);
      if (!clause) return;
      e.preventDefault();
      ended.current = undefined;
      onClose();
      if (querying) didIt('power-search');
      navigate(filterHref(list, clause));
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      // Start, on the item's card on Orchestrate's map, for a query's item a builder may still take.
      const r = rows[sel];
      if (!r || !('hit' in r) || !r.asked || !startable(r.hit) || !r.hit.key) return;
      e.preventDefault();
      onClose();
      navigate(orchestrateAt(r.hit.key));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const r = rows[sel];
      if (r) run(r);
      else if (q) {
        ended.current = undefined;
        onClose();
        navigate(`/search?q=${encodeURIComponent(q)}`);
      }
    }
  };
  useEffect(() => {
    if (sel >= 0) document.getElementById(`pal-${sel}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [sel]);
  return (
    <dialog className="pal" id="palette" aria-label="Search, filter, or ask" ref={dialog} onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
      <div className="pin">
        <Icon name="search" size={16} />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls="pal-res"
          aria-autocomplete="list"
          {...(sel >= 0 ? { 'aria-activedescendant': `pal-${sel}` } : {})}
          placeholder="Search, filter, or ask"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={keys}
          autoComplete="off"
          spellCheck={false}
          aria-label="Search, filter, or ask"
        />
        <kbd>esc</kbd>
      </div>
      <div className="res" id="pal-res" role="listbox" aria-label="Results">
        {open ? parts : null}
      </div>
      <div className="foot">
        <span>
          <kbd>↑</kbd> <kbd>↓</kbd> move
        </span>
        <span>
          <kbd>↵</kbd> open
        </span>
        {querying ? (
          <span>
            <kbd>⌘↵</kbd> start
          </span>
        ) : null}
        {list ? (
          <span>
            <kbd>Tab</kbd> use as a filter here
          </span>
        ) : null}
        <span>
          <kbd>?</kbd> ask my chief of staff
        </span>
      </div>
    </dialog>
  );
}
