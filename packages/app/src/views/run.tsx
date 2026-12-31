/**
 * One run (VAN-5017, VAN-3074): what it was handed, its steps folded to one
 * line each, what it changed, and its proof, with the run's Floor card for
 * the acts open on it while it has not finished.
 */
import { Fragment } from 'react';
import { shortWhen } from '../../../hub/src/floor/words.ts';
import { whenText } from '../../../hub/src/day.ts';
import type { RunKey } from '../../../hub/src/web/run-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { KeyChip, PageHeader, PersonLine } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { ItemQuestion } from './item-question.tsx';
import { ReplyBox } from './run-reply.tsx';
import { RunAskCards } from './run-ask.tsx';
import { FloorCard } from './floor-card.tsx';
import { AskButton } from './desk-stage-ends.tsx';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { GuideMark } from '../frame/guide-dock.tsx';

/** A key as a chip, carrying its title for the hover card when the reader may open it. */
const Key = ({ k }: { readonly k: RunKey }) => <KeyChip k={k.k} {...(k.href ? { href: k.href } : {})} {...(k.title ? { card: { title: k.title } } : {})} />;

/** Keys in a row, a space between each. */
const Keys = ({ keys, sep = ' ' }: { readonly keys: readonly RunKey[]; readonly sep?: string }) => (
  <>
    {keys.map((k, i) => (
      <Fragment key={`${k.k}-${i}`}>
        {i ? sep : null}
        <Key k={k} />
      </Fragment>
    ))}
  </>
);

const TONE = { ok: 'ok', wait: 'warn', quiet: '' } as const;

