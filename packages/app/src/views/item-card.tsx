/**
 * An item's one card (VAN-5084), at the top of its page: a dot and one line
 * for where it stands, and its acts under it, the main button first. Where
 * all it says fits beside one button, the card is one row. How many things
 * are in its way is a press that lists them, the root first. Any other
 * state adds its word before its sentence, and what it asks or shows under
 * it. The hub answers all of it (item-acts.ts); this draws that answer and
 * decides nothing. A form an act needs (a note, what to change,
 * words for the agent) opens inside the card, one at a time. Work a builder
 * of the hub's took shows its pulse (VAN-5106): under the sentence while it
 * is built, and in a row with the sentence and its button while nobody is on
 * it.
 */
import { use, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { ItemModel, MoveModel } from '../../../hub/src/web/item-model.ts';
import type { CardBtn, CardRow, Tone } from '../../../hub/src/web/item-acts.ts';
import type { CardLine } from '../../../hub/src/web/item-card-line.ts';
import { WORDS } from '../../../hub/src/web/item-card-words.ts';
import type { ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import type { StartPick } from '../../../hub/src/sprout/start-places.ts';
import { send } from '../lib/api.ts';
import { hasDraft, useDraft } from '../lib/draft.ts';
import { useOnPage } from '../lib/on-page.ts';
import { useActs } from '../lib/acts.tsx';
import { useStopped } from '../lib/release.ts';
import { isMovedOn, MovedFoot, useSeen } from '../lib/seen.ts';
import { useWrite } from '../lib/write.ts';
import { KeptNote, MovedLine, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { overText } from '../kit/stretch-words.ts';
import { Pulse, useStretches } from '../kit/stretches.tsx';
import { dock } from '../frame/dock-store.ts';
import { SproutStart } from '../frame/sprout-start.tsx';
import { BuilderNow } from '../chat/timeline/builder-now.tsx';
import { WatchCtx } from '../chat/timeline/watch-context.ts';
import { useMoveForm } from '../widgets/move-form.tsx';
import { PinDialog } from '../widgets/pin.tsx';
import { DayPick } from './day-pick.tsx';
import { STEP_SAYS } from './desk-stage-ends.tsx';
import { useChain } from './item-run.tsx';
import { useCardStart, useStart } from './start-ask.tsx';
import { useStarted } from '../lib/started.ts';
import { ItemChanges } from './item-changes.tsx';
import { DeskPeek, usePeek } from './desk-peek.tsx';
import { hasMore, ItemQuestion } from './item-question.tsx';
import { Got } from './item-got.tsx';
import { AcceptChanges, ProposalCards } from './item-proposal.tsx';
import { RunWaitsCards } from './item-run-waits.tsx';
import { ProofSheet } from './item-proof.tsx';
import { SendBackForm } from './item-send-back.tsx';
import { ShowcaseForm, ShowcaseMark } from './item-showcase.tsx';
import { SayForm } from './item-runs.tsx';
import { StampForm } from './item-sections.tsx';
import { HowItWent } from './item-crossing.tsx';
import { CardMenu } from './item-menu.tsx';
import type { Title } from './item-title.tsx';
import { FeedbackForm } from './feedback-form.tsx';
import { EpicLast } from './item-epic.tsx';
import { EpicRouteStrip } from './epic/route.tsx';

/** How each tone of a button is drawn: the one main button, a plain act, a quiet one. */
const TONES: Readonly<Record<Tone, string>> = { primary: 'btn primary', plain: 'btn sm', ghost: 'btn ghost sm' };

/** Opens the page's notes and puts the person in the box. */
const toNotes = (): void => {
  if (location.hash === '#notes') window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = 'notes';
  // The notes open on the next draw.
  setTimeout(() => document.querySelector<HTMLTextAreaElement>('#notes .nt-say textarea')?.focus(), 60);
};

/** The form open inside the card. */
export type Panel = { readonly kind: 'note'; readonly to: string } | { readonly kind: 'send-back' | 'refine' | 'steer' | 'stamp' | 'proof' | 'pin' | 'feedback' | 'showcase' };

/** Start, from an item's own page: the one press, and a run on a place the reader picks. */
export interface Starts {
  readonly press: () => void;
  /** Start it once the builders on other parts of its parent finish. */
  readonly after: () => void;
  /** Start from the menu, where the card says nothing of a start: what to know first opens on the card. */
  readonly menu: () => void;
  /** Resume: the reader's own run of it carries on from where it rests. The page says so as the run takes its next turn. */
  readonly again: () => void;
  /** Starts work in line now, past all it waits on. */
  readonly now: () => void;
  /** Starts work that landed already for what it still lacks, and says so to the builder. */
  readonly more: () => void;
  /** Starts several in order, each after the one before it. */
  readonly chain: (goals: readonly string[]) => void;
  /** Starts it so it goes on by itself once what it waits on is done. */
  readonly later: () => void;
  /** Starts only the first thing in its way, or asks for its start. */
  readonly first: () => void;
  readonly on: (pick: StartPick) => void;
  /** The reader's other places to run it. */
  readonly others: readonly StartPick[];
  readonly busy: boolean;
}

/**
 * A person's start (VAN-3211), which wins: the card says what to know
 * first, and a press starts it. Work no builder takes runs as a conversation on the
 * reader's own place, which opens beside the page already at work.
 */
function useItemStart(m: ItemModel): Starts & { readonly error: string | null; readonly ask: ReactNode } {
  const seen = useSeen();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = (pick?: StartPick): void => {
    setBusy(true);
    setError(null);
    send<{ conversation: ConversationSummary }>('POST', `${m.api}/start`, pick ? { host: pick.host, ...(pick.template ? { template: pick.template } : {}), ...(pick.builder ? { builder: pick.builder } : {}) } : {}, seen)
      .then((r) => dock.open(r.conversation.id))
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const go = useCardStart(m.key, m.ahead, () => on());
  const menu = useStart(m.key, () => on(), true);
  const w = useWrite();
  const started = useStarted();
  const all = useChain();
  const root = [...m.card.bar, ...m.card.more].flatMap((b) => (b.kind === 'first' ? [b] : []))[0];
  const alone = useStart(root?.key ?? m.key, () => void w.run('POST', `${root?.api ?? m.api}/start`, {}), true);
  const chain = (goals: readonly string[]): void => void all.start(goals, m.ahead?.warnings);
  const first = m.start?.default;
  const others = (m.start?.picks ?? []).filter((x) => !(first && x.host === first.host && x.template === first.template && x.builder === first.builder));
  return { press: () => void go.press(), after: () => void go.press(true), menu: () => void menu.press(), again: () => void w.run('POST', `${m.api}/start`, {}), now: () => void w.run('PUT', '/api/v1/items', { item: m.key, start: 'now' }, () => started(m.key)), more: () => void w.run('PUT', '/api/v1/items', { item: m.key, start: true, words: WORDS.moreSaid }, () => started(m.key)), chain, later: () => chain([m.key]), first: () => void alone.press(), on, others, busy: busy || go.busy || menu.busy || alone.busy || all.busy || w.busy, error: error ?? go.error ?? menu.error ?? alone.error ?? all.error ?? w.error, ask: menu.ask ?? alone.ask ?? go.ask };
}

/** The card's one line: where it stands, and how many more are in its way, a press that lists them. */
function Line({ l, all, list }: { readonly l: CardLine; readonly all: boolean; readonly list: () => void }) {
  const [, gap = '', count = ''] = /^([,\s]*)(.*)$/.exec(l.count ?? '') ?? [];
  return (
    <h2 className="nw-say">
      <i className={`nw-d ${l.dot}`} aria-hidden="true" />
      <span className="nw-t">
        <span dangerouslySetInnerHTML={{ __html: l.html }} />
        {count ? (
          <>
            {gap}
            <button type="button" className="nw-more" aria-expanded={all} onClick={list}>
              {count}
            </button>
            {l.end}
          </>
        ) : null}
      </span>
    </h2>
  );
}

/** A button that sends one act. */
function Act({ label, tone, title, method = 'POST', url, body, children }: { readonly label: string; readonly tone: Tone; readonly title?: string; readonly method?: string; readonly url: string; readonly body: unknown; readonly children?: ReactNode }) {
  const w = useWrite();
  return (
    <>
      <button type="button" className={TONES[tone]} disabled={w.busy} {...(title ? { title } : {})} onClick={() => void w.run(method, url, body)}>
        {children}
        {label}
      </button>
      <WriteError text={w.error} />
    </>
  );
}

/** Start on the thing in the way: a builder takes that item, under the same start ask its own page opens. */
function RowStart({ r }: { readonly r: NonNullable<CardRow['start']> }) {
  const w = useWrite();
  const go = useStart(r.key, () => void w.run('POST', `${r.api}/start`, {}));
  return (
    <span className="nw-go">
      <button type="button" className={r.tone === 'primary' && !go.open ? 'btn primary' : 'btn sm'} aria-expanded={go.open} disabled={go.busy || w.busy} onClick={() => void go.press()}>
        {go.open ? null : <Icon name="play" size={14} />}
        {go.open ? 'Cancel' : `${r.asks ? 'Ask to start' : 'Start'} ${r.key}`}
      </button>
      <WriteError text={go.error ?? w.error} />
      {go.ask}
    </span>
  );
}

/** What is in its way, the root first: what each is, where it stands, and the act that clears it. */
function Way({ rows }: { readonly rows: readonly CardRow[] }) {
  return (
    <ol className="nw-way">
      {rows.map((r) => (
        <li key={r.id}>
          <i className={`nw-dot ${r.dot}`} aria-hidden="true" />
          <span className="nw-t">
            {r.key ? <code>{r.key}</code> : null}
            <span dangerouslySetInnerHTML={{ __html: r.html }} />
          </span>
          {r.says ? <span className="nw-s">{r.says}</span> : null}
          {r.start ? (
            <RowStart r={r.start} />
          ) : r.open ? (
            <a className={r.open.tone === 'primary' ? 'btn primary sm nw-go' : `${TONES[r.open.tone]} nw-go`} href={r.open.href}>
              {r.open.label}
            </a>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** Where a move's note is kept while its form is open. */
const noteAt = (api: string, to: string): string => `move:${api}:${to}`;

/** A move that asks for a note: its form, in the card. What was typed is kept until it is sent or let go. */
function MoveNote({ api, o, label, close }: { readonly api: string; readonly o: MoveModel; readonly label: string; readonly close: () => void }) {
  const w = useWrite();
  const [note, setNote] = useDraft(noteAt(api, o.to));
  const shut = (): void => {
    setNote('');
    close();
  };
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    void w.run('POST', `${api}/move`, { to: o.to, ...(note ? { note } : {}) }).then((ok) => ok && shut());
  };
  return (
    <form className="work-move it-note" onSubmit={submit}>
      <label className="sr-only" htmlFor={`mv-${o.to}`}>
        Why: {label.toLowerCase()}
      </label>
      <input className="field" id={`mv-${o.to}`} name="note" maxLength={4000} placeholder={`Why: ${label.toLowerCase()}`} required={o.note === 'required'} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
      <button className={o.way === 'on' ? 'btn sm primary' : 'btn sm'} disabled={w.busy}>
        {label}, with this note
      </button>
      <button type="button" className="btn sm ghost" onClick={shut}>
        Cancel
      </button>
      <KeptNote error={w.error} text={note} />
      <WriteError text={w.error} />
    </form>
  );
}

/** The card, on the item's page and in the chat that started its run (chat/timeline/run-panel.tsx), where no title is changed. */
export function ItemCard({ m, title, foot }: { readonly m: ItemModel; readonly title?: Title; /** What the card holds under all it says: where the work sits (item-crossing.tsx). */ readonly foot?: ReactNode }) {
  const c = m.card;
  useOnPage('item', m.key);
  const w = useWrite();
  const { refresh } = useActs();
  const ask = useMoveForm();
  const watch = use(WatchCtx);
  // A note left in this tab by a reload is open again.
  const [panel, setPanel] = useState<Panel | null>(() => {
    const left = m.state.moves.find((o) => o.note !== 'none' && hasDraft(noteAt(m.api, o.to)));
    return left ? { kind: 'note', to: left.to } : null;
  });
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [more, setMore] = useState(false);
  const [all, setAll] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [beside, setBeside] = usePeek(m.key);
  const starts = useItemStart(m);
  // A press refused because the item moved on is one line at the card's foot, whichever control sent it. On a page that no longer updates it takes the bar's place: nothing there is sure to stand until it is read again.
  const stopped = useStopped();
  const [below, setBelow] = useState<string | null>(null);
  const pressed = w.busy || starts.busy;
  useEffect(() => {
    if (pressed) setBelow(null);
  }, [pressed]);
  const own = w.error ?? starts.error;
  const moved = isMovedOn(own) ? own : below;
  // An agent of the hub's works on it: its acts wait until that ends (item-lock.tsx).
  const held = !!m.locked;
  // Its conversation asked, was answered, and has not heard: the press on Continue sends the answer.
  const owed = m.sprout?.open?.answered?.heard === false;
  const runs = m.agents?.runs;
  const moveTo = (to: string): MoveModel | undefined => m.state.moves.find((o) => o.to === to);
  const open = (p: Panel): void => setPanel((was) => (was && was.kind === p.kind && (was.kind !== 'note' || (p.kind === 'note' && was.to === p.to)) ? null : p));
  const close = (): void => setPanel(null);
  const press = (to: string): void => {
    const o = moveTo(to);
    if (!o) return;
    if (o.asks) {
      close();
      return void ask.move(m.key, to).then((ok) => (ok ? refresh() : undefined)).catch((e: Error) => w.fail(e.message));
    }
    if (o.note !== 'none') return open({ kind: 'note', to });
    close();
    void w.run('POST', `${m.api}/move`, { to });
  };
  const said = panel?.kind === 'note' ? moveTo(panel.to) : undefined;
  const words = (to: string): string => [...c.bar.flatMap((b) => (b.kind === 'move' ? [b] : [])), ...c.ends].find((b) => b.to === to)?.label ?? moveTo(to)?.button ?? '';
  const button = (b: CardBtn, i: number): ReactNode => {
    switch (b.kind) {
      case 'move':
        return (
          <button key={`m-${b.to}`} type="button" className={TONES[b.tone]} disabled={w.busy || held} title={moveTo(b.to)?.label} onClick={() => press(b.to)}>
            {b.label}
          </button>
        );
      case 'start':
        return (
          <button key={b.more ? 'more' : 'start'} type="button" className={TONES[b.tone]} disabled={starts.busy || held} title={b.own ? 'Its conversation carries on from where it stopped' : b.label === WORDS.check ? 'An agent proves each open line, and builds only what is missing' : 'Start it now'} onClick={b.own ? starts.again : b.now ? starts.now : b.more ? starts.more : starts.press}>
            {b.bare ? null : <Icon name="play" size={14} />}
            {b.label}
          </button>
        );
      case 'chain':
        return (
          <button key="chain" type="button" className={TONES[b.tone]} disabled={starts.busy || held} title={`Starts ${b.goals.join(', then ')}`} onClick={() => starts.chain(b.goals)}>
            <Icon name="play" size={14} />
            {b.label}
          </button>
        );
      case 'later':
        return (
          <button key="later" type="button" className={TONES[b.tone]} disabled={starts.busy || held} title="It goes on by itself once what it waits on is done" onClick={starts.later}>
            <Icon name="play" size={14} />
            {b.label}
          </button>
        );
      case 'first':
        return (
          <button key="first" type="button" className={TONES[b.tone]} disabled={starts.busy || held} onClick={starts.first}>
            <Icon name="play" size={14} />
            {b.label}
          </button>
        );
      case 'after':
        return (
          <button key="after" type="button" className="btn sm" disabled={starts.busy || held} onClick={starts.after}>
            {b.label}
          </button>
        );
      case 'day':
        return <DayPick key="day" at={m.api} on={b.on} label={b.label} className="btn sm" disabled={w.busy || held} take={(d) => void w.run('PUT', '/api/v1/items', { item: m.key, start: { on: d.on, plan: d.plan } })} />;
      case 'elsewhere':
        return (
          <details key="elsewhere" className="item-more item-hand nw-else">
            <summary className="btn ghost sm">Start elsewhere</summary>
            <div className="menu" role="menu">
              {starts.others.map((x) => (
                <button key={`${x.host}:${x.builder ?? x.template ?? ''}`} role="menuitem" type="button" disabled={starts.busy || held} onClick={() => starts.on(x)}>
                  {`Start on ${x.title}`}
                </button>
              ))}
            </div>
          </details>
        );
      case 'sprout':
        return <SproutStart key="sprout" about={{ item: m.key, step: true }} label={b.label} says={owed ? 'Sends Sprout the answer it waits for, and opens the conversation.' : m.sprout?.open ? 'Opens your Sprout conversation on this item, where it stands now.' : STEP_SAYS} lead={b.tone === 'primary'} quiet={b.tone === 'ghost'} small={b.tone !== 'primary'} opens={owed ? undefined : m.sprout?.open?.id} />;
      case 'link':
        return (
          <a key={`l-${i}`} className={TONES[b.tone]} href={b.href}>
            {b.label}
          </a>
        );
      case 'talk':
        return (
          <button key="talk" type="button" className={TONES[b.tone]} onClick={() => (watch ? watch(b.id, m.key) : dock.open(b.id))}>
            {b.label}
          </button>
        );
      case 'stop':
        return b.run ? <Act key="stop" label="Stop the agent" tone={b.tone} url={`/api/v1/runs/${encodeURIComponent(b.run)}/stop`} body={{}} /> : <Act key="stop" label="Stop the agent" tone={b.tone} url={`${m.api}/release`} body={{ person: m.stops }} />;
      case 'resume':
        return (
          <Act key="resume" label={b.label} tone={b.tone} url={`/api/v1/runs/${encodeURIComponent(b.run)}/resume`} body={{}}>
            <Icon name="play" size={14} />
          </Act>
        );
      case 'let-go':
        return <Act key="let-go" label="Stop working on it" tone="plain" url={`${m.api}/release`} body={{ person: 'me' }} />;
      case 'run':
        return b.act === 'refine' ? (
          <button key="refine" type="button" className={TONES[b.tone]} aria-expanded={panel?.kind === 'refine'} onClick={() => open({ kind: 'refine' })}>
            {b.label}
          </button>
        ) : (
          <Act key={b.act} label={b.label} tone={b.tone} url={`${m.api}/runs/act`} body={{ act: b.act }} {...(b.act === 'withdraw' ? { title: 'Stop the agent trying: the item stays where it is' } : {})} />
        );
      case 'accept':
        return m.proposal ? <AcceptChanges key="accept" api={m.api} p={m.proposal} off={off} /> : null;
      case 'send-back':
        return (
          <button key="send-back" type="button" className="btn sm" aria-expanded={panel?.kind === 'send-back'} onClick={() => open({ kind: 'send-back' })}>
            {b.label}
          </button>
        );
      case 'proof':
        return (
          <button key="proof" type="button" className={TONES[b.tone]} aria-expanded={panel?.kind === 'proof'} onClick={() => open({ kind: 'proof' })}>
            Find proof
          </button>
        );
      case 'watch':
        return <Act key="watch" label={m.watching ? 'Stop watching' : 'Watch'} tone="plain" title={m.watching ? 'Stop hearing about it' : 'Hear when it moves, without working on it'} url={`${m.api}/${m.watching ? 'release' : 'hold'}`} body={{ watch: true }} />;
      case 'write':
        return (
          <button key="write" type="button" className={TONES[b.tone]} onClick={toNotes}>
            {b.label}
          </button>
        );
      case 'take':
        return <Act key="take" label={b.label} tone={b.tone} title="You become its owner" method="PUT" url="/api/v1/items" body={{ item: m.key, owner: 'me' }} />;
      case 'unask':
        return <Act key="unask" label={b.label} tone={b.tone} title="They no longer need to answer it" url={`${m.api}/withdraw`} body={{ question: b.question, note: 'No longer needed.' }} />;
      case 'answer':
        return runs ? <Act key="answer" label={b.label} tone={b.tone} url={`${runs.api}/answer`} body={{ ...(b.question ? { question: b.question } : {}), option: b.option }} /> : null;
      case 'holds':
        return <Act key="holds" label="It still holds" tone="primary" title="What changed under it does not change this work" url={`${m.api}/holds`} body={{ read: b.read }} />;
    }
  };
  const bar = c.bar.map(button).filter((n) => n !== null && n !== undefined);
  // What the card asks, drawn short (VAN-3142 point 4): the rest of each opens with one press, here on the card.
  const asks = c.embed === 'question' ? (runs?.question ? [runs.question, ...(runs.more ?? [])].map((q) => ({ ...q, api: `${runs.api}/answer` })) : []) : c.embed === 'approvals' ? (runs?.approvals ?? []) : c.embed === 'ask' && c.ask ? [c.ask] : [];
  // One approval's choices are the card's own buttons, at its foot.
  const slotted = c.embed === 'approvals' && asks.length === 1;
  // Work that stopped for good says what happened and has its one button: the question behind it opens at a press.
  const folded = !!c.row && asks.length > 0;
  const moreBtn = folded || asks.some(hasMore) ? (
    <button type="button" className="nw-more" aria-expanded={more} onClick={() => setMore(!more)}>
      {more ? 'Less' : 'More about this'}
    </button>
  ) : null;
  // Every act of the card is inside it (a question, an approval): it has no footer, and its menu sits in its top corner.
  const bare = !bar.length && !c.note && !c.ends.length && !slotted;
  // An epic's card is a stack: where it stands is one row, and under it its place in the plan.
  const epic = !!m.epic && ((!!m.split?.epic && m.split.open > 0) || (c.at === 'shipped' && !!m.route));
  // How its builder worked: on a row of its own while nobody is on it, in full while it is built, and beside where it stands once it is over.
  const stretches = useStretches(m.key, m.agents?.stretches ?? [], c.at);
  const over = m.cls === 'done' && !!c.row && stretches.length > 0;
  // Done and proven, how it went is its one line; work done on a word, or not proven yet, says so first.
  const say2 = over ? [c.at === 'shipped' || c.at === 'ended' ? undefined : c.say2, overText(stretches, Date.now())].filter(Boolean).join(' ') : c.say2;
  const { line } = c;
  const marks = m.code || m.showcaseAsk?.asked;
  const rows = line && !all ? [] : c.rows;
  // All it says fits beside its one button.
  const slim = !!line && (c.at === 'put-off' || (foot ? bar.length > 0 : line.dot === 'ready' && bar.length === 1)) && !line.under.length && !c.note && !c.ends.length && !marks && !m.charting && !panel && !starts.ask && !ask.form && !own && !rows.length;
  const head = (
    <>
      {line ? (
        <Line l={line} all={all} list={() => setAll(!all)} />
      ) : epic ? (
        <div className="ep-head">
          <span className={`nw-pill ${c.pill.look}`}>
            <i aria-hidden="true" />
            {c.pill.word}
          </span>
          <h2 className="nw-say">{c.say}</h2>
        </div>
      ) : (
        <h2 className="nw-say">
          <i className={`nw-d ${c.pill.look}`} aria-hidden="true" />
          <span className="nw-t">
            <b>{c.pill.word}</b>
            {/* A sentence that opens with the word says it once. */}
            {c.say === `${c.pill.word}.` ? null : c.say.startsWith(c.pill.word) ? c.say.slice(c.pill.word.length) : ` ${c.say}`}
          </span>
        </h2>
      )}
      {line?.under.map((x) => (
        <p key={x} className="nw-say2" dangerouslySetInnerHTML={{ __html: x }} />
      ))}
      {c.html2 ? (
        <p className="nw-say2" dangerouslySetInnerHTML={{ __html: c.html2 }} />
      ) : c.live ? (
        <BuilderNow chat={c.live.chat} otherwise={say2} />
      ) : say2 || moreBtn ? (
        <p className="nw-say2">
          {say2}
          {say2 && moreBtn ? ' ' : null}
          {moreBtn}
        </p>
      ) : null}
      {!c.row && c.pill.look === 'work' && stretches.length ? <div className="nw-pulse"><Pulse all={stretches} size="card" /></div> : null}
    </>
  );
  const ends = (
    <span className="nw-ends">
      {c.ends.map((e) => (
        <button key={e.to} type="button" className="btn ghost sm" disabled={w.busy || held} title={moveTo(e.to)?.label} onClick={() => press(e.to)}>
          {e.label}
        </button>
      ))}
      <CardMenu m={m} press={press} starts={starts} open={open} {...(title ? { title } : {})} />
    </span>
  );
  const card = (
    <MovedFoot value={setBelow}>
    <section className={`nw${epic ? ' epic' : ' one'}${slim ? ' slim' : ''}${foot ? ' crossed' : ''}${c.row ? ' row' : ''}${bare ? ' bare' : ''}${moved && stopped ? ' behind' : ''}`} data-at={c.at} aria-label="Where it stands">
      {c.row ? (
        <div className="nw-row">
          <div className="nw-rt">{head}</div>
          <div className="nw-acts">{bar}</div>
          {over ? <div className="nw-mini"><Pulse all={stretches} size="line" /></div> : null}
          {ends}
        </div>
      ) : null}
      <div className="nw-in">
        {c.row ? null : head}
        {m.epic ? <EpicRouteStrip /> : null}
        {m.got ? <Got g={m.got} /> : null}
        {(folded && !more ? [] : asks).map((a) => (
          <ItemQuestion key={a.id ?? 'question'} card={a} short={{ more, said: c.asked, ...(slotted ? { slot } : {}) }} />
        ))}
        <RunWaitsCards waits={m.waits} />
        {c.embed === 'proposal' && m.proposal ? <ProposalCards p={m.proposal} off={off} set={(id, on) => setOff((s) => { const n = new Set(s); if (on) n.delete(id); else n.add(id); return n; })} /> : null}
        {c.changes ? <ItemChanges {...c.changes} open={setBeside} /> : null}
        {rows.length ? <Way rows={rows} /> : null}
        {marks ? (
          <p className="nw-marks">
            {m.code ? (
              <span className={`nw-code${m.code.gap ? ' gap' : ''}`} title={m.code.title}>
                <Icon name="code" size={14} />
                {m.code.text}
              </span>
            ) : null}
            {m.showcaseAsk?.asked ? <ShowcaseMark ask={m.showcaseAsk.asked} /> : null}
          </p>
        ) : null}
        {c.fixes ? (
          <ul className="nw-fixes" aria-label="How to fix it">
            {c.fixes.map((f) => (
              <li key={f}>{f.split('`').map((x, i) => (i % 2 ? <code key={i}>{x}</code> : x))}</li>
            ))}
          </ul>
        ) : null}
        {c.nums ? (
          <div className="nw-nums">
            {c.nums.map((n) => (
              <div key={n.small}>
                <b>{n.big}</b>
                {n.small}
              </div>
            ))}
          </div>
        ) : null}
        {m.charting ? <p className="nw-quiet">Handed to your agents to shape. The next agent that takes it charts it.</p> : null}
        {said ? <MoveNote key={said.to} api={m.api} o={said} label={words(said.to)} close={close} /> : null}
        {panel?.kind === 'send-back' && m.sendBack ? <SendBackForm api={m.api} writer={m.sendBack} close={close} /> : null}
        {panel?.kind === 'refine' ? <SayForm url={`${m.api}/runs/act`} body={{ act: 'refine' }} id="nw-refine" placeholder="What should the next try do differently?" label="Change and try again" /> : null}
        {panel?.kind === 'steer' && m.agents?.floor ? <SayForm url={`/api/v1/runs/${encodeURIComponent(m.agents.floor.id)}/steer`} body={{}} id="nw-steer" placeholder="What should the agent do differently?" label="Send to the agent" /> : null}
        {panel?.kind === 'stamp' && m.stamp ? <StampForm k={m.key} s={m.stamp} /> : null}
        {panel?.kind === 'proof' && m.findProof ? <ProofSheet url={m.findProof} api={m.api} /> : null}
        {panel?.kind === 'pin' ? <PinDialog what={{ kind: 'item', ref: m.key }} close={close} /> : null}
        {panel?.kind === 'showcase' ? <ShowcaseForm api={m.api} close={close} /> : null}
        {panel?.kind === 'feedback' ? <FeedbackForm itemKey={m.key} onClose={close} /> : null}
        {starts.ask}
        {ask.form}
        {moved === own ? null : <WriteError text={own} />}
      </div>
      {moved ? (
        <div className="nw-moved">
          <MovedLine text={moved} />
        </div>
      ) : null}
      {c.row ? (c.note ? <p className="nw-note">{c.note}</p> : null) : (
        <div className={bare ? 'nw-acts bare' : 'nw-acts'}>
          {slotted ? <span className="nw-slot" ref={setSlot} /> : null}
          {bar}
          {c.note ? <span className="nw-note">{c.note}</span> : null}
          {ends}
        </div>
      )}
      {m.draftPlan?.stuck && (c.at === 'put-off' || c.at === 'in-plan') ? (
        <p className="until">
          <b>Until then:</b> {m.draftPlan.stuck}
        </p>
      ) : null}
      {c.last ? <EpicLast rows={c.last} /> : null}
      {foot}
      {c.row && !over && stretches.length ? <HowItWent all={stretches} /> : null}
    </section>
    </MovedFoot>
  );
  const peek = beside ? <DeskPeek href={beside} onClose={() => setBeside(undefined)} label="Opened beside the item" title="Beside this item" /> : null;
  return (
    <>
      {m.epic ? <div className="ep-stack">{card}</div> : card}
      {peek}
    </>
  );
}
