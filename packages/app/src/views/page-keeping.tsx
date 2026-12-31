/**
 * Whether a page is right, and who keeps it (VAN-3047): one quiet mark
 * after the page's title, on its row. It says the page is out of date, or
 * when it was last confirmed. Pressing it opens the card: each reason with
 * its link, Confirm, and who keeps the page and how. The page never waits
 * for it.
 */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { PageAnswer } from '../../../hub/src/api/pages.ts';
import type { PageState } from '../../../hub/src/pages/read.ts';
import { dayOf, nearDay } from '../../../hub/src/day.ts';
import { Switch, useDismiss } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { Time } from '../kit/time.tsx';
import { useActs } from '../lib/acts.tsx';
import { get, send } from '../lib/api.ts';
import { said } from './file-parts.tsx';

/** What the hub says of a page's keeping; `read` asks it again. A read that failed keeps what the page showed. */
export function useKeeping(document: string): { readonly answer: PageAnswer | undefined; readonly read: () => void; readonly set: (page: PageState) => void } {
  const [at, setAt] = useState<{ readonly of: string; readonly answer: PageAnswer }>();
  const last = useRef(0);
  const read = useCallback((): void => {
    const mine = ++last.current;
    get<PageAnswer>(`/api/v1/pages/keeping?document=${encodeURIComponent(document)}`).then(
      (answer) => mine === last.current && setAt({ of: document, answer }),
      () => undefined,
    );
  }, [document]);
  useEffect(() => {
    read();
    return () => void last.current++;
  }, [read]);
  const set = useCallback((page: PageState) => setAt((x) => (x ? { ...x, answer: { ...x.answer, page } } : x)), []);
  return { answer: at?.of === document ? at.answer : undefined, read, set };
}

const When = ({ at }: { readonly at: string }) => <Time at={at}>{nearDay(dayOf(at))}</Time>;

/** The mark's words: the least that says whether to trust the page. Why, and who keeps it, are in the card. */
function Says({ s }: { readonly s: PageState }) {
  if (!s.fresh) return <>Out of date</>;
  if (!s.confirmed) return <>Not confirmed</>;
  return (
    <>
      Confirmed <When at={s.confirmed.at} />
    </>
  );
}

export function KeepingMark({ document, answer, read, set }: { readonly document: string } & ReturnType<typeof useKeeping>) {
  const { say } = useActs();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const at = useRef<HTMLDivElement>(null);
  const shut = useCallback(() => setOpen(false), []);
  useDismiss(open, shut, at);
  const s = answer?.page;
  if (!s) return null;
  const write = (method: 'POST' | 'PATCH', path: string, body: Record<string, unknown>, done: string): void => {
    setBusy(true);
    send<{ page: PageState }>(method, `/api/v1/pages/${path}`, { document, ...body })
      .then(
        (r) => {
          set(r.page);
          // A confirmation that moved the page's evidence saved a version: the next one names it.
          read();
          say(done);
        },
        (e: unknown) => {
          say(said(e));
          read();
        },
      )
      .finally(() => setBusy(false));
  };
  const handOn = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const owner = String(new FormData(e.currentTarget).get('owner') ?? '').trim();
    if (owner) write('PATCH', 'keeping', { owner }, 'They keep this page now.');
  };
  return (
    <div className="fc-at pk-at" ref={at}>
      <button type="button" className={`fc-line${s.fresh ? '' : ' warn'}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span>
          <Says s={s} />
        </span>
        <Icon name="chevron" size={12} />
      </button>
      {open ? (
        <div className="fc-pop pk-pop" id={id} role="dialog" aria-label="Whether this page is right, and who keeps it">
          <div className="pk-now">
            <b>{s.fresh ? 'This page is fresh' : 'This page is out of date'}</b>
            {s.reasons.length ? (
              <ul>
                {s.reasons.map((r) => (
                  <li key={`${r.kind} ${r.line}`}>
                    {r.url ? <a href={r.url}>{r.line}</a> : r.line}, <When at={r.at} />
                  </li>
                ))}
              </ul>
            ) : null}
            <p>
              {s.confirmed ? (
                <>
                  {s.confirmed.by} last confirmed it <When at={s.confirmed.at} />.
                </>
              ) : (
                'Nobody has confirmed it yet.'
              )}
              {s.due && s.fresh ? (
                <>
                  {' '}
                  {s.confirmed ? 'That holds until' : 'It reads fresh until'} <When at={s.due} />.
                </>
              ) : null}
              {s.item ? (
                <>
                  {' '}
                  <a href={s.item.url}>{s.item.key}</a> asks for the fix.
                </>
              ) : null}
            </p>
            {s.mayConfirm ? (
              <div className="fc-acts">
                <button type="button" className={s.fresh ? 'btn sm' : 'btn sm primary'} disabled={busy} onClick={() => write('POST', 'confirm', { seen: answer.version }, 'Confirmed. The page reads fresh.')}>
                  I read it, and it is right
                </button>
              </div>
            ) : null}
          </div>
          <div className="pk-who">
            <b>{s.keeper ? `Kept by ${s.keeper.label}` : 'Nobody keeps this page'}</b>
            {s.mayKeep ? (
              <form onSubmit={handOn}>
                <input className="field" name="owner" type="email" aria-label="Who keeps it next, by email" placeholder="Give it to someone, by email" />
                <button type="submit" className="btn sm" disabled={busy}>
                  Hand over
                </button>
              </form>
            ) : null}
          </div>
          {s.mayKeep && s.keeper?.me ? (
            <div className="fc-keep">
              <Switch on={s.agents} label="My agents may propose its fixes" disabled={busy} onFlip={(agents) => write('PATCH', 'keeping', { agents }, agents ? 'Your agents may propose its fixes.' : 'Your agents leave it to you.')} />
              <b>My agents may propose its fixes</b>
              <p>When it goes out of date, an agent writes the change and you accept it in one press.</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
