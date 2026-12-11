/**
 * Today's "Your day" (VAN-5052): the person's day told as short chapters
 * in the display serif. A conversation, or a run of them back to back, is
 * one chapter with a card for each and its transcript; the mail and the
 * work between two of them is one sentence whose counts open what they
 * count, in place. The hub's own rows draw first; the whole day follows
 * once the person's tools answer, and it is read again each minute while
 * the page is open, so a transcript shows soon after Teams posts it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { Chapter, GapChapter, TalkChapter } from '../../../hub/src/day/fold.ts';
import { topSenders } from '../../../hub/src/day/fold.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import type { DayGap } from '../../../hub/src/day/read.ts';
import type { Transcript } from '../../../hub/src/day/transcript.ts';
import { SECTION_WORD } from '../../../hub/src/prefs/today.ts';
import { get } from '../lib/api.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';

/** How often today is read again while the page is open: a transcript posts within minutes of a meeting's end. */
const AGAIN_MS = 60_000;

const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const ms = (a: string): number => Date.parse(a);

/** A clock in the hub's zone, as the brief says it: 9:05. */
function clockOf(zone: string): (at: string) => string {
  const f = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: zone });
  return (at) => f.format(new Date(at)).replace(/\s?[AP]M$/, '');
}

/** A length in minutes: 45 min, 1 h, 2 h 5 m. */
const lengthOf = (from: string, to: string): string => {
  const m = Math.max(0, Math.round((ms(to) - ms(from)) / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ''}`;
};

/** A list a person reads: a, b and c. */
function joined(parts: readonly ReactNode[]): ReactNode[] {
  return parts.flatMap((p, i) => (i === 0 ? [p] : [i === parts.length - 1 ? ' and ' : ', ', p]));
}

const dayUrl = (day: string | undefined, own: boolean): string => `/api/v1/day?${new URLSearchParams({ ...(day ? { day } : {}), sources: own ? 'own' : 'all' })}`;

/** One count in a sentence that opens the rows it counts, in place under the sentence. */
function useFolds() {
  const [open, setOpen] = useState<string | undefined>();
  const toggle = (id: string) => setOpen((o) => (o === id ? undefined : id));
  return { open, toggle };
}

type Row = { readonly a: Activity; readonly line: ReactNode };

function rowOf(a: Activity): Row {
  const text = a.kind === 'mail-in' ? `${a.who[0] ?? 'Someone'}: ${a.title}` : a.kind === 'mail-out' ? `To ${a.who.join(', ') || 'nobody named'}: ${a.title}` : a.title;
  if (a.kind === 'closed')
    return {
      a,
      line: (
        <>
          {a.key ? <KeyChip k={a.key} {...(a.href ? { href: a.href } : {})} /> : null} {a.href ? <a href={a.href}>{a.title}</a> : a.title}
          {a.byAgent ? <span className="td-by"> by your agent</span> : null}
        </>
      ),
    };
  return { a, line: a.href ? <a href={a.href} target="_blank" rel="noreferrer">{text}</a> : text };
}

function Fold({ id, open, rows, clock }: { readonly id: string; readonly open: boolean; readonly rows: readonly Row[]; readonly clock: (at: string) => string }) {
  return (
    <div className={open ? 'td-fold open' : 'td-fold'} id={id}>
      <div>
        <ul aria-hidden={!open}>
          {rows.map((r) => (
            <li key={r.a.id}>
              <span className="td-ft">{clock(r.a.at)}</span>
              <span className="td-fl">{r.line}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Op({ id, open, toggle, children }: { readonly id: string; readonly open: string | undefined; readonly toggle: (id: string) => void; readonly children: ReactNode }) {
  return (
    // A span, not a button: a count runs inside a sentence and must wrap with it, which a button's box never does.
    <span
      role="button"
      tabIndex={0}
      className="td-op"
      aria-expanded={open === id}
      aria-controls={id}
      onClick={() => toggle(id)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        toggle(id);
      }}
    >
      {children}
    </span>
  );
}

/** The transcript's pill: open it, wait for it, or say it was never made. */
function TranscriptMark({ a, read }: { readonly a: Activity; readonly read: (a: Activity) => void }) {
  if (a.transcript === 'ready' && a.transcriptRef)
    return (
      <button type="button" className="td-tx ready" onClick={() => read(a)}>
        <Icon name="quote" size={12} />
        Transcript
      </button>
    );
  if (a.transcript === 'waiting')
    return (
      <span className="td-tx waiting" title="Today checks each minute">
        Transcript not posted yet
      </span>
    );
  if (a.transcript === 'none') return <span className="td-tx none">Not recorded</span>;
  return null;
}

function TalkCard({ a, just, clock, read }: { readonly a: Activity; readonly just: boolean; readonly clock: (at: string) => string; readonly read: (a: Activity) => void }) {
  const name = a.kind === 'call' ? `Call ${a.dir === 'out' ? 'to' : 'from'} ${a.title}` : a.title;
  const n = a.people ?? a.who.length;
  const with_ = n > 2 ? `${n} people` : a.who[0] ? `with ${a.who[0]}` : '';
  return (
    <div className="td-m">
      <span className="td-mt">{clock(a.at)}</span>
      <span className="td-mn">
        {a.href ? (
          <a href={a.href} target="_blank" rel="noreferrer">
            {name}
          </a>
        ) : (
          name
        )}
        {just ? <span className="td-just">Just ended</span> : null}
        <small>
          <span className="td-mtm">{clock(a.at)}, </span>
          {lengthOf(a.at, a.end ?? a.at)}
          {with_ ? `, ${with_}` : ''}
        </small>
      </span>
      <TranscriptMark a={a} read={read} />
    </div>
  );
}

function Talk({ c, m, clock, read, folds }: { readonly c: TalkChapter; readonly m: DayModel; readonly clock: (at: string) => string; readonly read: (a: Activity) => void; readonly folds: ReturnType<typeof useFolds> }) {
  const chain = c.talks.length > 1;
  const ins = c.during.filter((a) => a.kind === 'mail-in').length;
  const outs = c.during.filter((a) => a.kind === 'mail-out').length;
  const done = c.during.length - ins - outs;
  const id = `td-f-${c.at}-during`;
  const during = [ins ? `${plural(ins, 'mail')} came in` : '', outs ? `you sent ${outs}` : '', done ? `you closed ${done}` : ''].filter(Boolean).join(', ');
  return (
    <section className="td-ch talk" aria-label={`${clock(c.at)} to ${clock(c.end)}`}>
      <div className="td-when">
        <b>{chain ? 'Back to back' : c.talks[0]!.kind === 'call' ? 'Call' : 'Meeting'}</b>
        {clock(c.at)} to {clock(c.end)}
      </div>
      <div>
        {chain ? (
          <p className="td-p">
            <strong>{WORDS[c.talks.length] ?? c.talks.length} conversations back to back</strong>, {lengthOf(c.at, c.end)} without a break.
          </p>
        ) : null}
        <div className="td-mtg">
          {c.talks.map((a) => (
            <TalkCard key={a.id} a={a} just={a.id === m.fold.justEnded} clock={clock} read={read} />
          ))}
        </div>
        {during ? (
          <>
            <p className="td-during">
              While you talked:{' '}
              <Op id={id} open={folds.open} toggle={folds.toggle}>
                {during}
              </Op>
              .
            </p>
            <Fold id={id} open={folds.open === id} rows={c.during.map(rowOf)} clock={clock} />
          </>
        ) : null}
      </div>
    </section>
  );
}

function Between({ c, clock, folds }: { readonly c: GapChapter; readonly clock: (at: string) => string; readonly folds: ReturnType<typeof useFolds> }) {
  const all = (gs: GapChapter['in']): Activity[] => gs.flatMap((g) => g.items);
  const ins = all(c.in);
  const outs = all(c.out);
  const done = all(c.closed);
  const burst = c.in.filter((g) => g.folded).sort((a, b) => b.items.length - a.items.length)[0];
  const top = topSenders(ins, 1)[0];
  const ids = { in: `td-f-${c.at}-in`, out: `td-f-${c.at}-out`, done: `td-f-${c.at}-done` };
  const op = (id: string, label: ReactNode) => (
    <Op id={id} open={folds.open} toggle={folds.toggle}>
      {label}
    </Op>
  );
  const bits: ReactNode[] = [];
  if (ins.length) {
    const within = burst && burst.items.length >= 10 ? (burst.items.length < ins.length ? `, ${burst.items.length} of them inside the hour after ${clock(burst.at)}` : ' inside the hour') : '';
    const from = top && top[1] > 2 ? `, most from ${top[0]}` : ins.length === 1 && ins[0]!.who[0] ? `, from ${ins[0]!.who[0]}` : '';
    bits.push(
      <span key="in">
        {op(ids.in, `${plural(ins.length, 'mail')} came in`)}
        {within}
        {from}
      </span>,
    );
  }
  if (outs.length)
    bits.push(
      <span key="out">
        {bits.length ? 'you' : 'You'}&nbsp;{op(ids.out, `sent\u00a0${outs.length}`)}
      </span>,
    );
  if (done.length)
    bits.push(
      <span key="done">
        {bits.length ? 'you' : 'You'}&nbsp;
        {op(ids.done, done.length > 1 ? `closed\u00a0${done.length}` : 'closed')}{' '}
        {joined(
          done.slice(0, 4).map((d) => (
            <span key={d.id} className="td-dk">
              {d.key}
            </span>
          )),
        )}
        {done.length > 4 ? ` and ${done.length - 4} more` : ''}
      </span>,
    );
  return (
    <section className="td-ch" aria-label={`${clock(c.at)} to ${clock(c.end)}`}>
      <div className="td-when">
        <b>Mail and work</b>
        {ms(c.end) > ms(c.at) ? `${clock(c.at)} to ${clock(c.end)}` : clock(c.at)}
      </div>
      <div>
        <p className="td-p">
          {joined(bits)}.
        </p>
        {ins.length ? <Fold id={ids.in} open={folds.open === ids.in} rows={ins.map(rowOf)} clock={clock} /> : null}
        {outs.length ? <Fold id={ids.out} open={folds.open === ids.out} rows={outs.map(rowOf)} clock={clock} /> : null}
        {done.length ? <Fold id={ids.done} open={folds.open === ids.done} rows={done.map(rowOf)} clock={clock} /> : null}
      </div>
    </section>
  );
}

const GAP_SAYS: Readonly<Record<DayGap['gap'], string>> = {
  'sign-in': 'Sign in for your tools to see your mail, meetings, and calls here.',
  off: 'Your mail, meetings, and calls show here once an admin switches on a personal template with Microsoft 365 tools in Sprout’s tools.',
  unreached: 'Your mail, meetings, and calls show here once a tool switched on for you reads Microsoft 365. None does yet.',
  failed: 'Your mail, meetings, and calls could not be read just now. Today tries again each minute.',
};

function Gaps({ gaps, own }: { readonly gaps: readonly DayGap[]; readonly own: boolean }) {
  if (own) return <p className="td-note">Reading your mail, meetings, and calls…</p>;
  return (
    <>
      {gaps.map((g) => (
        <p key={g.source} className="td-note">
          {GAP_SAYS[g.gap]}
          {g.signIn ? (
            <>
              {' '}
              <a href={g.signIn}>Sign in</a>
            </>
          ) : null}
        </p>
      ))}
    </>
  );
}

/** The transcript reader: who spoke and when, read live as the person, with the meeting in Teams beside it. */
function Reader({ a, close }: { readonly a: Activity | undefined; readonly close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const q = useQuery({ queryKey: ['day-transcript', a?.transcriptRef], queryFn: ({ signal }) => get<Transcript>(`/api/v1/day/transcript?ref=${encodeURIComponent(a!.transcriptRef!)}`, signal), enabled: !!a?.transcriptRef, staleTime: 5 * 60_000, retry: false });
  useEffect(() => {
    const d = ref.current;
    if (a && d && !d.open) d.showModal?.();
    if (!a && d?.open) d.close();
  }, [a]);
  return (
    <dialog className="td-reader" ref={ref} aria-label={a ? `Transcript of ${a.title}` : 'Transcript'} onClose={close} onClick={(e) => e.target === ref.current && close()}>
      {a ? (
        <div className="td-rd">
          <header className="td-rh">
            <div>
              <p className="td-rk">Transcript</p>
              <h3>{a.title}</h3>
            </div>
            {a.href ? (
              <a className="td-open" href={a.href} target="_blank" rel="noreferrer">
                Open in Teams
                <Icon name="open" size={12} />
              </a>
            ) : null}
            <button type="button" className="td-x" aria-label="Close" onClick={close}>
              <Icon name="close" size={14} />
            </button>
          </header>
          <div className="td-rb">
            {q.isPending ? <p className="td-note">Reading the transcript…</p> : null}
            {q.isError ? <p className="td-note">{(q.error as Error).message}</p> : null}
            {q.data ? (
              <ol className="td-lines">
                {q.data.lines.map((l, i) => (
                  <li key={i}>
                    <span className="td-lt">{l.at}</span>
                    <span>
                      <b>{l.who || 'Someone'}</b>
                      {l.text}
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
            {q.data?.cut ? <p className="td-note">The transcript is longer than the hub passes on. Open it in Teams for the rest.</p> : null}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

function Story({ m, read }: { readonly m: DayModel; readonly read: (a: Activity) => void }) {
  const clock = clockOf(m.zone);
  const folds = useFolds();
  const now = new Date().toISOString();
  const out: ReactNode[] = [];
  let placed = !m.today;
  const nowLine = <div key="now" className="td-now"><span>Now, {clock(now)}</span><i /></div>;
  m.fold.chapters.forEach((c: Chapter) => {
    if (!placed && ms(c.at) > ms(now)) {
      out.push(nowLine);
      placed = true;
    }
    out.push(c.kind === 'talk' ? <Talk key={`t${c.at}`} c={c} m={m} clock={clock} read={read} folds={folds} /> : <Between key={`g${c.at}`} c={c} clock={clock} folds={folds} />);
  });
  if (!placed) out.push(nowLine);
  if (!m.fold.chapters.length) out.unshift(<p key="none" className="td-p td-quiet">{m.today ? 'Nothing yet today.' : 'Nothing that day.'}</p>);
  return <div className="td-story">{out}</div>;
}

/** The section: its heading with the day and the arrows to the days beside it, the chapters, and what it cannot see. */
export function YourDay() {
  const [day, setDay] = useState<string | undefined>();
  const [reading, setReading] = useState<Activity | undefined>();
  const own = useQuery({ queryKey: ['day', day ?? 'today', 'own'], queryFn: ({ signal }) => get<DayModel>(dayUrl(day, true), signal), staleTime: 30_000, retry: false });
  const all = useQuery({ queryKey: ['day', day ?? 'today', 'all'], queryFn: ({ signal }) => get<DayModel>(dayUrl(day, false), signal), staleTime: 30_000, retry: false, refetchInterval: (q) => (q.state.data?.today ? AGAIN_MS : false), refetchOnWindowFocus: true });
  const m = all.data ?? own.data;
  const c = m?.fold.counts;
  const hint = c ? [c.talks ? plural(c.talks, 'conversation') : '', c.in ? `${c.in} in` : '', c.out ? `${c.out} sent` : '', c.closed ? `${c.closed} closed` : ''].filter(Boolean).join(', ') : '';
  return (
    <section className="td-sec td-day" id="day" aria-label={SECTION_WORD.day}>
      <h2 className="td-sh">
        <span className="td-sn">{SECTION_WORD.day}</span>
        {m && !m.today ? <span className="td-ss">{m.label}</span> : null}
        {hint ? <span className="td-ss">{hint}</span> : null}
        <span className="td-arrows">
          <button type="button" className="td-arrow" aria-label="The day before" disabled={!m} onClick={() => m && setDay(m.prev)}>
            <Icon name="left" size={14} />
          </button>
          <button type="button" className="td-arrow" aria-label="The day after" disabled={!m?.next} onClick={() => m?.next && setDay(m.next)}>
            <Icon name="right" size={14} />
          </button>
        </span>
      </h2>
      {m ? (
        <>
          <Story m={m} read={setReading} />
          <Gaps gaps={m.gaps} own={!all.data && !all.isError} />
        </>
      ) : own.isError ? (
        <p className="td-note">{(own.error as Error).message}</p>
      ) : (
        <p className="td-note">Reading your day…</p>
      )}
      <Reader a={reading} close={() => setReading(undefined)} />
    </section>
  );
}
