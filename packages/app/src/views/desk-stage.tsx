/**
 * The Desk's card (VAN-5017): one row as one question. Its kind in its
 * color, the question as the headline, who asks and since when, the thing
 * it is about, and the verdicts in one strip, each saying where it leads.
 * A verdict that needs words or values opens its own short form first;
 * one that needs nothing goes at once. A verdict that waits on what only
 * the item's page gives is never a button: it is a line of what it needs,
 * and where it is the one the card would lead with, the card leads with
 * the step that meets the wait instead (VANW-1492). Where the hub found an item the
 * card's item may repeat, a line says so and opens the two side by side.
 * Why it sits here and how it got here fold away under the strip. An act
 * sends its call once with its own key until it fails. On a desktop, a, d,
 * and n pick a verdict, r opens a note, Escape closes a verdict's form, and
 * Enter opens the full page; none of them fires while the reader types.
 */
import { AskChief } from '../frame/ask-chief.tsx';
import { KeptNote, WriteError } from '../kit/controls.tsx';
import { useFrame } from '../lib/frame.ts';
import { EmptyState } from '../kit/empty-state.tsx';
import { typing } from '../lib/keys.ts';
import { SnoozeMenu, snoozedUntil } from './snooze-menu.tsx';
import { SproutPickLine } from './desk-sprout-pick.tsx';
import { ItemQuestion } from './item-question.tsx';
import { useEffect, useRef, useState } from 'react';
import type { Act, Ends, StageAt, StageView } from '../../../hub/src/web/desk-stage-model.ts';
import { actBody, needsBatch, nextStep, noteLabel, openWord, tickLabel, verbOf, waits, workToFile, type NeedValues, type NextStep } from '../../../hub/src/web/desk-stage-model.ts';
import { lookOf } from '../../../hub/src/web/desk-model.ts';
import { LANE_WORD } from '../../../hub/src/desk/words.ts';
import { stackCount, type Line } from '../../../hub/src/desk/stack.ts';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { useDraft } from '../lib/draft.ts';
import { useStopped } from '../lib/release.ts';
import { isMovedOn, noteMovedOn, useSeen } from '../lib/seen.ts';
import { navigate } from '../lib/router.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { Ago, AskerLine, DeskGlyph, WhereChip } from './desk-marks.tsx';
import { StackCard } from './desk-stack.tsx';
import { SetCard } from './desk-set.tsx';
import { ItemFolds, StageBody } from './desk-stage-body.tsx';
import { AskButton, Effects, EndLine } from './desk-stage-ends.tsx';
import { NeedFields, NeedLines, ready, SuggestionLines, suggestedNote, suggestedValues, WaitLines } from './desk-stage-needs.tsx';
import { History, Why } from './desk-stage-folds.tsx';
import { Compare, RepeatLine } from './desk-compare.tsx';
import { reviewSays } from '../../../hub/src/review/contract.ts';
import { buildersHref } from '../../../hub/src/floor/words.ts';

const KEYS: Record<NonNullable<Act['key']>, string> = { a: 'A', d: 'D', n: 'N', f: 'F', s: 'S' };

/** An act that opens a page of this app, never another site. */
const inApp = (href: string): boolean => href.startsWith('/');

/** The cards a proposal's tick may keep. */
const tickable = (s: StageView): readonly string[] => (s.form === 'proposal' && s.acts.some((a) => a.ticks) ? s.cards.map((c) => c.id) : s.form === 'batch' ? s.rows.map((r) => r.ref) : []);

/** The line under the question that names what it is about, where the card's body does not already. */
function leadOf(s: StageView): string | null {
  switch (s.form) {
    case 'record':
      return s.lead;
    case 'question':
      return s.item.title;
    case 'approval':
    case 'gate':
    case 'insight':
      return s.row.title;
    case 'review':
      return reviewSays(s.review);
    default:
      return null;
  }
}

/** Where the other end is worth a line on the card's face: an agent at work, waiting, or gone. */
const endShows = (s: StageView): boolean => 'end' in s && ['running', 'waiting', 'stopped', 'ended'].includes(s.end.where);

/** The step that meets the wait the card leads with: Sprout's work on the item's step where it has one, and the part of its page that meets it. */
function FixStrip({ s, first }: { readonly s: StageView; readonly first: NonNullable<NextStep['first']> }) {
  const r = s.row;
  const step = 'step' in s ? s.step : undefined;
  return (
    <div className="sg-verdicts" role="group" aria-label="What it needs first">
      {step ? <AskButton about={{ item: r.key }} step={step} verdict="In a chat beside this card" /> : null}
      <a className={`sg-v${step ? '' : ' primary'}`} href={first.need.section ? `${r.href}#${first.need.section}` : r.href}>
        <span className="sg-vl">
          {first.need.fix}
          <Icon name="out" size={12} />
        </span>
        <span className="sg-vr">On its page</span>
      </a>
    </div>
  );
}

