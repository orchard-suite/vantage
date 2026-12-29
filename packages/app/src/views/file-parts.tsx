/**
 * What the files tab, a file's page, and a deck's copy share (VAN-5028):
 * a file's row, carried to the chat's box as its mention; a change's line
 * and its Undo, which is asked for at once and done without the page; and
 * how a page of a person's files keeps itself current.
 */
import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { FileChange, FileRow } from '../../../hub/src/files/file-model.ts';
import { minuteText, nearDay, rowTime, dayOf, shortDay, atText } from '../../../hub/src/day.ts';
import { COMPOSER_MENTION_DRAG_TYPE } from '../chat/composer/mention-drag.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { FileMark, FilePlace } from '../kit/file-marks.tsx';
import { Time } from '../kit/time.tsx';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { reloadPage } from '../lib/page-reload.ts';
import { hearPerson } from '../lib/person-stream.ts';

export const fileHref = (id: string): string => `/files/${encodeURIComponent(id)}`;

/** A file carried to the chat's box lands there as its mention. */
export function carryFile(e: DragEvent, f: Pick<FileRow, 'address' | 'name' | 'id'>): void {
  e.dataTransfer.setData(COMPOSER_MENTION_DRAG_TYPE, mentionSource(f.address));
  e.dataTransfer.setData('text/uri-list', new URL(fileHref(f.id), location.origin).href);
  e.dataTransfer.setData('text/plain', f.name);
  e.dataTransfer.effectAllowed = 'copy';
}

export const said = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'That did not work.');

/** One file as a row: its type, its name, a line under it, and what stands at its end. The name is the link; the line may hold links of its own. */
export function FileLine({ f, line, end }: { readonly f: FileRow; readonly line?: ReactNode; readonly end?: ReactNode }) {
  return (
    <li className="ff-row" draggable onDragStart={(e) => carryFile(e, f)}>
      <FileMark name={f.name} />
      <div className="ff-b">
        <a className="ff-name" href={fileHref(f.id)}>
          {f.name}
        </a>
        <FilePlace f={f}>{line}</FilePlace>
      </div>
      {end}
    </li>
  );
}

/** The day a file last changed, at its row's end. */
export const Day = ({ at }: { readonly at: string | undefined }) =>
  at ? (
    <span className="ff-when">
      <Time at={at}>{shortDay(dayOf(at))}</Time>
    </span>
  ) : null;

/** What an Undo takes back: "4 cells" of "4 cells set"; a change that counts nothing is only the change. */
const undoing = (what: string): string => (/^\d/.test(what) ? what.replace(/ (set|changed)$/, '') : 'the change');

/** What a change's Undo came to, in its row's words; none while it is not pressed. */
export function undoLine(c: Pick<FileChange, 'what' | 'undo'>): string | undefined {
  const u = c.undo;
  if (u?.state === 'asked') return `Undoing ${undoing(c.what)}. You can leave this page.`;
  if (u?.state === 'refused') return `Not undone: ${u.why.replace(/\.$/, '')}.`;
  if (u?.state === 'done') return `Undone at ${dayOf(u.at) === dayOf() ? minuteText(u.at) : atText(u.at)}`;
  return undefined;
}

/** A change as it stands on this page: an Undo just pressed shows at once, before the hub says so. */
export function useUndo(c: FileChange | undefined): { readonly change: FileChange | undefined; readonly undo: () => void } {
  const { say } = useActs();
  const [pressed, setPressed] = useState<string>();
  const [told, setTold] = useState<FileChange>();
  const id = c?.id;
  const undo = useCallback((): void => {
    if (!id) return;
    setPressed(id);
    send<{ change: FileChange }>('POST', `/api/v1/files/changes/${encodeURIComponent(id)}/undo`).then(
      (r) => setTold(r.change),
      (e: unknown) => {
        setPressed(undefined);
        say(said(e));
      },
    );
  }, [id, say]);
  const now = c && c.undo?.state === 'ready' && told?.id === c.id ? told : c;
  return { change: now && pressed === now.id && now.undo?.state === 'ready' ? { ...now, undo: { state: 'asked' } } : now, undo };
}

/** Undo while it may be pressed; Open once it was refused. */
export function UndoAct({ c, undo }: { readonly c: FileChange; readonly undo: () => void }) {
  if (c.undo?.state === 'ready')
    return (
      <button type="button" className="btn sm" onClick={undo} aria-label={`Undo Sprout's change to ${c.file.name}: ${c.what}`}>
        Undo
      </button>
    );
  return c.undo?.state === 'refused' ? (
    <a className="btn sm" href={fileHref(c.file.id)} aria-label={`Open ${c.file.name}`}>
      Open
    </a>
  ) : null;
}

/** A change in the files tab: the file, what changed and where that was asked, its time, and Undo. */
export function ChangedLine({ change }: { readonly change: FileChange }) {
  const { change: c, undo } = useUndo(change);
  if (!c) return null;
  const from = c.from ?? c.chat;
  const stood = undoLine(c);
  return (
    <FileLine
      f={c.file}
      line={
        stood ?? (
          <>
            {c.what}
            <span className="ff-ph">, {dayOf(c.at) === dayOf() ? minuteText(c.at) : nearDay(dayOf(c.at))}</span>
            {from ? (
              <span className="ff-wide">
                , from <a href={from.href}>{from.title}</a>
              </span>
            ) : null}
          </>
        )
      }
      end={
        <>
          {stood ? null : (
            <span className="ff-when ff-wide">
              <Time at={c.at}>{rowTime(c.at)}</Time>
            </span>
          )}
          <UndoAct c={c} undo={undo} />
        </>
      }
    />
  );
}

/** How often a page of files a person looks at reads itself again, which has the hub look at the store again too. */
const LOOK_MS = 60_000;
/** How often it does while the hub still reads their list, whose first word may come before the page listens. */
const ADDING_MS = 5_000;
const SETTLE_MS = 150;

/** Reads the page again when the hub says something of the person's files moved, and once a minute while they look; `adding` while their list is not whole yet. */
export function useFilesLive(looking = false, adding = false): void {
  const client = useQueryClient();
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const stop = hearPerson('files', () => {
      clearTimeout(t);
      t = setTimeout(() => void reloadPage(client), SETTLE_MS);
    });
    const every = looking ? setInterval(() => document.visibilityState === 'visible' && void reloadPage(client), adding ? ADDING_MS : LOOK_MS) : undefined;
    return () => {
      clearTimeout(t);
      clearInterval(every);
      stop();
    };
  }, [client, looking, adding]);
}

/** Calls `near` when the marked spot comes close to the screen; `key` is what is asked for, so each is asked once. */
export function useNear<T extends HTMLElement>(key: string | undefined, near: () => void): RefObject<T | null> {
  const at = useRef<T>(null);
  const call = useRef(near);
  call.current = near;
  useEffect(() => {
    const el = at.current;
    if (key === undefined || !el || typeof IntersectionObserver === 'undefined') return;
    // The margin reaches past the box the page scrolls in only when that box is the root.
    const seen = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && call.current(), { root: el.closest('.main'), rootMargin: '400px' });
    seen.observe(el);
    return () => seen.disconnect();
  }, [key]);
  return at;
}
