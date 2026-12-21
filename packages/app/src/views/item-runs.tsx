/**
 * The agents on an item's page (VAN-3065, VAN-5017): the reader's move
 * when a run asks them or ended needing them, the live strip under the
 * header, the runs panel with the newest try open and earlier ones folded,
 * the menu that hands the item to an agent template, and its delegation.
 * Every button calls the same item verbs the API and the agents call.
 */
import { RunLaneFit } from '../kit/run-lane.tsx';
import type { FormEvent, ReactNode } from 'react';
import type { RunResult, ShownRound } from '../../../hub/src/web/run-result.ts';
import type { FloorRun } from '../../../hub/src/floor/read.ts';
import type { DelegationBox } from '../../../hub/src/web/item-runs-data.ts';
import type { ItemModel, RunsShown } from '../../../hub/src/web/item-model.ts';
import { NEEDS_SOMEONE, type LiveRun } from '../../../hub/src/tracking/state.ts';
import { RUN_ACTED, RUN_ENDED } from '../../../hub/src/tracking/event-text.ts';
import { whenText } from '../../../hub/src/day.ts';
import { useWrite } from '../lib/write.ts';
import { useState } from 'react';
import { send } from '../lib/api.ts';
import type { ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import type { StartPick } from '../../../hub/src/sprout/item-start.ts';
import { useStart } from './start-ask.tsx';
import { dock, type DockStore } from '../frame/dock-store.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { AgentFace } from '../kit/marks.tsx';
import { FloorCard } from './floor-card.tsx';
import { ItemQuestion } from './item-question.tsx';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A button that posts its body to one of the item's verbs. */
export function ActButton({ url, body, label, primary = false, plain = false, title, children }: { readonly url: string; readonly body: unknown; readonly label: string; readonly primary?: boolean; readonly plain?: boolean; readonly title?: string; readonly children?: ReactNode }) {
  const w = useWrite();
  return (
    <>
      <button className={plain ? 'btn' : `btn sm${primary ? ' primary' : ''}`} type="button" disabled={w.busy} {...(title ? { title } : {})} onClick={() => void w.run('POST', url, body)}>
        {children}
        {label}
      </button>
      <WriteError text={w.error} />
    </>
  );
}

/** A form that posts its words with the fields in `body`. */
export function SayForm({ url, body, id, placeholder, label, className = 'run-say' }: { readonly url: string; readonly body: Readonly<Record<string, unknown>>; readonly id: string; readonly placeholder: string; readonly label: string; readonly className?: string }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = e.currentTarget;
    const text = String(new FormData(form).get('text') ?? '');
    void w.run('POST', url, { ...body, text }).then((ok) => ok && form.reset());
  };
  return (
    <form className={className} onSubmit={submit}>
      <label className="sr-only" htmlFor={id}>
        {placeholder}
      </label>
      <textarea className="field" id={id} name="text" rows={2} maxLength={4000} placeholder={placeholder} required />
      <button className="btn sm" disabled={w.busy}>
        {label}
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

/**
 * The reader's move: what the agent asks or what its ended run needs, the
 * Done when lines still to do, and every act that answers it. Nothing when
 * nothing waits on the reader.
 */
export function YourMove({ item: m }: { readonly item: ItemModel }) {
  const p = m.agents?.runs;
  if (!p) return null;
  const q = p.question;
  const live = p.live;
  // A failed run's acts stand beside an open question, never behind it: a question the hub asked
  // can sit on an item from its start, and the person still retries the run here.
  const needs = !!live && live.outcome !== null && NEEDS_SOMEONE.includes(live.outcome) && live.acted === null && p.author;
  // An approval leads (VAN-0014 point 11): the decision the item most needs sits first, before any question.
  const approvals = (p.approvals ?? []).map((a) => (
    <section className="ym" key={a.id} aria-label="Waits on your approval">
      <p className="ym-top">Waits on your approval</p>
      <ItemQuestion card={a} />
    </section>
  ));
  if (!q && !needs) return approvals.length ? <>{approvals}</> : null;
  // What the newest try brought, when it ended: the reader judges it here, not below.
  const got = p.rounds[0]?.result;
  const result = got ? (
    <div className="ym-result">
      <RunResultView x={got} />
    </div>
  ) : null;
  // What is still to do, marked open: never a cross, which reads as failed (VAN-0010).
  const left = m.move.open.length ? (
    <div className="ym-left">
      <p className="ym-lh">Still to do</p>
      <ul>
        {m.move.open.map((t, i) => (
          <li key={i}>
            <span className="ym-o" aria-hidden="true" />
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </div>
  ) : null;
  const done = m.move.done && p.author ? <ActButton url={`${p.api}/move`} body={{ to: m.move.done }} label="Mark done" plain /> : null;
  const run = needs ? live : null;
  const acts = run ? (
    <section className="ym" aria-labelledby="ym-run">
      <p className="ym-top">Your move</p>
      <h2 id="ym-run">{`Try ${run.round} ${RUN_ENDED[run.outcome!]}.`}</h2>
      <p className="ym-why">{run.retry === false ? "Trying again won't help. Change the instructions, or withdraw it." : 'Try again, change the instructions, or withdraw it.'}</p>
      {q ? null : result}
      {q ? null : left}
      <div className="ym-acts">
        {run.retry === false ? null : <ActButton url={`${p.api}/runs/act`} body={{ act: 'retry' }} label="Try again" primary />}
        {q ? null : done}
        <ActButton url={`${p.api}/runs/act`} body={{ act: 'withdraw' }} label="Withdraw" title="Stop the agent trying: the item stays where it is" />
        <details className="ym-say">
          <summary className="btn ghost">Change and try again</summary>
          <SayForm url={`${p.api}/runs/act`} body={{ act: 'refine' }} id="ym-refine" placeholder="What should the next try do differently?" label="Change and try again" />
        </details>
      </div>
    </section>
  ) : null;
  // A question leads the page (VAN-3147): the card, with what the last try brought; Still to do stays in Done when below.
  return (
    <>
      {approvals}
      {q ? (
        <section className="ym" aria-labelledby="ym-h">
          <p className="ym-top" id="ym-h">
            {q.step ? 'Waits on you to do a step' : 'Waits on your answer'}
          </p>
          <ItemQuestion card={{ ...q, api: `${p.api}/answer` }} />
          {result}
          {done ? <div className="ym-acts">{done}</div> : null}
        </section>
      ) : null}
      {acts}
    </>
  );
}

/** What a round brought: its summary, each Done when line with its proofs, and its summary page and files. */
function RunResultView({ x }: { readonly x: RunResult }) {
  return (
    <>
      {x.summary ? <div className="run-summary" dangerouslySetInnerHTML={{ __html: x.summary.html }} /> : null}
      {x.lines.length ? (
        <ul className="run-evidence">
          {x.lines.map((l, i) => (
            <li key={i} className={l.proofs.length ? 'run-ok' : 'run-bad'}>
              <span>{l.text}</span>
              {l.proofs.length ? <small dangerouslySetInnerHTML={{ __html: l.proofs.map((p) => p.html).join(', ') }} /> : <small>no evidence yet</small>}
            </li>
          ))}
        </ul>
      ) : null}
      {x.report || x.files.length ? (
        <p className="run-links">
          {x.report ? (
            <a className="btn sm" href={x.report} target="_blank" rel="noopener">
              <Icon name="book" size={13} />
              Summary
            </a>
          ) : null}
          {x.files.map((f) => (
            <a key={f.href} className="link" href={f.href} target="_blank" rel="noopener">
              {f.name}
            </a>
          ))}
        </p>
      ) : null}
    </>
  );
}

const STEP_MARK = { started: 'run-now', done: 'run-ok', failed: 'run-bad', skipped: 'run-skip' } as const;

function RoundView({ r, working }: { readonly r: ShownRound; readonly working: boolean }) {
  const e = r.end;
  const facts = e ? [e.tests ? `${e.tests.passed} tests passed, ${e.tests.failed} failed` : '', e.seconds !== undefined ? `${Math.max(1, Math.round(e.seconds / 60))} min` : '', e.cost ? `${e.cost.amount.toFixed(2)} ${e.cost.currency}` : ''].filter(Boolean) : [];
  const codes = e ? (['commits', 'pulls', 'pipelines'] as const).flatMap((k) => e[k] ?? []) : [];
  return (
    <div className="run-round">
      <p className="run-head">
        <Icon name="play" size={13} />
        <b>Try {r.round}</b> <span>{`${r.agent ? `${r.agent}, ` : ''}started ${whenText(r.at)}`}</span>
        {e || !working ? null : (
          <>
            {' '}
            <span className="pill">Working</span>
          </>
        )}
      </p>
      {r.earlier || r.steps.length ? (
        <ol className="run-steps">
          {r.earlier ? <li className="run-skip">{r.earlier} earlier steps</li> : null}
          {r.steps.map((s, i) => (
            <li key={i} className={STEP_MARK[s.status]}>
              <span>{s.step}</span>
              <small>{s.status}</small>
              {s.links.map((l) =>
                /^https?:\/\//.test(l) ? (
                  <a key={l} className="link" href={l}>
                    {l.replace(/^https?:\/\//, '').slice(0, 60)}
                  </a>
                ) : (
                  <code key={l}>{l}</code>
                ),
              )}
            </li>
          ))}
        </ol>
      ) : null}
      {e ? (
        <>
          <p className="run-end">
            <b>{cap(RUN_ENDED[e.outcome])}</b>
            {facts.length ? <span> {facts.join(', ')}</span> : null}
          </p>
          {r.result ? <RunResultView x={r.result} /> : null}
          {codes.length ? (
            <p className="run-links">
              {codes.map((c) => (
                <code key={c}>{c}</code>
              ))}
            </p>
          ) : null}
        </>
      ) : null}
      {r.acted ? <p className="run-acted">{`${cap(RUN_ACTED[r.acted.act])} by ${r.acted.by}, ${whenText(r.acted.at)}`}</p> : null}
    </div>
  );
}

/** The runs panel: the newest try open, earlier ones folded below; nothing when nothing ran and nothing asks. */
export function Runs({ p }: { readonly p: RunsShown }) {
  if (!p.rounds.length && !p.question && !p.lane) return null;
  const [newest, ...earlier] = p.rounds;
  const works = p.live?.outcome === null && !p.question;
  return (
    <section className="item-runs" id="runs" aria-labelledby="w-runs">
      <h2 id="w-runs">Agent work</h2>
      {p.lane ? <RunLaneFit runs={p.lane.runs} from={p.lane.from} to={p.lane.to} /> : null}
      {newest ? <RoundView r={newest} working={works} /> : null}
      {p.author && p.rounds.length ? <SayForm url={`${p.api}/notes`} body={{ to: 'run' }} id="run-note" placeholder={works ? 'Write to the agent' : "Write to the agent's next try"} label="Send to the agent" /> : null}
      {earlier.length ? (
        <details className="run-earlier">
          <summary>
            <Icon name="chevron" size={12} />
            Earlier tries <span>{p.total - 1}</span>
          </summary>
          {earlier.map((r) => (
            <RoundView key={r.round} r={r} working={false} />
          ))}
        </details>
      ) : null}
    </section>
  );
}

/**
 * Start (VAN-3211, ORC-0077 points 10 and 11), drawn whenever the hub's
 * answer offers it (item-acts.ts). The one press is a person's start: a
 * builder takes the item, under the two hard limits. It never waits for
 * anything: with something to know first it opens the start ask, each
 * warning with its fixes, and the person's start wins. The menu beside it
 * runs the item as a conversation on a place the reader picks, which opens
 * in Sprout already at work. Work no builder takes starts that way from
 * the one press too.
 */
export function StartMenu({ item, api, start, builds, waits = false, lead = false, from = dock }: { readonly item: string; readonly api: string; readonly start: ItemModel['start']; /** A builder takes it: the press needs no place of the reader's own. */ readonly builds: boolean; readonly waits?: boolean; readonly lead?: boolean; readonly from?: DockStore }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (pick: StartPick | undefined): void => {
    setBusy(true);
    setError(null);
    send<{ conversation: ConversationSummary }>('POST', `${api}/start`, pick ? { host: pick.host, ...(pick.template ? { template: pick.template } : {}) } : {})
      .then((r) => {
        setBusy(false);
        from.open(r.conversation.id);
      })
      .catch((e: Error) => {
        setBusy(false);
        setError(e.message);
      });
  };
  const go = useStart(item, () => run(undefined));
  const picks = start?.picks ?? [];
  const others = picks.filter((x) => x !== start?.default && !(x.host === start?.default?.host && x.template === start?.default?.template));
  const press = builds || !!start?.default;
  const off = busy || go.busy;
  return (
    <>
      {/* Why the reader has no place of their own to run it matters only where no builder takes it. */}
      {start?.says && !builds ? <p className="item-quiet">{start.says}</p> : null}
      {press ? (
        <button type="button" className={lead ? 'btn primary' : 'btn sm'} disabled={off} aria-expanded={go.open ? true : undefined} title={waits ? 'Start it: it says what to know first, and you decide' : builds ? 'Start it: a builder works it to done' : `Start it: a conversation on ${start!.default!.title} works it to done`} onClick={() => void go.press()}>
          <Icon name="play" size={14} />
          Start
        </button>
      ) : null}
      {others.length || (!press && picks.length) ? (
        <details className="item-more item-hand item-start">
          <summary className="btn sm">{press ? 'Start elsewhere' : 'Start an agent'}</summary>
          <div className="menu" role="menu">
            {others.map((x) => (
              <button key={`${x.host}:${x.template ?? ''}`} role="menuitem" type="button" disabled={off} onClick={() => run(x)}>
                {`Start on ${x.title}`}
              </button>
            ))}
          </div>
        </details>
      ) : null}
      <WriteError text={error ?? go.error} />
      {go.ask}
    </>
  );
}

/**
 * The live strip under the header: the run working it as the Floor card
 * draws it, and the step its runtime reported last. Nothing when nothing
 * works the item, or when its run asked a person and waits on them.
 */
export function LiveStrip({ floor, live, reader, asking }: { readonly floor?: FloorRun | undefined; readonly live: LiveRun | null; readonly reader: string; readonly asking: boolean }) {
  if (asking) return null;
  const working = live && live.outcome === null ? live : null;
  const done = working ? Math.max(0, working.steps - (working.status === 'started' ? 1 : 0)) : 0;
  const step = working ? (
    <p className="run-step">
      <span className="run-pips" aria-hidden="true">
        {Array.from({ length: Math.min(done, 12) }, (_, i) => (
          <span key={i} className="d" />
        ))}
        {working.status === 'started' ? <span className="c" /> : null}
      </span>
      <span>
        {working.step ? `Step ${working.steps}: ${working.step}, ${working.status}` : 'Started, no step yet'}
        {working.stage ? `, ${working.stage}` : ''}, try {working.round}
      </span>
    </p>
  ) : null;
  if (floor)
    return (
      <div className="item-live">
        <FloorCard r={floor} reader={reader} />
        {step}
      </div>
    );
  if (!working) return null;
  const who = working.agent ?? working.runtime;
  return (
    <div className="item-live">
      <p className="run-head">
        <AgentFace label={who} live size="md" />
        <b>{who}</b>
        <span>{`working since ${whenText(working.startedAt)}`}</span>
      </p>
      {step}
    </div>
  );
}

/** What the agent it is delegated to may do alone, and may not do at all; every other act it asks first. */
export function Delegation({ d, me }: { readonly d: DelegationBox; readonly me?: string | undefined }) {
  const chips = (acts: readonly string[]) =>
    acts.map((a) => (
      <span key={a} className="chip">
        {a}
      </span>
    ));
  return (
    <section className="cs-card item-deleg" aria-labelledby="w-deleg">
      <h2 id="w-deleg">Handed to agents</h2>
      <p>
        {me && d.by === me ? 'You' : <b>{d.by}</b>} handed it to <b>{d.agent}</b>.
      </p>
      {d.may.length ? (
        <>
          <span className="muted">May</span>
          <div className="deleg-acts">{chips(d.may)}</div>
        </>
      ) : null}
      {d.mayNot.length ? (
        <>
          <span className="muted">May not</span>
          <div className="deleg-acts no">{chips(d.mayNot)}</div>
        </>
      ) : null}
      {d.href ? null : <span className="muted">The agent asks you before doing anything.</span>}
      {d.href && (d.may.length || d.mayNot.length) ? <span className="muted">For anything else, it asks first.</span> : null}
      {d.href ? (
        <a className="btn sm" href={d.href}>
          Change what it may do
        </a>
      ) : null}
    </section>
  );
}
