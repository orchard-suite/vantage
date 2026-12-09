/**
 * What a Desk card says about the other end (VAN-5039): who is there and
 * where that work is now; what each act will cause before it is pressed;
 * why a move the reader expects is not open; and Ask, which opens Sprout
 * on the card's item with what the card shows already in it. Every word
 * comes from the hub's facts, so the card never promises work that will
 * not happen.
 */
import { useState } from 'react';
import type { Act, Ends } from '../../../hub/src/web/desk-stage-model.ts';
import type { ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import { SPROUT_API, SPROUT_PAGE } from '../../../hub/src/sprout/contract.ts';
import { send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { Icon } from '../kit/icon.tsx';
import { DeskGlyph } from './desk-marks.tsx';
import type { Glyph, Tone } from '../../../hub/src/web/desk-model.ts';

const LOOK: Record<Ends['end']['where'], { readonly g: Glyph; readonly tone: Tone }> = {
  running: { g: 'waiting', tone: 'blue' },
  waiting: { g: 'waiting', tone: 'blue' },
  stopped: { g: 'stopped', tone: 'red' },
  ended: { g: 'stopped', tone: 'red' },
  person: { g: 'waiting', tone: 'slate' },
  nobody: { g: 'stopped', tone: 'slate' },
};

/** Who is on the other end, in the card's first lines, with the run to open when one holds it. */
export function EndLine({ e }: { readonly e: Ends }) {
  const look = LOOK[e.end.where];
  return (
    <p className={`sg-end t-${look.tone}`} data-where={e.end.where}>
      <DeskGlyph g={look.g} tone={look.tone} size={14} />
      <span>
        {e.end.line}
        {e.end.run ? (
          <>
            {' '}
            <a className="link" href={e.end.run}>
              See the agent's work
            </a>
          </>
        ) : null}
      </span>
    </p>
  );
}

/** What Ask says it does, beside the acts. */
export const ASK_SAYS = 'Opens Sprout with this card in the conversation. Asking moves nothing and wakes nothing.';

/** What each act will cause, said before it is pressed, and each move the reader may expect and may not make. */
export function Effects({ acts, closed, ask }: { readonly acts: readonly Act[]; readonly closed: Ends['closed']; readonly ask: boolean }) {
  const said = acts.filter((a) => a.outcome);
  if (!said.length && !closed.length && !ask) return null;
  return (
    <section className="sg-fx" aria-label="What each act does">
      <ul>
        {said.map((a) => (
          <li key={a.label}>
            <b>{a.label}</b>
            <span>{a.outcome!.before}</span>
          </li>
        ))}
        {ask ? (
          <li>
            <b>Ask Sprout</b>
            <span>{ASK_SAYS}</span>
          </li>
        ) : null}
        {closed.map((c) => (
          <li key={c.label} className="closed">
            <b>{c.label.charAt(0).toUpperCase() + c.label.slice(1)}</b>
            <span>{`Not open to you: ${c.why}.`}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Opens a Sprout conversation about the card's thing, then goes to it. */
export function AskButton({ about, small }: { readonly about: { readonly item: string } | { readonly run: string }; readonly small?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const open = (): void => {
    setBusy(true);
    setErr(null);
    send<ConversationSummary>('POST', SPROUT_API, { about })
      .then((c) => navigate(`${SPROUT_PAGE}/${encodeURIComponent(c.id)}`))
      .catch((e: Error) => {
        setBusy(false);
        setErr(e.message);
      });
  };
  return (
    <>
      <button type="button" className={small ? 'btn sm' : 'btn'} disabled={busy} onClick={open} title={ASK_SAYS}>
        <Icon name="chat" size={14} />
        <span className="lbl">Ask Sprout</span>
      </button>
      {err ? (
        <p className="sg-err" role="alert">
          {err}
        </p>
      ) : null}
    </>
  );
}