/** The verdicts open now in one strip: each its label, its key, and where it leads. */
function Verdicts({ s, on, all, busy, picked, choose }: { readonly s: StageView; readonly on: number; readonly all: number; readonly busy: boolean; readonly picked: Act | null; readonly choose: (a: Act) => void }) {
  const open = s.acts.filter((a) => !waits(a));
  if (!open.length) return null;
  return (
    <div className="sg-verdicts" role="group" aria-label="Your answer">
      {open.map((a) =>
        a.href ? (
          <a key={a.label} className={`sg-v${a.primary ? ' primary' : ''}`} href={a.href} {...(inApp(a.href) ? {} : { target: '_blank', rel: 'noopener' })}>
            <span className="sg-vl">
              {a.label}
              {!inApp(a.href) ? <Icon name="out" size={12} /> : a.key ? <kbd>{KEYS[a.key]}</kbd> : null}
            </span>
            {a.result ? <span className="sg-vr">{a.result}</span> : null}
          </a>
        ) : (
        <button key={a.label} type="button" className={`sg-v${a.primary ? ' primary' : ''}`} aria-pressed={picked === a} disabled={busy || Boolean(a.ticks && !on)} onClick={() => choose(a)} {...(a.outcome ? { title: a.outcome.before } : {})}>
          <span className="sg-vl">
            {a.ticks ? tickLabel(on, all, a.label) : a.label}
            {a.key ? <kbd>{KEYS[a.key]}</kbd> : null}
          </span>
          {a.result ? <span className="sg-vr">{a.result}</span> : null}
        </button>
        ),
      )}
    </div>
  );
}

