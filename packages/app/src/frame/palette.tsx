/**
 * The palette (VAN-5017): Cmd K or `/` anywhere, or the search field in the
 * top bar. Live results as the reader types, from /api/v1/palette, grouped
 * by kind with their marks and key chips, then commands that match. Arrow
 * keys move, Enter opens; Enter with nothing chosen opens the full search.
 * A sentence typed is offered to Sprout first: it goes into the dock's open
 * conversation (VAN-5042 point 7).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PaletteAnswer, PaletteHit, PaletteMark } from '../../../hub/src/palette/search.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { Ring, Seal, type RingClass, type SealStatus } from '../kit/marks.tsx';
import { get } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { RAIL } from './rail.tsx';
import { dock } from './dock-store.ts';

export type CreateForm = 'item' | 'record' | 'diagram' | 'page';
export type PaletteAct = 'theme' | 'panel' | `create:${CreateForm}`;

interface Command {
  readonly label: string;
  readonly icon: IconName;
  /** Where it goes, or what it does on this page. */
  readonly href?: string;
  readonly act?: PaletteAct;
}

export const COMMANDS: readonly Command[] = [
  { label: 'Go to Today', icon: 'home', href: RAIL.today },
  { label: 'Go to the Inbox', icon: 'inbox', href: RAIL.inbox },
  { label: 'Go to My work', icon: 'clock', href: RAIL.mine },
  { label: 'Go to Programs', icon: 'road', href: RAIL.programs },
  { label: 'Go to Agents', icon: 'floor', href: RAIL.agents },
  { label: 'Go to the Library', icon: 'book', href: RAIL.library },
  { label: 'Open my starred documents', icon: 'star', href: '/library?show=starred' },
  { label: 'Go to Settings', icon: 'gear', href: RAIL.settings },
  { label: 'Open what waits for my answer', icon: 'check', href: '/inbox?tab=answer' },
  { label: 'Open mentions of me', icon: 'at', href: '/inbox?tab=mentioned' },
  { label: 'Open what others shared with me', icon: 'users', href: '/library?show=shared' },
  { label: 'Open analytics across my spaces', icon: 'chart', href: '/analytics/~' },
  { label: 'Open the showcases of finished work', icon: 'book', href: '/showcases' },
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
  if ('person' in m) return <span className={`avatar face sm fam-${m.fam}`}>{m.initials}</span>;
  return <Icon name={m.icon} size={14} />;
}

type Row = { readonly hit: PaletteHit } | { readonly cmd: Command } | { readonly ask: string };

/** Words with a space in them read as a sentence, which the palette offers to Sprout. */
export const asksSprout = (q: string): boolean => /\S\s+\S/.test(q);
const GROUPS: readonly (readonly [keyof Omit<PaletteAnswer, 'q'>, string])[] = [
  ['spaces', 'Spaces'],
  ['items', 'Items'],
  ['records', 'Records'],
  ['docs', 'Docs'],
  ['people', 'People'],
];

/** The commands whose words hold what was typed. */
export const commandsFor = (q: string): Command[] => COMMANDS.filter((c) => !q || c.label.toLowerCase().includes(q.toLowerCase()));

export function Palette({ open, start, onClose, onAct }: { readonly open: boolean; readonly start: string; readonly onClose: () => void; readonly onAct: (a: PaletteAct) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(start);
  const [answer, setAnswer] = useState<PaletteAnswer | null>(null);
  const [sel, setSel] = useState(-1);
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
  const q = typed.trim();
  useEffect(() => {
    setSel(-1);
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
  }, [q, open]);
  const rows: Row[] = [];
  const parts: ReactNode[] = [];
  const option = (r: Row, body: ReactNode): ReactNode => {
    const i = rows.push(r) - 1;
    return (
      <div key={`o${i}`} id={`pal-${i}`} className={`it${i === sel ? ' on' : ''}`} role="option" aria-selected={i === sel} onMouseMove={() => i !== sel && setSel(i)} onClick={() => run(r)}>
        {body}
      </div>
    );
  };
  if (asksSprout(q))
    parts.push(
      option(
        { ask: q },
        <>
          <span className="mk">
            <Icon name="chat" size={14} />
          </span>
          <span className="t">
            Ask Sprout: <b>{q}</b>
          </span>
          <span className="r">Sprout</span>
        </>,
      ),
    );
  if (answer && answer.q === q) {
    for (const [k, name] of GROUPS) {
      const list = answer[k];
      if (!list.length) continue;
      parts.push(
        <div key={k} className="gh">
          {name}
        </div>,
      );
      for (const h of list)
        parts.push(
          option(
            { hit: h },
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
              <span className="r">{h.where ?? ''}</span>
            </>,
          ),
        );
    }
    if (!GROUPS.some(([k]) => answer[k].length))
      parts.push(
        <p key="none" className="none">
          Nothing you can open matches. Press Enter to search everything.
        </p>,
      );
  }
  const cmds = commandsFor(q);
  if (cmds.length) {
    parts.push(
      <div key="cmds" className="gh">
        Commands
      </div>,
    );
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
  function run(r: Row): void {
    onClose();
    if ('ask' in r) return dock.handOver(r.ask);
    const href = 'hit' in r ? r.hit.href : r.cmd.href;
    if (href) navigate(href);
    else if ('cmd' in r && r.cmd.act) onAct(r.cmd.act);
  }
  const keys = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSel(Math.min(rows.length - 1, sel + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSel(Math.max(-1, sel - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const r = rows[sel];
      if (r) run(r);
      else if (q) {
        onClose();
        navigate(`/search?q=${encodeURIComponent(q)}`);
      }
    }
  };
  useEffect(() => {
    if (sel >= 0) document.getElementById(`pal-${sel}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [sel]);
  return (
    <dialog className="pal" id="palette" aria-label="Search or run a command" ref={dialog} onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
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
          placeholder="Search or run a command"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={keys}
          autoComplete="off"
          spellCheck={false}
          aria-label="Search or run a command"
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
        <span>
          <kbd>↵</kbd> with nothing chosen searches everything
        </span>
      </div>
    </dialog>
  );
}
