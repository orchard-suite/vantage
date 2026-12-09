/**
 * Small asks on a passage of a page (VAN-5042 point 12): Reword, Title, and
 * Summary. Each is one plain call to the hub's model (`POST /api/v1/ask`),
 * with no Sprout session. The answer goes in place in the editor: a reword
 * replaces the passage, a title goes above it, and a summary below it. The
 * edit goes in as typing does, so the browser's own undo takes it back, and
 * Undo puts the text back as it was before the ask. Nothing is saved until
 * the person saves the page.
 */
import { useState, type RefObject } from 'react';
import { Refused, send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';

export type Ask = 'reword' | 'title' | 'summary';

const ASKS: readonly { readonly ask: Ask; readonly label: string; readonly hint: string }[] = [
  { ask: 'reword', label: 'Reword', hint: 'Rewrite the passage you selected so it reads more clearly' },
  { ask: 'title', label: 'Title', hint: 'Write a title above the passage you selected' },
  { ask: 'summary', label: 'Summary', hint: 'Sum up the passage you selected, below it' },
];

/** Where an answer goes: the range it replaces and the text that goes there. */
export function placement(value: string, start: number, end: number, ask: Ask, answer: string): { readonly start: number; readonly end: number; readonly text: string } {
  const passage = value.slice(start, end);
  if (ask === 'reword') return { start, end, text: passage.endsWith('\n') && !answer.endsWith('\n') ? `${answer}\n` : answer };
  if (ask === 'title') return { start, end: start, text: `## ${answer}\n\n` };
  return { start: end, end, text: `${passage.endsWith('\n') ? '' : '\n'}\n${answer}\n` };
}

/** Puts text in place as typing does, so the browser's undo takes it back; a browser with no such command sets the range. */
function insert(field: HTMLTextAreaElement, start: number, end: number, text: string): void {
  field.focus();
  field.setSelectionRange(start, end);
  const typed = typeof document.execCommand === 'function' && document.execCommand('insertText', false, text);
  if (!typed || field.value.slice(start, start + text.length) !== text) field.setRangeText(text, start, end, 'end');
  field.setSelectionRange(start, start + text.length);
}

export function SmallAsks({ field, about }: { readonly field: RefObject<HTMLTextAreaElement | null>; readonly about?: string }) {
  const { say } = useActs();
  const [busy, setBusy] = useState<Ask | null>(null);
  const [undo, setUndo] = useState<{ readonly value: string; readonly start: number; readonly end: number } | null>(null);

  const run = async (ask: Ask): Promise<void> => {
    const el = field.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end, value } = el;
    const passage = value.slice(start, end);
    if (!passage.trim()) {
      say('Select a passage first.');
      return;
    }
    setBusy(ask);
    try {
      const r = await send<{ text: string }>('POST', '/api/v1/ask', { ask, text: passage, ...(about ? { about } : {}) });
      // A person who typed while the ask ran keeps what they typed: the answer goes nowhere.
      if (el.value !== value) {
        say('The text changed while the answer came, so it was left out.');
        return;
      }
      const at = placement(value, start, end, ask, r.text);
      insert(el, at.start, at.end, at.text);
      setUndo({ value, start, end });
    } catch (err) {
      say(err instanceof Refused ? err.message : 'The ask did not reach the hub.');
    } finally {
      setBusy(null);
    }
  };

  const back = (): void => {
    const el = field.current;
    if (!el || !undo) return;
    insert(el, 0, el.value.length, undo.value);
    el.setSelectionRange(undo.start, undo.end);
    setUndo(null);
  };

  return (
    <div className="jr-ask" role="group" aria-label="Ask about the selected passage">
      {ASKS.map((a) => (
        <button key={a.ask} type="button" className="btn sm" title={a.hint} disabled={busy !== null} onClick={() => void run(a.ask)}>
          {busy === a.ask ? `${a.label}…` : a.label}
        </button>
      ))}
      {undo ? (
        <button type="button" className="btn sm" onClick={back}>
          Undo
        </button>
      ) : null}
    </div>
  );
}
