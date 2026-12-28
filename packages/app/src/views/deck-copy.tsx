/**
 * The files a person made from a document here (VAN-5028), said on its own
 * page. A deck's PowerPoint copy is one line under the title: where it was
 * saved, or what happened to it since. Pressing the line opens its card,
 * with what may be done and whether the hub keeps it up to date. A page's
 * last Word file or PDF is the line alone. Only the person who made one
 * sees it, and the page never waits for it.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { CopiesHere, DeckCopy, FileRow } from '../../../hub/src/files/file-model.ts';
import { placeLine } from '../../../hub/src/files/file-model.ts';
import { dayOf, minuteText, nearDay } from '../../../hub/src/day.ts';
import { useDismiss, Switch } from '../kit/controls.tsx';
import { FileMark, FilePlace } from '../kit/file-marks.tsx';
import { Icon } from '../kit/icon.tsx';
import { Time } from '../kit/time.tsx';
import { useActs } from '../lib/acts.tsx';
import { get, send } from '../lib/api.ts';
import { hearPerson } from '../lib/person-stream.ts';
import { fileHref, said } from './file-parts.tsx';

/** What the hub says of the files made from a document; `read` asks it again. A read that failed keeps what the page showed. */
export function useCopies(document: string): { readonly copies: CopiesHere; readonly read: () => void } {
  const [at, setAt] = useState<{ readonly of: string; readonly copies: CopiesHere }>();
  const last = useRef(0);
  const read = useCallback((): void => {
    const mine = ++last.current;
    get<CopiesHere>(`/api/v1/files/copies?document=${encodeURIComponent(document)}`).then(
      (copies) => mine === last.current && setAt({ of: document, copies }),
      () => undefined,
    );
  }, [document]);
  useEffect(() => {
    read();
    const stop = hearPerson('files', read);
    return () => {
      last.current++;
      stop();
    };
  }, [read]);
  return { copies: at?.of === document ? at.copies : {}, read };
}

/** A day inside a sentence: "today", "yesterday", "Dec 18". */
const dayWord = (at: string): string => nearDay(dayOf(at));

const When = ({ at }: { readonly at: string }) => (
  <Time at={at}>
    {dayWord(at)} at {minuteText(at)}
  </Time>
);

const saidTo = (f: FileRow): string => (f.home === 'onedrive' ? 'your OneDrive' : f.place);

/** What a copy's card says under its name, and whether it needs the person. */
function standing(c: DeckCopy): { readonly line: ReactNode; readonly warn?: true } {
  if (c.updating) return { line: c.why ?? 'Saving a new version. You can leave this page.' };
  if (c.why) return { line: `Not saved: ${c.why.replace(/\.$/, '')}.`, warn: true };
  if (c.state === 'gone') return { line: 'Not where it was.', warn: true };
  if (c.state === 'changed') return { line: `Changed in PowerPoint${c.changedAt ? ` ${dayWord(c.changedAt)}` : ''}. An update would replace that.`, warn: true };
  if (c.state === 'matches') return { line: `${placeLine(c.file)}. Matches this deck.` };
  const n = c.slides;
  return {
    line: (
      <>
        {n ? `${n} ${n === 1 ? 'slide' : 'slides'} changed since this copy` : 'The deck changed since this copy'}
        {c.changedAt ? (
          <>
            , <When at={c.changedAt} />
          </>
        ) : null}
      </>
    ),
  };
}

/** A deck's copy: the line, and the card it opens. */
function Deck({ copy, read }: { readonly copy: DeckCopy; readonly read: () => void }) {
  const { say } = useActs();
  const [open, setOpen] = useState(false);
  /** What was pressed, shown at once and let go when the hub's next word comes. */
  const [pressed, setPressed] = useState<Partial<DeckCopy>>();
  const id = useId();
  const at = useRef<HTMLDivElement>(null);
  const shut = useCallback(() => setOpen(false), []);
  useDismiss(open, shut, at);
  useEffect(() => setPressed(undefined), [copy]);
  const { why: _, ...clear } = copy;
  const c: DeckCopy = pressed ? { ...clear, ...pressed } : copy;
  const now = standing(c);
  const ask = (shown: Partial<DeckCopy>, method: 'POST' | 'PATCH', path: string, body: unknown): void => {
    setPressed(shown);
    send(method, `/api/v1/files/copies/${encodeURIComponent(c.id)}${path}`, body).then(read, (e: unknown) => {
      setPressed(undefined);
      say(said(e));
    });
  };
  const update = (over: boolean): void => ask({ updating: true }, 'POST', '/update', { over });
  const act = (label: string, over: boolean) => (
    <button type="button" className="btn sm" onClick={() => update(over)}>
      {label}
    </button>
  );
  const see = (label: string) => (
    <a className="btn sm" href={fileHref(c.file.id)}>
      {label}
    </a>
  );
  const acts = c.updating ? null : c.state === 'gone' ? (
    <>
      <a className="btn sm" href={`/library?tab=files#q=${encodeURIComponent(c.file.name.replace(/\.pptx$/i, ''))}`}>
        Find it
      </a>
      {act('Save a new copy', false)}
    </>
  ) : c.state === 'changed' ? (
    <>
      {see('See the change')}
      {act('Update anyway', true)}
    </>
  ) : c.state === 'behind' || c.why ? (
    act('Update the copy', false)
  ) : (
    see('Earlier copies')
  );
  const plain = c.state === 'matches' && !c.updating && !c.why;
  return (
    <div className="fc-at" ref={at}>
      <button type="button" className={`fc-line${now.warn ? ' warn' : ''}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span>
          {plain ? (
            <>
              Saved to {saidTo(c.file)} as <b>{c.file.name}</b>, <When at={c.savedAt} />
            </>
          ) : (
            <>
              <b>{c.file.name}</b>: {now.line}
            </>
          )}
        </span>
        <Icon name="chevron" size={12} />
      </button>
      {open ? (
        <div className="fc-pop" id={id} role="dialog" aria-label={`The PowerPoint copy, ${c.file.name}`}>
          <div className="fc-copy">
            <FileMark name={c.file.name} />
            <div className="ff-b">
              {c.state === 'gone' ? (
                <span className="ff-name">{c.file.name}</span>
              ) : (
                <a className="ff-name" href={fileHref(c.file.id)}>
                  {c.file.name}
                </a>
              )}
              <div className={now.warn ? 'fc-behind' : undefined} role="status">
                <FilePlace f={c.file}>{now.line}</FilePlace>
              </div>
            </div>
            <div className="fc-acts">{acts}</div>
          </div>
          {c.state === 'gone' ? null : (
            <div className="fc-keep">
              <Switch on={c.keep} label="Keep this copy up to date" onFlip={(keep) => ask({ keep }, 'PATCH', '', { keep })} />
              <b>Keep this copy up to date</b>
              <p>Saves a new version when you stop changing the deck. Off until you turn it on.</p>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** What stands under a document's title of the files its reader made from it; nothing when they made none. */
export function CopiesLine({ copies, read }: { readonly copies: CopiesHere; readonly read: () => void }) {
  if (copies.deck) return <Deck copy={copies.deck} read={read} />;
  const f = copies.file;
  return f ? (
    <p className="fc-line">
      <span>
        Saved to {saidTo(f.file)} as <a href={fileHref(f.file.id)}>{f.file.name}</a>, <When at={f.savedAt} />
      </span>
    </p>
  ) : null;
}
