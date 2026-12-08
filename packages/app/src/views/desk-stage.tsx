/**
 * The Desk's review stage (VAN-5017): the open row on what it changes,
 * who asks and since when, why it sits where it does, how it got here, the
 * note box, and its acts in one bar. An act sends its call once with its
 * own key until it fails. On a desktop, a approves, d declines or sends
 * back, n rules a conflict not one, r goes to the note, and Enter opens
 * the full page; none of them fires while the reader types.
 */
import { typing } from '../lib/keys.ts';
import { SnoozeMenu } from './snooze-menu.tsx';
import { ItemQuestion } from './item-question.tsx';
import { useEffect, useRef, useState } from 'react';
import type { Act, HistoryView, StageAt, StageView } from '../../../hub/src/web/desk-stage-model.ts';
import { VERB, actBody, needsBatch, noteLabel, openWord, tickLabel, type NeedValues } from '../../../hub/src/web/desk-stage-model.ts';
import { lookOf } from '../../../hub/src/web/desk-model.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import { LANE_WORD, daysTo } from '../../../hub/src/desk/words.ts';
import { calendarDay, dayOf, whenText } from '../../../hub/src/day.ts';
import { tookText } from '../../../hub/src/tracking/took.ts';
import { money, runHref, shortWhen } from '../../../hub/src/floor/words.ts';
import { send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { Ago, AskerLine, DeskGlyph } from './desk-marks.tsx';
import { ItemFolds, StageBody } from './desk-stage-body.tsx';
import { AskButton, Effects, EndLine } from './desk-stage-ends.tsx';
import { NeedFields, NeedLines, ready, SuggestionLines, suggestedNote, suggestedValues } from './desk-stage-needs.tsx';
import { Time } from '../kit/time.tsx';

const KEYS: Record<NonNullable<Act['key']>, string> = { a: 'A', d: 'D', n: 'N' };
const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);


/** The stats and the chain from the reader's act to the milestone, or nothing when acting frees nothing. */
function Why({ r }: { readonly r: DeskRow }) {
  const w = r.weight;
  if (!w.frees && !w.milestone) return null;
  const now = Date.now();
  const due = w.milestone ? daysTo(w.milestone.date, now) : null;
  const act = r.form === 'question' || r.form === 'mention' ? 'you answer' : 'you act';
  const stats: [string, string, string][] = [
    [String(w.frees), w.frees === 1 ? 'item' : 'items', `free up when ${act}`],
    ...(w.urgency ? [[cap(w.urgency), '', 'the most urgent of them'] as [string, string, string]] : []),
    ...(w.milestone && due ? [[String(Math.abs(due.n)), due.n < 0 ? (due.n === -1 ? 'day late' : 'days late') : due.n === 1 ? 'day' : 'days', `to ${w.milestone.title}, ${calendarDay(w.milestone.date, dayOf(now))}`] as [string, string, string]] : []),
  ];
  return (
    <section className="sg-moves" aria-label="Why it is here">
      <h3 className="sg-h">Why it is here</h3>
      <div className="sg-stats" style={{ ['--n' as string]: stats.length }}>
        {stats.map(([big, unit, line]) => (
          <div key={line} className="sg-stat">
            <b>
              {big}
              {unit ? <em>{unit}</em> : null}
            </b>
            <span>{line}</span>
          </div>
        ))}
      </div>
      <h3 className="sg-h">What it frees</h3>
      <ol className="sg-chain">
        <li className="you">
          <i aria-hidden="true" />
          <span className="sg-cx">
            <span>{cap(act)}</span>
          </span>
          <span className="sg-cm">now</span>
        </li>
        <li className="self">
          <i aria-hidden="true" />
          <span className="sg-cx">
            <KeyChip k={r.key} {...(r.keyHref ? { href: r.keyHref } : {})} />
            <span>{r.title}</span>
          </span>
        </li>
        {w.freed.map((f) => (
          <li key={f.key} className={f.depth > 1 ? 'in' : ''}>
            <i aria-hidden="true" />
            <span className="sg-cx">
              <KeyChip k={f.key} href={f.url} />
              <span>{f.title}</span>
            </span>
            {f.urgency ? <span className="sg-cm">{cap(f.urgency)}</span> : null}
          </li>
        ))}
        {w.frees > w.freed.length ? (
          <li className="in">
            <i aria-hidden="true" />
            <span className="sg-cx">
              <span>{`and ${w.frees - w.freed.length} more`}</span>
            </span>
          </li>
        ) : null}
        {w.milestone && due ? (
          <li className="ms">
            <i aria-hidden="true" />
            <span className="sg-cx">
              <KeyChip k={w.milestone.key} href={w.milestone.url} />
              <span>{w.milestone.title}</span>
            </span>
            <span className="sg-cm">{`${calendarDay(w.milestone.date, dayOf(now))}, ${due.text === 'today' ? 'today' : due.n < 0 ? due.text : `in ${due.text}`}`}</span>
          </li>
        ) : null}
      </ol>
    </section>
  );
}

