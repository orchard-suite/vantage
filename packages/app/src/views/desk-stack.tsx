/**
 * The card of a stack (VAN-5044): one question three or more items ask,
 * each item with its own answer beside it, and one act that answers for all
 * of them. An answer goes to each item as if it were given on its own card,
 * so a stack writes nothing of its own. An item answered here stays on the
 * card with what was said until the reader moves on. On a desktop, a and d
 * answer for all.
 */
import { useEffect, useRef, useState } from 'react';
import type { StackView } from '../../../hub/src/web/desk-stage-model.ts';
import type { StackChoice } from '../../../hub/src/desk/stack.ts';
import { dock } from '../frame/dock-store.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { isMovedOn, noteMovedOn, useSeen } from '../lib/seen.ts';
import { typing } from '../lib/keys.ts';
import { AskerLine, DeskGlyph } from './desk-marks.tsx';
import type { Said } from './desk-stage.tsx';
import { SnoozeMenu, snoozedUntil } from './snooze-menu.tsx';

/** Asks Sprout for help with the question: in the chat on its one item, or, over several, with the chief of staff. */
function askSprout(keys: readonly string[], ask: string): void {
  const words = `About this question on ${keys.join(', ')}: "${ask}" Help me answer it.`;
  if (keys.length === 1) dock.ask(keys[0], words);
  else dock.toChief(words);
}

/** The keys that answer for all, by the choice's place. */
const KEYS = ['A', 'D'] as const;
type Item = StackView['items'][number];

export function StackCard({ s, at, to, of, snooze, onDone, onEach, onOpen }: { readonly s: StackView; readonly at: number; readonly to: number; readonly of: number; readonly snooze: readonly string[]; readonly onDone: (said: Said) => void; readonly onEach: (row: string) => void; readonly onOpen: (row: string) => void }) {
  // What was said of each item here, by its key.
  const [said, setSaid] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seen = useSeen();
  const { refresh } = useActs();
  const [noting, setNoting] = useState(false);
  const note = useRef<HTMLTextAreaElement>(null);
  const left = s.items.filter((i) => !said.has(i.key));

  const answer = async (of: readonly Item[], c: StackChoice): Promise<void> => {
    if (busy || !of.length) return;
    setBusy(true);
    setErr(null);
    const text = note.current?.value.trim();
    const failed: string[] = [];
    let behind = false;
    const landed = new Map(said);
    for (const i of of) {
      try {
        await send('POST', `/api/v1/items/${encodeURIComponent(i.key)}/answer`, { question: i.question, option: c.label, ...(text ? { text } : {}) }, seen);
        landed.set(i.key, c.each);
        setSaid(new Map(landed));
        onEach(i.row);
      } catch (e) {
        const why = e instanceof Error ? e.message : 'that did not land';
        behind ||= isMovedOn(why);
        failed.push(`${i.key}: ${why}`);
      }
    }
    setBusy(false);
    if (behind) {
      noteMovedOn(failed.join(' '));
      void refresh().catch(() => undefined);
    }
    if (failed.length) setErr(failed.join(' '));
    else if (landed.size === s.items.length) onDone({ text: of.length > 1 ? `Answered ${of.length} items: ${c.each}.` : `Answered every item. The last one: ${c.each}.` });
  };

  const all = s.choices.filter((c) => c.all);
  const n = left.length;
  // Once some are answered one by one, the act that answers for the rest names how many are left.
  const allWord = (c: StackChoice): string => (n === s.items.length ? c.all!.label : `${c.each}, for the ${n === 1 ? 'last one' : `${n} left`}`);

  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      const c = all[KEYS.findIndex((k) => k.toLowerCase() === e.key)];
      if (!c) return;
      e.preventDefault();
      void answer(left, c);
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  });

  return (
    <article className="stage" aria-label={`${s.ask} ${s.items.length} items`}>
      <header className="sg-head">
        <span className="sg-tag t-vio">
          <DeskGlyph g="waiting" tone="vio" size={13} />
          <span>One question, {s.items.length} items</span>
        </span>
        {snooze.length && n ? <SnoozeMenu items={left.map((i) => i.key)} choices={snooze} onDone={(until) => onDone({ text: snoozedUntil(until) })} /> : null}
        <span className="sg-of">
          {at} to {to} of {of}
        </span>
      </header>
      <h2 className="sg-ask">{s.ask}</h2>
      <p className="sg-by">
        <AskerLine a={s.who} />
        <span>{s.said}</span>
      </p>
      <ul className="sg-st">
        {s.items.map((i) => {
          const was = said.get(i.key);
          return (
            <li key={i.key}>
              <span>
                <span className="tt">{i.title}</span>
                <span className="mm">
                  <KeyChip k={i.key} href={i.href} /> {i.meta}
                </span>
              </span>
              {was ? (
                <span className="sg-was" role="status">
                  <Icon name="check" size={13} />
                  {was}
                </span>
              ) : (
                <span className="sg-2" role="group" aria-label={`Your answer for ${i.key}`}>
                  {s.choices.map((c) => (
                    <button key={c.label} type="button" disabled={busy} onClick={() => (c.words ? onOpen(i.row) : void answer([i], c))} {...(c.words ? { title: 'Opens this item, to say what is left' } : {})}>
                      {c.each}
                    </button>
                  ))}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {noting ? (
        <label className="sg-note">
          <span className="sg-nl">A note, for each item you answer</span>
          <textarea ref={note} className="field" rows={3} maxLength={4000} autoFocus />
        </label>
      ) : null}
      {all.length && n ? (
        <div className="sg-verdicts" role="group" aria-label="Your answer for all of them">
          {all.map((c, i) => (
            <button key={c.label} type="button" className={`sg-v${i ? '' : ' primary'}`} disabled={busy} onClick={() => void answer(left, c)}>
              <span className="sg-vl">
                {allWord(c)}
                {KEYS[i] ? <kbd>{KEYS[i]}</kbd> : null}
              </span>
              <span className="sg-vr">{c.all!.result}</span>
            </button>
          ))}
        </div>
      ) : null}
      <WriteError text={err} />
      <div className="sg-foot">
        {noting ? null : (
          <button type="button" className="btn ghost sm" onClick={() => setNoting(true)}>
            <Icon name="chat" size={13} />
            <span className="lbl">Add a note</span>
          </button>
        )}
        <button type="button" className="btn sm" title="Puts this question in your chat with Sprout, for you to send." onClick={() => askSprout(left.map((i) => i.key), s.ask)}>
          <Icon name="chat" size={13} />
          <span className="lbl">Ask Sprout</span>
        </button>
        <span className="sg-keys">J / K to move</span>
      </div>
    </article>
  );
}