/** What a job's run did: where it stands and why, when, what it made, and where its runtime keeps it. */
function JobBox({ j }: { readonly j: NonNullable<ViewOf<'run'>['job']> }) {
  return (
    <section className="rn-box" aria-labelledby="rn-job">
      <h2 id="rn-job">
        The job <span>{j.template}</span>
      </h2>
      <p>
        <span className={`pill${j.status.tone ? ` ${j.status.tone}` : ''}`}>{j.status.text}</span>
        {j.why ? ` ${j.why}` : null}
      </p>
      {j.summary ? <p className="rn-sum">{j.summary.split('\n')[0]!.slice(0, 400)}</p> : null}
      <dl className="ag-id">
        {j.times.map((t) => (
          <Fragment key={t.label}>
            <dt>{t.label}</dt>
            <dd>
              <Time at={t.at} title={whenText(t.at)}>
                {shortWhen(t.at)}
              </Time>
            </dd>
          </Fragment>
        ))}
      </dl>
      {j.made.length ? (
        <p className="rn-filed">
          Made:{' '}
          {j.made.map((m, i) => (
            <Fragment key={m.href}>
              {i ? ', ' : null}
              <a href={m.href}>{m.title}</a>
            </Fragment>
          ))}
        </p>
      ) : null}
      {j.moved ? <p className="fl-note">{`It moved or ticked ${j.moved} thing${j.moved === 1 ? '' : 's'}${j.undone ? `, ${j.undone} undone since` : ''}.`}</p> : null}
      {j.report || j.runtime || j.log ? (
        <div className="rn-beside">
          {j.report ? (
            <a className="btn sm" href={j.report}>
              Its report
            </a>
          ) : null}
          {j.runtime ? (
            <a className="btn sm" href={j.runtime} target="_blank" rel="noreferrer">
              Open in its runtime
            </a>
          ) : null}
          {j.log ? (
            <a className="btn sm" href={j.log} target="_blank" rel="noreferrer">
              Its log
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** How a stopped run ended: what happened, what it finished, what each item it left needs next, and a way to talk it through. */
function EndedBox({ e }: { readonly e: NonNullable<ViewOf<'run'>['ended']> }) {
  const w = useWrite();
  const u = e.pickUp;
  return (
    <section className="rn-box ended" aria-labelledby="rn-end">
      <h2 id="rn-end">How it ended</h2>
      <p>
        {e.how}
        {e.wentOn ? ` ${e.wentOn}` : null}
      </p>
      <p>{e.counts}</p>
      {e.left.length ? (
        <>
          <h3 className="fl-h">{`Left unfinished (${e.left.length})`}</h3>
          <ul className="rn-left">
            {e.left.map((l) => (
              <li key={l.key.k}>
                <Key k={l.key} /> {l.title} <span className="pill">{l.stands}</span>
                {l.next ? <div className="fl-note">{`Next: ${l.next}.`}</div> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {u && !u.can ? <p className="fl-note">{`Its conversation cannot be reopened from here: ${u.why}. Press Start on each item above to give it to a new one.`}</p> : null}
      {u?.can && u.sent ? <p className="fl-note">{`Sent back to work. ${u.machine} reopens the conversation on its next check, in a few seconds when it is awake.`}</p> : null}
      <div className="rn-beside">
        {u?.can && !u.sent ? (
          <button className="btn sm primary" type="button" disabled={w.busy} title={`Reopens this same conversation on ${u.machine}, with everything it knew, and asks it to finish what it left`} onClick={() => void w.run('POST', `/api/v1/runs/${encodeURIComponent(e.run)}/pick-up`, {})}>
            Pick it back up
          </button>
        ) : null}
        <AskButton about={{ run: e.run }} small />
      </div>
      <WriteError text={w.error} />
    </section>
  );
}

export function RunView({ view: m }: { readonly view: ViewOf<'run'> }) {
  // One run of text, so it wraps as a sentence does.
  const sub = (
    <span>
      {m.sub}
      {m.on.length ? (
        <>
          {' on '}
          <Keys keys={m.on} sep=" and " />
          {m.onMore ? ` and ${m.onMore} more` : null}
        </>
      ) : null}
      {`, started ${m.started}.`}
    </span>
  );
  const h = m.handout;
  return (
    <div className="fl-page ag-page">
      <PageHeader tile={{ form: 'agent', agent: m.agent.shown, live: m.agent.live }} title={m.title} />
      <div className="rn-chips pline">
        <span className={`pill${TONE[m.status.tone] ? ` ${TONE[m.status.tone]}` : ''}`}>{m.status.text}</span>
        {m.took ? <span className="pill">{m.took}</span> : null}
        <span className="pill">{`${m.total} step${m.total === 1 ? '' : 's'}`}</span>
        {m.spend ? <span className="pill">{m.spend}</span> : null}
        <span className="rn-sub">{sub}</span>
      </div>
      <div className="ag-cols">
        <div className="ag-main">
          {m.loose ? <p className="fl-note">The hub gathers here every call this agent made without naming its session. It is not one conversation, so its steps can span days and many jobs.</p> : null}
          {m.asks.map((a) => (
            <ItemQuestion key={a.id ?? 'question'} card={a} />
          ))}
          {m.inApp ? <RunAskCards run={m.run} m={m.inApp} /> : null}
          {m.reply ? <ReplyBox run={m.run} r={m.reply} /> : null}
          {m.ended ? <EndedBox e={m.ended} /> : null}
          {m.job ? <JobBox j={m.job} /> : null}
          {h ? (
            <section className="rn-box" aria-labelledby="rn-h">
              <h2 id="rn-h">
                What it was handed <span>{h.by}</span>
              </h2>
              <blockquote>{h.words}</blockquote>
              {h.items.length ? (
                <p>
                  <Keys keys={h.items} />
                </p>
              ) : null}
              {h.query ? (
                <p>
                  <code>{h.query}</code>
                </p>
              ) : null}
            </section>
          ) : null}
          {m.job && !m.total && !m.items.length ? null : (
            <>
              <section aria-labelledby="rn-steps">
                <h2 className="fl-h" id="rn-steps">
                  Steps <span>{m.steps.length && m.steps.length < m.total ? `${m.steps[0]!.n} to ${m.steps[m.steps.length - 1]!.n} of ${m.total}` : `${m.total}, one line each`}</span> <GuideMark at="give-an-agent-an-item#what-it-did" />
                </h2>
                {m.steps.length ? (
                  <>
                    <ol className="rn-steps">
                      {m.steps.map((s) => (
                        <li key={s.n}>
                          <span className="rn-n">{s.n}</span>
                          <span className="rn-what">
                            <Key k={s.key} /> {s.what}
                          </span>
                          <Time at={s.at} title={whenText(s.at)}>
                            {shortWhen(s.at)}
                          </Time>
                        </li>
                      ))}
                    </ol>
                    {m.more || m.firstSteps || m.lastSteps ? (
                      <p className="fl-note rn-pages">
                        {m.firstSteps ? <a href={m.firstSteps}>First steps</a> : null}
                        {m.more ? <a href={m.more}>Next steps</a> : null}
                        {m.lastSteps ? <a href={m.lastSteps}>Last steps</a> : null}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="fl-note">It took no step on an item you can see.</p>
                )}
              </section>
              <section aria-labelledby="rn-changed">
                <h2 className="fl-h" id="rn-changed">
                  What it changed <span>{`${m.items.length} item${m.items.length === 1 ? '' : 's'}`}</span>
                </h2>
                {m.items.length ? (
                  <div className="ag-tablebox">
                    <table className="rn-items">
                      <thead>
                        <tr>
                          <th>Item</th>
                          <th>Title</th>
                          <th>Where it stands</th>
                          <th>Released in</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.items.map((i) => (
                          <tr key={i.key.k}>
                            <td>
                              <Key k={i.key} />
                            </td>
                            <td className="rn-title">{i.title}</td>
                            <td>{i.stands}</td>
                            <td>
                              {i.releases.length ? (
                                i.releases.map((r, n) => (
                                  <Fragment key={r}>
                                    {n ? ' ' : null}
                                    <span className="pill ok">{r}</span>
                                  </Fragment>
                                ))
                              ) : (
                                <span className="nobody">None yet</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="fl-note">It changed no item you can see.</p>
                )}
                {m.filed.length ? (
                  <p className="rn-filed">
                    Filed while it worked: <Keys keys={m.filed} />
                  </p>
                ) : null}
              </section>
              <section aria-labelledby="rn-proof">
                <h2 className="fl-h" id="rn-proof">
                  Results
                </h2>
                {m.summaries.length || m.proofs.length ? (
                  <>
                    {m.summaries.map((s) => (
                      <p key={s.key.k} className="rn-sum">
                        <Key k={s.key} /> {s.text}
                      </p>
                    ))}
                    {m.proofs.length ? (
                      <ul className="rn-proof">
                        {m.proofs.map((x, i) => (
                          <li key={i}>
                            <Key k={x.key} /> <code>{x.proof}</code>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </>
                ) : (
                  <p className="fl-note">Nothing finished yet.</p>
                )}
              </section>
            </>
          )}
        </div>
        <aside className="ag-side">
          {m.floor ? (
            <section aria-label="Now">
              <FloorCard r={m.floor} reader={m.reader} own steers={!m.reply && !m.inApp} />
            </section>
          ) : null}
          <section aria-labelledby="rn-run">
            <h2 className="fl-h" id="rn-run">
              Details
            </h2>
            <dl className="ag-id">
              <dt>Work</dt>
              <dd>
                <code>{m.facts.id}</code>
              </dd>
              <dt>Agent</dt>
              <dd>{m.agent.href ? <a href={m.agent.href}>{m.agent.name}</a> : m.agent.name}</dd>
              {m.facts.person ? (
                <>
                  <dt>For</dt>
                  <dd>
                    <PersonLine who={m.facts.person} />
                  </dd>
                </>
              ) : null}
              {m.facts.client ? (
                <>
                  <dt>Through</dt>
                  <dd>{m.facts.client}</dd>
                </>
              ) : null}
              <dt>Window</dt>
              <dd>{m.facts.window}</dd>
              {m.facts.where ? (
                <>
                  <dt>Where it stood</dt>
                  <dd>{m.facts.where}</dd>
                </>
              ) : null}
            </dl>
            {m.before || m.after ? (
              <div className="rn-beside">
                {m.before ? (
                  <a className="btn sm" href={m.before}>
                    Before this
                  </a>
                ) : null}
                {m.after ? (
                  <a className="btn sm" href={m.after}>
                    After this
                  </a>
                ) : null}
              </div>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