/** How it got here: the run that acted on the item, folded, with its steps, time, and spend, and each step in order. */
function History({ h }: { readonly h: HistoryView | null }) {
  if (!h) return null;
  const facts = [`${h.steps} step${h.steps === 1 ? '' : 's'}`, tookText(h.ms), ...(h.spend ? [`${money(h.spend.amount, h.spend.currency)} spent`] : [])];
  return (
    <details className="sg-how">
      <summary>
        <Icon name="right" size={12} />
        <b>How it got here</b>
        {facts.map((f) => (
          <span key={f}>{f}</span>
        ))}
      </summary>
      <ol className="sg-steps">
        {h.events.map((e, i) => (
          <li key={i}>
            <span className="sg-n">{i + 1}</span>
            <span className="sg-step">
              <KeyChip k={e.key} /> {e.what}
            </span>
            <Time at={e.at} title={whenText(e.at)}>
              {shortWhen(e.at)}
            </Time>
          </li>
        ))}
      </ol>
      {h.steps > h.events.length ? (
        <p className="sg-meta">
          <span>{`${h.steps - h.events.length} more steps on the run's page`}</span>
        </p>
      ) : null}
      <p className="sg-meta">
        <a className="link" href={runHref(h.id)}>{`Open ${h.name}`}</a>
      </p>
    </details>
  );
}

/** The cards a proposal's tick may keep. */
const tickable = (s: StageView): readonly string[] => (s.form === 'proposal' && s.acts.some((a) => a.ticks) ? s.cards.map((c) => c.id) : []);

function Stage({ s, at, of, snooze, onDone }: { readonly s: StageView; readonly at: number; readonly of: number; readonly snooze?: readonly string[] | undefined; readonly onDone: (said: Said) => void }) {
  const r = s.row;
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const all = tickable(s);
  const [on, setOn] = useState<ReadonlySet<string>>(() => new Set(all));
  const keys = useRef(new Map<Act, string>());
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [vals, setVals] = useState<NeedValues>(() => suggestedValues(s.acts));
  // An act that waits for words is not pressable until the note has some (VANR-392).
  const [noted, setNoted] = useState(() => suggestedNote(s.acts).trim() !== '');
  const can = (a: Act): boolean => ready(a, vals) && !(a.needsNote && !noted);
  const box = noteLabel(s);
  const look = lookOf(r);

  const run = (a: Act): void => {
    const words = noteRef.current?.value.trim() ?? '';
    if (!ready(a, vals) || (a.needsNote && !words)) return;
    const key = keys.current.get(a) ?? crypto.randomUUID();
    keys.current.set(a, key);
    setBusy(true);
    setErr(null);
    // An act whose move needs values sends them and the move as one request; a refusal the card could not know shows its reason.
    const sent = a.needs?.inputs.length
      ? send<{ readonly results: readonly { readonly status: string; readonly line: string }[] }>('POST', '/api/v1/items/batch', needsBatch(a, r.key, words, vals, key)).then((b) => {
          const refused = b.results.find((x) => x.status === 'refused');
          if (refused) throw new Error(refused.line);
          return {};
        })
      : send<{ readonly state?: string; readonly message?: string }>('POST', a.api, actBody(a, words, [...on], all.length), { 'idempotency-key': key });
    sent
      .then((j: { readonly state?: string; readonly message?: string }) => {
        if (j?.state === 'failed') throw new Error(j.message || 'It did not go through.');
        onDone({ text: a.outcome ? `${a.label}: ${a.outcome.after}` : `${a.label}: done.`, ...(a.outcome?.href ? { href: a.outcome.href } : {}), key: r.key, ...(r.keyHref ? { keyHref: r.keyHref } : {}) });
      })
      .catch((e: Error) => {
        keys.current.delete(a);
        setBusy(false);
        setErr(e.message);
      });
  };

  // The keys reach the stage's acts from anywhere on the page, unless the reader types or a dialog is open.
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      if (e.key === 'a' || e.key === 'd' || e.key === 'n') {
        const a = s.acts.find((x) => x.key === e.key);
        if (a && !busy && !(a.ticks && !on.size) && can(a)) {
          e.preventDefault();
          runRef.current(a);
        }
      } else if (e.key === 'r' && noteRef.current) {
        e.preventDefault();
        noteRef.current.focus();
      } else if (e.key === 'Enter' && !(e.target instanceof Element && e.target.closest('a,button'))) {
        e.preventDefault();
        navigate(r.href);
      }
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, [s, busy, on, vals, noted, r.href]);

  const title = s.form === 'record' ? s.lead : r.title;
  return (
    <article className="stage" aria-label={`${LANE_WORD[r.lane]}: ${r.title}`}>
      <header className="sg-head">
        <span className="sg-by">
          <AskerLine a={s.form === 'question' ? s.by : r.who} />
          <span>{VERB[r.form]}</span>
          <Ago at={s.form === 'question' ? s.at : r.at} />
        </span>
        <span className="sg-key">
          <KeyChip k={r.key} {...(r.keyHref ? { href: r.keyHref } : {})} />
          {r.also ? (
            <>
              <span>and</span>
              <KeyChip k={r.also.key} {...(r.also.href ? { href: r.also.href } : {})} />
            </>
          ) : null}
        </span>
        <span className="sg-of">
          {at} of {of}
        </span>
      </header>
      <p className={`sg-state t-${look.tone}`}>
        <DeskGlyph g={look.glyph} tone={look.tone} size={14} />
        <span>{look.word}</span>
      </p>
      <h2 className="sg-title">{title}</h2>
      {'end' in s ? <EndLine e={s} /> : null}
      {s.form === 'question' ? <ItemQuestion card={s.card} onDone={(text) => onDone({ text, key: r.key, ...(r.keyHref ? { keyHref: r.keyHref } : {}) })} /> : null}
      <StageBody s={s} ticks={{ on, set: (id, v) => setOn((o) => (v ? new Set([...o, id]) : new Set([...o].filter((x) => x !== id)))) }} />
      <SuggestionLines acts={s.acts} />
      {box ? (
        <label className="sg-note">
          <span className="sg-nl">{box.label}</span>
          <textarea ref={noteRef} className="field" rows={3} maxLength={4000} placeholder={box.placeholder} defaultValue={suggestedNote(s.acts)} onInput={(e) => setNoted(e.currentTarget.value.trim() !== '')} />
        </label>
      ) : null}
      <NeedFields acts={s.acts} vals={vals} set={(need, v) => setVals((o) => ({ ...o, [need]: v }))} />
      {'end' in s ? <Effects acts={s.acts} closed={s.closed} ask /> : null}
      <NeedLines acts={s.acts} vals={vals} open={openWord(r)} wordsSaid={noted || Boolean(box?.asks)} />
      <div className="sg-bar">
        {s.acts.map((a) => (
          <button key={a.label} type="button" className={`btn${a.primary ? ' primary' : ''}`} disabled={busy || Boolean(a.ticks && !on.size) || !can(a)} onClick={() => run(a)} {...(a.outcome ? { title: a.outcome.before } : {})}>
            <Icon name={a.icon} size={14} />
            <span className="lbl">{a.ticks ? tickLabel(on.size, all.length) : a.label}</span>
            {a.key ? <kbd>{KEYS[a.key]}</kbd> : null}
          </button>
        ))}
        {'end' in s ? <AskButton about={{ item: r.key }} /> : null}
        {snooze ? <SnoozeMenu item={r.key} choices={snooze} onDone={(until) => onDone({ text: `Snoozed: off your Desk until ${until.charAt(0).toLowerCase()}${until.slice(1)}.`, key: r.key, ...(r.keyHref ? { keyHref: r.keyHref } : {}) })} /> : null}
        <a className="btn" href={r.href}>
          <Icon name="out" size={14} />
          <span className="lbl">{openWord(r)}</span>
          <kbd>Enter</kbd>
        </a>
        <span className="sg-keys">J / K next</span>
      </div>
      {err ? (
        <p className="sg-err" role="alert">
          {err}
        </p>
      ) : null}
      <ItemFolds s={s} />
      <Why r={r} />
      {'item' in s ? <History h={s.item.history} /> : null}
    </article>
  );
}

