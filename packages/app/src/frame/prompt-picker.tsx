/**
 * Where a prompt goes: the whole prompt as it will be sent, a field for
 * each blank in it (prompt-form.tsx), then the reader's spaces. The words shown are the words sent (VAN-5099), whatever the page
 * drew, and nothing goes until the reader picks a row with every blank filled. The picked space
 * names the new chat and gives Sprout its instructions; the chat is the
 * reader's own, and Sprout reaches what they reach.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { SPROUT_API, type ConversationSummary, type PageRef } from '../../../hub/src/sprout/contract.ts';
import { PROMPT_UNTITLED, promptLeaf } from '../../../render/src/doc-prompt.ts';
import { promptBlanks, promptParts } from '../../../render/src/prompt-blanks.ts';
import { Icon } from '../kit/icon.tsx';
import { SpaceTile } from '../kit/marks.tsx';
import { Refused, send } from '../lib/api.ts';
import type { FrameModel } from '../lib/frame.ts';
import type { Filled } from './prompt-answer.ts';
import { PromptForm, PromptWords, emptyBlank, filledPrompt } from './prompt-form.tsx';
import { promptSpaces, spacesFor, type SpaceRow } from './prompt-spaces.ts';

/** A prompt a reader pressed, as its block shows it. */
export interface PressedPrompt {
  readonly title?: string;
  /** As its page writes it, blanks and all. */
  readonly words: string;
  /** The page it stands on, for Sprout to know; none for one in a chat. */
  readonly page?: PageRef | undefined;
}

/** The row for a chat in no space. */
const NOWHERE = '';

/** Why nothing started, in one line. A refusal says so before anything is made; without an answer, only the reader's chats can tell. */
function whyNot(err: unknown): string {
  if (!(err instanceof Refused)) return 'Vantage did not answer, so the prompt may or may not be sent. Look in your chats before you try again.';
  return `Sprout did not start: ${err.message.replace(/[.\s]+$/, '')}. Nothing was sent. Pick a space to try again.`;
}