function Stage({ s, at, of, snooze, onDone }: { readonly s: StageView; readonly at: number; readonly of: number; readonly snooze?: readonly string[] | undefined; readonly onDone: (said: Said) => void }) {
  const r = s.row;
  const [err, setErr] = useState<string | null>(null);
  const seen = useSeen();
  const { refresh } = useActs();
  // Its press was refused because the item moved on, on a page that no longer updates: nothing here is sure to stand until it is read again.
  const behind = useStopped() && isMovedOn(err);
  const [busy, setBusy] = useState(false);
  const all = tickable(s);
  const [on, setOn] = useState<ReadonlySet<string>>(() => new Set(all));
  const keys = useRef(new Map<Act, string>());
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [vals, setVals] = useState<NeedValues>(() => suggestedValues(s.acts));
  // What the reader typed is kept in this tab until it is sent.
  const [typed, keep] = useDraft(`card:${r.key}`);
  const [noted, setNoted] = useState(() => (typed || suggestedNote(s.acts)).trim() !== '');
  // The verdict whose form is open, a note the reader asked for, and the side-by-side of a repeat.
  const [picked, setPicked] = useState<Act | null>(null);
  const [noting, setNoting] = useState(false);
  const [comparing, setComparing] = useState(false);
  const repeat = s.form === 'move' ? s.repeat : null;
  const box = noteLabel(s);
  const look = r.form === 'review' ? { ...lookOf(r), glyph: 'approve' as const, tone: 'amber' as const } : lookOf(r);
  const said = (text: string, a?: Act): Said => ({ text, ...(a?.outcome?.href ? { href: a.outcome.href } : {}), key: r.key, ...(r.keyHref ? { keyHref: r.keyHref } : {}) });
  // A verdict is pressable unless the item lacks what only its page gives; the words and values it needs, its form asks for.
  const can = (a: Act): boolean => !waits(a);
  const next = nextStep(s);
  // A note already written, such as the one an agent's pick fills in (VAN-3158), asks nothing more: one press.
  const asks = (a: Act): boolean => Boolean(a.needs?.inputs.length) || (Boolean(a.needsNote) && !noted);

  const run = (a: Act): void => {
    const words = noteRef.current?.value.trim() ?? '';
    if (!ready(a, vals) || (a.needsNote && !words)) return;
    const key = keys.current.get(a) ?? crypto.randomUUID();
    keys.current.set(a, key);
    setBusy(true);
    setErr(null);
    // An act whose move needs values sends them and the move as one request; a refusal the card could not know shows its reason.
    const batch = (actions: readonly Record<string, unknown>[]) =>
      send<{ readonly results: readonly { readonly status: string; readonly key?: string; readonly line: string; readonly moved?: string }[] }>('POST', '/api/v1/items/batch', { actions }, seen).then((b) => {
        const refused = b.results.find((x) => x.status === 'refused');
        if (refused?.moved) noteMovedOn(refused.moved);
        if (refused) throw new Error(refused.moved ?? refused.line);
        return b.results;
      });
    // Work a request becomes is filed first, and links came-from it beside the move (VAN-3155).
    const file = workToFile(a, r.title, vals, key);
    const sent = a.needs?.inputs.length
      ? (file ? batch([file]).then((made) => made[0]?.key) : Promise.resolve(undefined)).then((made) =>
          batch([...(made ? [{ verb: 'link', key: `${key}:link:came-from`, item: made, rel: 'came-from', target: r.key }] : []), ...needsBatch(a, r.key, words, vals, key).actions]).then(() => ({})),
        )
      : send<{ readonly state?: string; readonly message?: string }>(a.method, a.api, actBody(a, words, [...on], all.length), { 'idempotency-key': key, ...seen });
    sent
      .then((j: { readonly state?: string; readonly message?: string }) => {
        if (j?.state === 'failed') throw new Error(j.message || 'It did not go through.');
        keep('');
        onDone(said(a.outcome ? `${a.label}: ${a.outcome.after}` : `${a.label}: done.`, a));
      })
      .catch((e: Error) => {
        keys.current.delete(a);
        setBusy(false);
        setErr(e.message);
        if (isMovedOn(e.message)) void refresh().catch(() => undefined);
      });
  };
  // A verdict that needs words or values opens its form; one that needs nothing goes now.
  const choose = (a: Act): void => {
    if (a.href && inApp(a.href)) return navigate(a.href);
    if (a.href) return void window.open(a.href, '_blank', 'noopener');
    if (asks(a) && picked !== a) return setPicked(a);
    run(a);
  };

  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if (behind) return;
      if (e.key === 'Escape' && picked) return setPicked(null);
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      const a = s.acts.find((x) => x.key === e.key);
      if (a) {
        if (!busy && !(a.ticks && !on.size) && can(a)) {
          e.preventDefault();
          chooseRef.current(a);
        }
      } else if (e.key === 'r' && box) {
        e.preventDefault();
        setNoting(true);
        setTimeout(() => noteRef.current?.focus());
      } else if (e.key === 'Enter' && !(e.target instanceof Element && e.target.closest('a,button'))) {
        e.preventDefault();
        navigate(r.href);
      }
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, [s, busy, on, picked, box, r.href, behind]);

  const lead = leadOf(s);
  const showNote = Boolean(box) && (noting || Boolean(picked?.note) || noted);
  return (
    <article className={behind ? 'stage behind' : 'stage'} aria-label={`${LANE_WORD[r.lane]}: ${r.title}`}>
      <header className="sg-head">
        <span className={`sg-tag t-${look.tone}`}>
          <DeskGlyph g={look.glyph} tone={look.tone} size={13} />
          <span>{look.word}</span>
        </span>
        {r.form === 'approval' ? null : <KeyChip k={r.key} {...(r.keyHref ? { href: r.keyHref } : {})} />}
        {r.also ? <KeyChip k={r.also.key} {...(r.also.href ? { href: r.also.href } : {})} /> : null}
        {snooze ? <SnoozeMenu items={[r.key]} choices={snooze} onDone={(until) => onDone(said(snoozedUntil(until)))} /> : null}
        <span className="sg-of">
          {at} of {of}
        </span>
      </header>
      <h2 className="sg-ask">{next.ask}</h2>
      <p className="sg-by">
        {s.form === 'review' ? <b>{s.review.plan}</b> : <AskerLine a={s.form === 'question' ? s.by : r.who} />}
        <span>{verbOf(s)}</span>
        <Ago at={s.form === 'question' ? s.at : r.at} />
        {r.started ? <span>{r.started}</span> : null}
      </p>
      {endShows(s) && 'end' in s ? <EndLine e={s} /> : null}
      {repeat && !comparing ? <RepeatLine r={repeat} onCompare={() => setComparing(true)} /> : null}
      {repeat && comparing ? (
        <Compare r={repeat} onBack={() => setComparing(false)} onDone={(text) => onDone(said(text))} />
      ) : (
        <>
          {lead ? (
            <p className="sg-lead">
              {s.form === 'approval' && s.where ? <WhereChip where={s.where} /> : null}
              {lead}
            </p>
          ) : null}
          {s.form === 'question' || (s.form === 'record' && s.card) ? <ItemQuestion card={s.card!} onDone={(text) => onDone(said(text))} /> : null}
          <StageBody s={s} ticks={{ on, set: (id, v) => setOn((o) => (v ? new Set([...o, id]) : new Set([...o].filter((x) => x !== id)))) }} />
          <SproutPickLine s={s} />
          {picked ? null : <SuggestionLines acts={s.acts} />}
          {next.first ? <FixStrip s={s} first={next.first} /> : null}
          {/* A record's verdicts and their note stay pinned at the foot of the pane while its case scrolls (VANW-1179). */}
          <div className={s.form === 'record' || s.form === 'batch' ? 'sg-pin' : 'sg-acts'}>
          <Verdicts s={s} on={on.size} all={all.length} busy={busy} picked={picked} choose={choose} />
          <WaitLines acts={s.acts} lead={next.first?.act} />
          {picked ? (
            <section className="sg-pick" aria-label={picked.label}>
              <SuggestionLines acts={[picked]} />
              <NeedFields acts={[picked]} vals={vals} set={(need, v) => setVals((o) => ({ ...o, [need]: v }))} />
            </section>
          ) : null}
          {showNote && box ? (
            <label className="sg-note">
              <span className="sg-nl">{picked?.noteAsk ? picked.noteAsk.label : picked?.needsNote ? 'Why? (needed)' : box.label}</span>
              <textarea ref={noteRef} className="field" rows={picked?.noteAsk ? 1 : 3} maxLength={4000} placeholder={picked?.noteAsk ? picked.noteAsk.placeholder : picked?.needsNote ? 'Say why' : box.placeholder} defaultValue={typed || suggestedNote(s.acts)} onInput={(e) => (keep(e.currentTarget.value), setNoted(e.currentTarget.value.trim() !== ''))} autoFocus={Boolean(picked)} />
            </label>
          ) : null}
          {picked ? (
            <>
              <NeedLines acts={[picked]} vals={vals} wordsSaid={noted} />
              <div className="sg-confirm">
                <button type="button" className="btn primary" disabled={busy || !ready(picked, vals) || (Boolean(picked.needsNote) && !noted)} onClick={() => run(picked)}>
                  <Icon name={picked.icon} size={14} />
                  <span className="lbl">{picked.label}</span>
                </button>
                <button type="button" className="btn ghost" onClick={() => setPicked(null)}>
                  Cancel
                </button>
              </div>
            </>
          ) : null}
          </div>
        </>
      )}
      <KeptNote error={err} text={typed} />
      <WriteError text={err ?? null} />
      <div className="sg-foot">
        {box && !showNote ? (
          <button type="button" className="btn ghost sm" onClick={() => setNoting(true)}>
            <Icon name="chat" size={13} />
            <span className="lbl">{box.asks ? box.label : 'Add a note'}</span>
          </button>
        ) : null}
        {s.form === 'review' ? <AskButton about={{ item: r.key }} small /> : 'end' in s && !(next.first && s.step) ? <AskButton about={{ item: r.key }} step={s.step} small /> : null}
        <a className="btn ghost sm" href={r.href}>
          <Icon name="out" size={13} />
          <span className="lbl">{openWord(r)}</span>
          <kbd>Enter</kbd>
        </a>
        <span className="sg-keys">J / K to move</span>
      </div>
      <div className="sg-folds">
        <ItemFolds s={s} />
        <Why r={r} />
        {'item' in s ? <History h={s.item.history} /> : null}
        {'end' in s ? <EffectsFold acts={s.acts} closed={s.closed} step={s.step} end={endShows(s) ? undefined : s} /> : s.form === 'review' ? <EffectsFold acts={s.acts} closed={[]} /> : null}
      </div>
    </article>
  );
}