/** What the last act on the stage did, said once it landed (VAN-5039). */
export interface Said {
  readonly text: string;
  readonly href?: string;
  readonly key: string;
  readonly keyHref?: string;
}

/** The line that says what the last act did, with the run or the Floor to open when one started. */
export function SaidLine({ said, onClose }: { readonly said: Said; readonly onClose: () => void }) {
  return (
    <p className="sg-said-line" role="status">
      <Icon name="check" size={14} />
      <span>
        <KeyChip k={said.key} {...(said.keyHref ? { href: said.keyHref } : {})} /> {said.text}
        {said.href ? (
          <>
            {' '}
            <a className="link" href={said.href}>
              {said.href === '/floor' ? 'Open the Floor' : 'Open its run'}
            </a>
          </>
        ) : null}
      </span>
      <button type="button" className="btn ghost sm icon" aria-label="Dismiss" onClick={onClose}>
        <Icon name="close" size={12} />
      </button>
    </p>
  );
}

/** The stage for the open row, or the line that says all is clear, or that the row stopped waiting. */
export function DeskStage({ at, onDone }: { readonly at: StageAt; readonly onDone: (said: Said) => void }) {
  if ('empty' in at)
    return (
      <article className="stage sg-empty">
        <h2 className="sg-title">{at.gone ? 'This no longer waits on you.' : 'All clear.'}</h2>
        <p className="sg-meta">
          <span>{at.gone ? 'Someone answered it, or it moved. Pick another row.' : 'Nothing waits on you. Your agents keep working on the Floor.'}</span>
        </p>
      </article>
    );
  return <Stage key={at.stage.row.id} s={at.stage} at={at.at} of={at.of} snooze={at.snooze} onDone={onDone} />;
}