export function PromptPicker({ prompt, frame, space, onClose, onStarted }: { readonly prompt: PressedPrompt; readonly frame: FrameModel; readonly space: string | undefined; readonly onClose: () => void; readonly onStarted: (conversation: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState('');
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [filled, setFilled] = useState<Filled>({});
  // A new object each time a pick finds a blank empty, so each one leads there.
  const [missed, setMissed] = useState<{ readonly key: string } | null>(null);
  const sent = useRef(false);
  const parts = useMemo(() => promptParts(prompt.words), [prompt.words]);
  const blanks = useMemo(() => promptBlanks(parts), [parts]);
  const all = useMemo(() => promptSpaces(frame, space), [frame, space]);
  const groups = spacesFor(all, typed);
  const rows: readonly string[] = [...groups.flatMap((g) => g.rows.map((r) => r.slug)), NOWHERE];
  const at = Math.min(sel, rows.length - 1);
  const searches = all.count > 1;
  const asks = blanks.length > 0;
  // A phone's keyboard would cover the spaces, so there the list is what holds the focus.
  const toSpaces = (): void => (searches && !matchMedia('(pointer:coarse)').matches ? field.current : list.current)?.focus();

  useEffect(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    d.showModal();
    if (!asks) toSpaces();
    // On a phone the prompt is read before a keyboard covers it.
    else d.querySelector<HTMLElement>(matchMedia('(pointer:coarse)').matches ? '.say' : '.fill input,.fill button')?.focus();
  }, []);
  const moved = useRef(false);
  useEffect(() => {
    // Until the reader moves, the prompt and its form stay in view.
    if (!moved.current) moved.current = true;
    else document.getElementById(`prompt-space-${at}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);

  const pick = (slug: string): void => {
    if (sent.current) return;
    const empty = emptyBlank(blanks, filled);
    if (empty) return setMissed({ key: empty.key });
    sent.current = true;
    setBusy(slug);
    setBad(null);
    send<ConversationSummary>('POST', SPROUT_API, { ...(slug === NOWHERE ? {} : { space: slug }), say: { text: filledPrompt(parts, filled), ...(prompt.page ? { page: prompt.page } : {}) }, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }).then(
      (made) => onStarted(made.id),
      (err: unknown) => {
        sent.current = false;
        setBusy(null);
        setBad(whyNot(err));
      },
    );
  };
  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setSel(Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      // A key still held from the button that opened this sends nothing.
      if (!e.repeat) pick(rows[at]!);
    }
  };

  let n = -1;
  const row = (slug: string, tile: ReactNode, name: string, right?: string, small?: string): ReactNode => {
    const i = ++n;
    return (
      <div key={slug} id={`prompt-space-${i}`} className={`it${i === at ? ' on' : ''}`} role="option" aria-selected={i === at} aria-disabled={busy !== null || undefined} onPointerMove={() => i !== at && setSel(i)} onClick={() => pick(slug)}>
        <span className="mk">{tile}</span>
        <span className="t">
          {name}
          {small ? <small>{small}</small> : null}
        </span>
        <span className="r">{busy === slug ? 'Opening...' : right}</span>
      </div>
    );
  };
  const spaceRow = (r: SpaceRow, title: string): ReactNode => row(r.slug, <SpaceTile slug={r.slug} name={r.name} />, r.name, r.within && title !== 'Your spaces' ? `in ${r.within}` : r.within);
  const listed = groups.map((g) => (
    <div key={g.title} role="group" aria-label={g.title}>
      <div className="gh">{g.title}</div>
      {g.rows.map((r) => spaceRow(r, g.title))}
    </div>
  ));
  const none = row(
    NOWHERE,
    <span className="spacetile none" aria-hidden="true">
      <Icon name="chat" size={12} />
    </span>,
    'No space',
    undefined,
    all.count ? 'Sprout can use every space you can open' : 'You are in no space yet. Sprout still answers you here.',
  );
  const controls = { role: 'combobox', 'aria-expanded': true, 'aria-controls': 'prompt-spaces', 'aria-activedescendant': `prompt-space-${at}`, ...(bad ? { 'aria-describedby': 'prompt-space-bad' } : {}) } as const;
  return (
    <dialog ref={dialog} className={`pal sprun${asks ? ' asks' : ''}`} aria-label="Open in Sprout" onClose={onClose} onKeyDown={keys} onClick={(e) => e.target === dialog.current && dialog.current.close()}>
      <div className="top">
        <span className="leaf" aria-hidden="true" dangerouslySetInnerHTML={{ __html: promptLeaf(20) }} />
        Open in Sprout
        <button type="button" aria-label="Close" title="Close  Esc" onClick={() => dialog.current?.close()}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="say" tabIndex={0} role="group" aria-label="The prompt, as it is sent">
        <b>{prompt.title ?? PROMPT_UNTITLED}</b>
        <PromptWords parts={parts} filled={filled} />
      </div>
      {asks ? <PromptForm blanks={blanks} filled={filled} missed={missed} onChange={setFilled} onDone={toSpaces} /> : null}
      <p className="why">{asks ? 'Then pick a space' : 'Pick a space'} to send it. Sprout starts a new chat there and runs as you, so it can only reach what you can reach.</p>
      <div id="prompt-space-bad" aria-live="assertive">
        {bad ? <p className="f-error">{bad}</p> : null}
      </div>
      {searches ? (
        <div className="pin">
          <Icon name="search" size={16} />
          <input
            ref={field}
            type="search"
            {...controls}
            aria-autocomplete="list"
            aria-label="Find a space"
            placeholder="Find a space"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setSel(0);
            }}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      ) : null}
      <div ref={list} className={`res${searches ? '' : ' alone'}`} id="prompt-spaces" role="listbox" aria-label="Spaces" tabIndex={-1} aria-activedescendant={`prompt-space-${at}`}>
        {listed}
        {all.count ? <div className="nosp">{none}</div> : none}
      </div>
      <div className="foot">
        <span>↑↓ to choose</span>
        <span>Enter to send</span>
        <span>Esc to close</span>
      </div>
    </dialog>
  );
}
