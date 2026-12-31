/**
 * Builders with nothing to do, and what is first for them (VAN-3180): one
 * line over Today's asks, and one under At work now, which also names the
 * epic no plan holds.
 */
import type { ReactNode } from 'react';
import type { FreeEpic, Idle } from '../../../hub/src/web/orchestrate-page-model.ts';
import { Icon } from '../kit/icon.tsx';
import { WriteError } from '../kit/controls.tsx';
import { count } from './orchestrate-model.ts';
import { useStart } from './start-ask.tsx';

export const freeWords = (n: number): string => `${count(n, 'builder')} ${n === 1 ? 'is' : 'are'} free.`;

export function FreeRow({ head, says, bare, children }: { readonly head: ReactNode; readonly says: ReactNode; /** It goes on from the row over it, so it wears no mark. */ readonly bare?: boolean; readonly children?: ReactNode }) {
  return (
    <div>
      <i className={`dia${bare ? ' no' : ''}`} aria-hidden="true" />
      <span>
        <b>{head}</b>
        <small>{says}</small>
      </span>
      {children}
    </div>
  );
}

/** The epic to start, with its Start. */
export function EpicRow({ e, head, bare }: { readonly e: FreeEpic; readonly head: ReactNode; readonly bare?: boolean }) {
  const go = useStart(e.key);
  return (
    <>
      <FreeRow
        head={head}
        {...(bare ? { bare } : {})}
        says={
          <>
            <span className="fbl-w">{e.place}: </span>
            <a className="k" href={e.href} title={e.title}>
              {e.key}
            </a>
            , {e.behind ? `${count(e.behind, 'part')} ${e.behind === 1 ? 'waits' : 'wait'} behind it` : count(e.parts, 'part')}.
          </>
        }
      >
        <button type="button" className="btn s sm" aria-expanded={go.open} disabled={go.busy} onClick={() => void go.press()}>
          {go.open ? null : <Icon name="play" size={12} />}
          {go.open ? 'Cancel' : 'Start'}
        </button>
      </FreeRow>
      {go.ask || go.error ? (
        <div>
          <WriteError text={go.error} />
          {go.ask}
        </div>
      ) : null}
    </>
  );
}

/** Today's line. On a phone it is one line, so the words that can go do. */
export function IdleLine({ i }: { readonly i: Idle }) {
  const head = i.free ? (
    <>
      <span className="fbl-w">Nothing is building. </span>
      {freeWords(i.free)}
    </>
  ) : (
    'Nothing is building.'
  );
  return (
    <section className="fbl day" role="note" aria-label="Free builders">
      {i.plan ? (
        <FreeRow head={head} says={`First in line: ${i.plan.title}, ${count(i.plan.open, 'item')}.`}>
          <a className="btn s sm" href={i.plan.href}>
            Open
          </a>
        </FreeRow>
      ) : i.epic ? (
        <EpicRow e={i.epic} head={head} />
      ) : null}
    </section>
  );
}