/** What each verdict does in full, who is on the other end, and the moves not open to the reader, folded. */
function EffectsFold({ acts, closed, step, end }: { readonly acts: readonly Act[]; readonly closed: Ends['closed']; readonly step?: string | undefined; readonly end?: Ends | undefined }) {
  if (!acts.some((a) => a.outcome) && !closed.length) return null;
  return (
    <details className="sg-how">
      <summary>
        <Icon name="right" size={12} />
        <b>What each answer does</b>
        {closed.length ? <span>{`${closed.length} not open to you`}</span> : null}
      </summary>
      <div className="sg-said">
        {end ? <EndLine e={end} /> : null}
        <Effects acts={acts} closed={closed} ask step={step} />
      </div>
    </details>
  );
}

/** What the last act on the stage did, said once it landed (VAN-5039). */
export interface Said {
  readonly text: string;
  readonly href?: string;
  /** The one item it was about; none when it answered for several. */
  readonly key?: string;
  readonly keyHref?: string;
  /** Rows of the card the act left alone, which stay in the list. */
  readonly kept?: readonly string[];
}

/** The line that says what the last act did, with the run or the Floor to open when one started. */
export function SaidLine({ said, onClose }: { readonly said: Said; readonly onClose: () => void }) {
  return (
    <p className="sg-said-line" role="status">
      <Icon name="check" size={14} />
      <span>
        {said.key ? <KeyChip k={said.key} {...(said.keyHref ? { href: said.keyHref } : {})} /> : null} {said.text}
        {said.href ? (
          <>
            {' '}
            <a className="link" href={said.href}>
              {said.href === buildersHref() ? 'Open Builders' : 'See the agent\'s work'}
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

/** The question an empty Desk hands the chief of staff. */
const EMPTY_ASK = 'Nothing waits on me. What should I work on next?';

/** The card for the open row, or the line that says all is clear, or that the row stopped waiting. */
export function DeskStage({ at, unread, onDone, onEach, onOpen }: { readonly at: StageAt; /** Why approvals from other systems are not in the list, when they are not. */ readonly unread?: string | undefined; readonly onDone: (said: Said) => void; /** One item of a stack was answered: its row leaves, and the card stays. */ readonly onEach: (row: string) => void; /** One item of a stack opens on a card of its own. */ readonly onOpen: (row: string) => void }) {
  if ('empty' in at) return <Clear gone={at.gone === true} unread={unread} />;
  if ('stack' in at) {
    const { stack: s, ...place } = at;
    return 'need' in s ? <SetCard key={s.id} s={s} {...place} onDone={onDone} onEach={onEach} onOpen={onOpen} /> : <StackCard key={s.id} s={s} {...place} onDone={onDone} onEach={onEach} onOpen={onOpen} />;
  }
  return <Stage key={at.stage.row.id} s={at.stage} at={at.at} of={at.of} snooze={at.snooze} onDone={onDone} />;
}

/** The card of a line still opening: what kind of ask it is, its key, and its title, from its row, so its place never says nothing waits. */
export function ComingCard({ line, at, to, of }: { readonly line: Line; readonly at: number; readonly to: number; readonly of: number }) {
  const r = line.stack ? line.stack.rows[0]! : line.row;
  const look = lookOf(r);
  return (
    <article className="stage" aria-busy="true" aria-label={`${LANE_WORD[r.lane]}: ${line.stack ? line.stack.head : r.title}`}>
      <header className="sg-head">
        <span className={`sg-tag t-${look.tone}`}>
          <DeskGlyph g={look.glyph} tone={look.tone} size={13} />
          <span>{line.stack ? `${line.stack.set ? 'One need' : 'One question'}, ${stackCount(line.stack)}` : look.word}</span>
        </span>
        {line.stack || r.form === 'approval' ? null : <KeyChip k={r.key} {...(r.keyHref ? { href: r.keyHref } : {})} />}
        <span className="sg-of">{to > at ? `${at} to ${to} of ${of}` : `${at} of ${of}`}</span>
      </header>
      <h2 className="sg-ask">{line.stack ? line.stack.head : r.title}</h2>
      <p className="sg-meta">
        <span>Opening this one.</span>
      </p>
    </article>
  );
}

/** Nothing open: the row moved, all is clear, or, for a person nothing has reached yet, what the Inbox holds (VAN-5066). While approvals from other systems are unread, all is not known to be clear. */
function Clear({ gone, unread }: { readonly gone: boolean; readonly unread: string | undefined }) {
  const { shell } = useFrame();
  if (!gone && !Object.values(shell.facts).some(Boolean))
    return (
      <article className="stage sg-empty">
        <EmptyState spot="inbox" size="l" />
      </article>
    );
  if (!gone && unread)
    return (
      <article className="stage sg-empty">
        <h2 className="sg-ask">Approvals are still to come.</h2>
        <p className="sg-meta">
          <span>{`Nothing else waits on you. Approvals from other systems: ${unread}.`}</span>
        </p>
      </article>
    );
  return (
    <article className="stage sg-empty">
      <h2 className="sg-ask">{gone ? 'This no longer waits on you.' : 'All clear.'}</h2>
      <p className="sg-meta">
        <span>{gone ? 'Someone answered it, or it moved. The next one is below.' : `Nothing waits on you.${shell.facts.agents ? ' Your agents keep working.' : ''}`}</span>
      </p>
      {gone ? null : (
        <p className="sg-end">
          <AskChief ask={EMPTY_ASK}>
            <span className="lbl">Ask my chief of staff what is next</span>
          </AskChief>
        </p>
      )}
    </article>
  );
}
