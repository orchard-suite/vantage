/**
 * What a Desk card says about the other end (VAN-5039): who is there and
 * where that work is now; what each act will cause before it is pressed;
 * why a move the reader expects is not open; and Ask, which opens Sprout
 * on the card's item with what the card shows already in it. Every word
 * comes from the hub's facts, so the card never promises work that will
 * not happen.
 */
import type { Act, Ends } from '../../../hub/src/web/desk-stage-model.ts';
import type { AboutRef } from '../../../hub/src/sprout/contract.ts';
import { SproutStart } from '../frame/sprout-start.tsx';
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
export const ASK_SAYS = "Puts this card in Sprout's open conversation, for you to ask about. Asking moves nothing and wakes nothing.";

/** What each act will cause, said before it is pressed, and each move the reader may expect and may not make. */
export function Effects({ acts, closed, ask, step }: { readonly acts: readonly Act[]; readonly closed: Ends['closed']; readonly ask: boolean; readonly step?: string | undefined }) {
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
            <b>{step ?? 'Ask Sprout'}</b>
            <span>{step ? STEP_SAYS : ASK_SAYS}</span>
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

/** What a step's button says it does (VAN-5043). */
export const STEP_SAYS = "Opens Sprout on this step's work. It moves the item only when you say yes.";

/** Opens Sprout in the dock on the card's thing: on an item whose step has work for a person, that step's own button in place of Ask. */
export function AskButton({ about, step, small, verdict }: { readonly about: AboutRef; readonly step?: string | undefined; readonly small?: boolean; readonly verdict?: string }) {
  if (step && 'item' in about) return <SproutStart about={{ item: about.item, step: true }} label={step} says={STEP_SAYS} {...(small ? { small } : {})} {...(verdict !== undefined ? { verdict, lead: true } : {})} />;
  return <SproutStart about={about} label="Ask Sprout" says={ASK_SAYS} {...(small ? { small } : {})} />;
}
