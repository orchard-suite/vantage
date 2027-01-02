/**
 * A plan read again (VAN-3211): while an agent reads its items and their
 * code, how far it is, and then what it would change, a row for each kind
 * of change with a box. Nothing moves until Apply. A line of words at the
 * foot goes to the same agent, which reads again and changes its answer.
 */
import { useEffect, useState, type FormEvent } from 'react';
import type { PlanPageModel } from '../../../hub/src/web/plan-page.ts';
import type { PlanRefresh, RefreshRow } from '../../../hub/src/web/plan-refresh.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { count } from './orchestrate-model.ts';
import { APPROVE_AND_START, tickLabel } from '../../../hub/src/web/desk-stage-model.ts';
import { WATCH_MS } from './item-lock.tsx';
import { readAgain, stopCheck } from './plan-check.ts';
import { item, type Oz } from './orchestrate-kit.tsx';

const NOTE = "Left as it is, on the plan's page.";

interface Part {
  readonly m: PlanPageModel;
  readonly run: Oz['run'];
  readonly busy: string | undefined;
}

export function Refresh({ m, run, busy }: Part) {
  const r = m.refresh;
  if (!r) return null;
  if (r.state === 'ready') return <Changes key={r.key} m={m} r={r} run={run} busy={busy} />;
  if (r.state === 'reading') return <Reading m={m} r={r} run={run} busy={busy} />;
  return (
    <section className="note">
      <div className="h" role="status">
        <b>{r.state === 'asks' ? 'It needs an answer to go on' : 'It stopped before it was done'}</b>
        <span>{r.state === 'asks' ? 'The agent that reads this plan asked a question. The plan is as it was.' : 'The agent that read this plan ended with no changes to show. The plan is as it was.'}</span>
        {r.yours ? (
          <a className={`btn s${r.state === 'asks' ? ' p' : ' g'}`} href={r.open}>
            Open it
          </a>
        ) : null}
        {r.state === 'stopped' && m.refreshes ? (
          <button type="button" className="btn s" disabled={busy !== undefined} onClick={() => void run('Starting to read', async () => void (await readAgain(m.key)))}>
            Read again
          </button>
        ) : null}
      </div>
    </section>
  );
}

function Reading({ m, r, run, busy }: Part & { readonly r: Extract<PlanRefresh, { state: 'reading' }> }) {
  return <Checking m={m} run={run} busy={busy} head={`Checking ${count(r.of, 'item')}`} says={`${r.read} checked so far. Nothing here can start or change until it ends. You can leave this page.`} {...(r.yours ? { watch: r.open } : {})} />;
}

/** An agent of the hub's holds the plan: how far it is, a way to watch it, and its Stop. The page reads again until it ends. */
export function Checking({ m, run, busy, head, says, watch }: Part & { readonly head: string; readonly says: string; readonly watch?: string }) {
  const { refresh } = useActs();
  useEffect(() => {
    const t = setInterval(() => void refresh(), WATCH_MS);
    return () => clearInterval(t);
  }, []);
  return (
    <section className="note">
      <div className="h" role="status">
        <b>{head}</b>
        <span>{says}</span>
        {watch ? (
          <a className="btn s g" href={watch}>
            Watch it
          </a>
        ) : null}
        {m.refreshes ? (
          <button type="button" className="btn s g" disabled={busy !== undefined} onClick={() => void run('Stopping', async () => { await stopCheck(m.key); return 'It stopped. The plan is as it was.'; })}>
            Stop
          </button>
        ) : null}
      </div>
    </section>
  );
}

function Changes({ m, r, run, busy }: Part & { readonly r: Extract<PlanRefresh, { state: 'ready' }> }) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [says, setSays] = useState('');
  const id = (x: RefreshRow): string => x.ids.join(' ');
  const on = r.rows.filter((x) => !off.has(id(x)));
  const flip = (x: RefreshRow): void => {
    const next = new Set(off);
    if (!next.delete(id(x))) next.add(id(x));
    setOff(next);
  };
  const apply = (): void =>
    void run('Applying', async () => {
      const done = await send<{ left?: readonly string[] }>('POST', `${item(r.key)}/move`, { to: 'accepted', accept: on.length === r.rows.length ? true : on.flatMap((x) => x.ids) });
      return done.left ? `Applied to ${m.title}. Left as they are: ${done.left.join(', ')}.` : `${count(on.length, 'change')} made to ${m.title}.`;
    });
  const leave = (): void =>
    void run('Leaving it', async () => {
      await send('POST', `${item(r.key)}/move`, { to: 'declined', note: NOTE });
      return m.ran ? 'Nothing changed. The rest starts as it was.' : 'Nothing changed. The plan is checked.';
    });
  const tell = (e: FormEvent): void => {
    e.preventDefault();
    const words = says.trim();
    if (words) void run('Sending', async () => void (await readAgain(m.key, words))).then((ok) => ok && setSays(''));
  };
  return (
    <section className="note" aria-label="What the read would change">
      <div className="h">
        <b>
          Refreshed: {r.read} read, {count(r.rows.length, 'change')}
        </b>
        <span>{r.causes ? `${count(r.causes.length, 'cause')} ${r.causes.length === 1 ? 'sits' : 'sit'} behind ${r.behind} of them.` : r.still ? `${r.still} still ${r.still === 1 ? 'needs' : 'need'} doing, each on its own.` : 'Nothing else in it needs doing.'}</span>
        <button type="button" className="btn s g" disabled={busy !== undefined} onClick={leave}>
          {m.ran ? 'Start without the changes' : 'Leave as is'}
        </button>
        <button type="button" className="btn s p" disabled={busy !== undefined || !on.length} onClick={apply}>
          {m.ran ? tickLabel(on.length, r.rows.length, APPROVE_AND_START) : `Apply ${count(on.length, 'change')}`}
        </button>
      </div>
      {r.causes ? (
        <div className="big">
          <h4>The bigger picture</h4>
          {r.causes.map((c) => (
            <div className="cz" key={c.cause}>
              <span>
                <b>{c.cause}</b>
                <small>{c.says}</small>
              </span>
              <i>{c.status}</i>
            </div>
          ))}
        </div>
      ) : null}
      {r.rows.map((x) => {
        const [one] = x.items;
        const named = x.items.length === 1 && x.verb !== 'Merge';
        return (
          <div className="ch" key={id(x)}>
            <button type="button" role="checkbox" aria-checked={!off.has(id(x))} aria-label={`${x.verb}: ${x.line}`} className={`ck${off.has(id(x)) ? '' : ' on'}`} onClick={() => flip(x)} />
            <em>{x.verb}</em>
            <span>
              {x.line}
              {named ? `: ${one!.title}` : ''}
              {x.items.map((i) => (
                <small key={i.key}>
                  <a href={i.href}>{i.key}</a>
                  {named ? '' : `: ${i.title}`}
                  {i.why ? `. ${i.why}` : ''}
                </small>
              ))}
              {x.why ? <small>{x.why}</small> : null}
            </span>
          </div>
        );
      })}
      <form className="ask" onSubmit={tell}>
        <input value={says} onChange={(e) => setSays(e.target.value)} placeholder="Tell it what to change, and it reads again" aria-label="Tell it what to change, and it reads again" />
        <button type="submit" className="btn" disabled={busy !== undefined || !says.trim()}>
          Send
        </button>
      </form>
    </section>
  );
}
