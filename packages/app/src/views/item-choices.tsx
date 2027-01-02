/**
 * The parts every card that asks shares (VAN-0014): its opening, its
 * choices as boxes, what no answer does, and what only an agent needs,
 * folded at the foot. A choice says its name, what it does, and, on the
 * asker's pick, why. Digits 1 to 9 pick while the focus is in no field.
 */
import { useEffect, useEffectEvent, type ReactNode } from 'react';
import type { AskCard, CardChoice } from '../../../hub/src/tracking/questions.ts';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';
import { FirstSaid } from '../kit/first-said.tsx';

/** What a press in one of these never picks: a digit typed there is the reader's own. */
const TYPES = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="combobox"]';

/** Has digits 1 to `count` press the choice in that place. */
export function useDigits(count: number, press: (at: number) => void): void {
  const pressed = useEffectEvent(press);
  useEffect(() => {
    if (!count) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof Element && e.target.closest(TYPES))) return;
      const at = /^[1-9]$/.test(e.key) ? Number(e.key) : 0;
      if (!at || at > count) return;
      e.preventDefault();
      pressed(at - 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [count]);
}

interface ChoicesProps {
  readonly choices: readonly CardChoice[];
  readonly busy: boolean;
  /** The choices held until Send, by label; none where one press answers. */
  readonly held?: readonly string[] | undefined;
  /** What picking one starts is said on each only when they differ in it. */
  readonly differ?: boolean;
  readonly onPick: (c: CardChoice) => void;
  /** Digits pick too. */
  readonly digits?: boolean;
  readonly children?: ReactNode;
}

export function Choices({ choices, busy, held, differ = false, onPick, digits = false, children }: ChoicesProps) {
  useDigits(digits && !busy ? Math.min(choices.length, 9) : 0, (at) => onPick(choices[at]!));
  return (
    <div className="iq-opts" role="group" aria-label="Choices">
      {choices.map((c) => (
        <button key={c.label} type="button" className={`iq-opt${c.pick ? ' pick' : ''}`} disabled={busy} aria-pressed={held ? held.includes(c.label) : undefined} onClick={() => onPick(c)}>
          <span>
            <b>{c.says ?? c.label}</b>
            {c.pick ? <span className="iq-rec">Recommended</span> : null}
          </span>
          {c.line || (differ && c.then) || c.because ? (
            <span className="iq-line">
              {[c.line, differ ? c.then : ''].filter(Boolean).join(' ')}
              {c.because ? <span className="iq-because"> Why: {c.because}</span> : null}
            </span>
          ) : null}
        </button>
      ))}
      {children}
    </div>
  );
}

/** What only the agent that does the work needs, in one fold at the card's foot, named by what is in it. */
export function AgentFold({ card, what = [], children }: { readonly card: Pick<AskCard, 'detail' | 'first'>; /** What `children` holds, in the words of the fold's name. */ readonly what?: readonly string[]; readonly children?: ReactNode }) {
  const parts = [...what, ...(card.detail ? ['the details'] : []), ...(card.first?.length ? ['the words it first wrote'] : [])];
  if (!parts.length) return null;
  const named = parts.length > 1 ? `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}` : parts[0];
  return (
    <details className="iq-agent">
      <summary>For the agent: {named}</summary>
      {children}
      {card.detail ? <ChatMarkdown text={card.detail} lineBreaks /> : null}
      {card.first?.map((f) => <FirstSaid key={f.is} text={f.text} />)}
    </details>
  );
}
