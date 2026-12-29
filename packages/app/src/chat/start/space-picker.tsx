// upstream: t3code thread.new@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * The space picker, from T3's project picker: a search over the spaces a
 * person may keep a conversation in, and no space under them, which stays in
 * sight however long the list is. It opens on the one the person is in, so
 * Enter takes it. The first nine have a number key.
 * It wears the hub palette's look, and the frame draws one.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useFrame } from '../../lib/frame.ts';
import { usePref } from '../../lib/pref.ts';
import { Icon } from '../../kit/icon.tsx';
import { isMac } from '../composer/dispatch.ts';
import { isKeyCommand, shortcutLabelFor } from '../keys/keys.ts';
import { SpaceMark } from '../list/turn-mark.tsx';
import { NO_SPACE } from '../list/turns.ts';
import { useConversationList } from '../list/use-list.ts';
import { spacePicker, useSpaceAsk, type SpaceAsk, type SpacePickerStore } from './picker-store.ts';
import { chatSpaces, namesSpace, spacesInUse, type ChatSpace } from './spaces.ts';

const NONE: ChatSpace = { slug: NO_SPACE, name: 'No space' };
/** How many rows a number key reaches. */
const NUMBERED = 9;

export function SpacePicker({ from = spacePicker }: { readonly from?: SpacePickerStore }) {
  const asked = useSpaceAsk(from);
  const dialog = useRef<HTMLDialogElement>(null);
  const open = asked !== null;
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog className="pal" ref={dialog} aria-label={asked?.title ?? 'Spaces'} onClose={() => from.close()} onClick={(e) => e.target === dialog.current && from.close()}>
      {asked ? <Rows asked={asked} from={from} /> : null}
    </dialog>
  );
}

function Rows({ asked, from }: { readonly asked: SpaceAsk; readonly from: SpacePickerStore }) {
  const frame = useFrame();
  const { conversations } = useConversationList(false);
  const [placed] = usePref('sprout.spaces');
  const [typed, setTyped] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const { current } = asked;
  const spaces = useMemo(() => chatSpaces(frame, spacesInUse(conversations, placed.order), current ?? undefined), [frame, conversations, placed.order, current]);
  const q = typed.trim();
  const found = q ? spaces.filter((s) => namesSpace(s, q)) : spaces;
  const none = !q || namesSpace(NONE, q);
  const rows = none ? [...found, NONE] : found;
  const at = Math.min(sel, rows.length - 1);
  const here = current === undefined ? undefined : (current ?? NO_SPACE);
  const mod = isMac() ? '⌘' : 'Ctrl+';
  const noneKey = shortcutLabelFor('chat.newWithoutSpace');

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (at >= 0) document.getElementById(`space-${at}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);

  const pick = (s: ChatSpace | undefined): void => {
    if (s) from.pick(s.slug === NO_SPACE ? null : s.slug);
  };
  const keys = (e: KeyboardEvent): void => {
    if (e.nativeEvent.isComposing) return;
    const digit = (isMac() ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && /^[1-9]$/.test(e.key) ? Number(e.key) : 0;
    if (e.key === 'ArrowDown') setSel(rows.length ? (at + 1) % rows.length : 0);
    else if (e.key === 'ArrowUp') setSel(rows.length ? (at - 1 + rows.length) % rows.length : 0);
    else if (e.key === 'Enter') pick(rows[at]);
    else if (isKeyCommand(e.nativeEvent, 'chat.newWithoutSpace')) pick(NONE);
    else if (digit && found[digit - 1]) pick(found[digit - 1]);
    else return;
    e.preventDefault();
  };
  const row = (s: ChatSpace, i: number) => (
    <div key={s.slug} id={`space-${i}`} className={`it${i === at ? ' on' : ''}`} role="option" aria-selected={i === at} onMouseMove={() => i !== at && setSel(i)} onClick={() => pick(s)}>
      <span className="mk">
        <SpaceMark slug={s.slug} name={s.name} />
      </span>
      <span className="t" dir="auto">
        {s.name}
      </span>
      <span className="r">
        {s.slug === here ? 'Current ' : ''}
        {s.slug === NO_SPACE ? noneKey ? <kbd>{noneKey}</kbd> : null : i < NUMBERED ? <kbd>{`${mod}${i + 1}`}</kbd> : null}
      </span>
    </div>
  );
  return (
    <>
      <div className="pin">
        <Icon name="search" size={16} />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls="space-res"
          aria-autocomplete="list"
          {...(at >= 0 ? { 'aria-activedescendant': `space-${at}` } : {})}
          aria-label="Search spaces"
          placeholder="Search spaces"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setSel(0);
          }}
          onKeyDown={keys}
          autoComplete="off"
          spellCheck={false}
        />
        <kbd>esc</kbd>
      </div>
      <div className="contents" id="space-res" role="listbox" aria-label={asked.title}>
        {found.length || !none ? (
          <div className="res" role="presentation">
            <div className="gh">{asked.title}</div>
            {found.map(row)}
            {found.length ? null : <p className="none">No space matches.</p>}
          </div>
        ) : null}
        {none ? (
          <div className="keep" role="presentation">
            {row(NONE, found.length)}
          </div>
        ) : null}
      </div>
      <div className="foot">
        <span>
          <kbd>↑</kbd> <kbd>↓</kbd> move
        </span>
        <span>
          <kbd>↵</kbd> pick
        </span>
      </div>
    </>
  );
}
