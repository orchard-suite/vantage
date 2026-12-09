/**
 * The Desk's Delivered part (VAN-5040): what the reader's jobs made, and
 * on an admin's Desk what their workspaces' jobs made, by name, newest
 * first, grouped by the day each ran. A delivery is one fold that says what
 * it holds; opened, each thing is one tap away, Undo takes back the whole
 * run after saying what it will take back, and each move or tick keeps its
 * own Undo and Dismiss. Nothing asks the reader to accept a delivery.
 */
import { useEffect, useRef, useState } from 'react';
import type { DeliveryView } from '../../../hub/src/web/desk-model.ts';
import type { UndoPreview } from '../../../hub/src/desk/delivery.ts';
import { stateWord } from '../../../hub/src/web/desk-model.ts';
import { get, send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { Ago } from './desk-marks.tsx';
import { AskButton } from './desk-stage-ends.tsx';
import { PostButton } from './desk-side.tsx';

type Thing = DeliveryView['things'][number];

const KIND: Readonly<Record<Thing['kind'], readonly [string, string]>> = {
  note: ['note', 'notes'],
  measure: ['measure', 'measures'],
  move: ['move', 'moves'],
  filed: ['new item', 'new items'],
  page: ['page', 'pages'],
  file: ['file', 'files'],
  report: ['report', 'reports'],
};

/** A kind's things fold when there are more than this many. */
const FOLD_OVER = 3;

/** The day a delivery ran, as a heading: Today, Yesterday, or its date. */
export function dayOf(at: string, now = new Date()): string {
  const d = new Date(at);
  const midnight = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(d)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

function Things({ list }: { readonly list: readonly Thing[] }) {
  const kinds = [...new Set(list.map((t) => t.kind))];
  return (
    <div className="dv-things">
      {kinds.map((k) => {
        const of = list.filter((t) => t.kind === k);
        const links = (
          <span className="dj-made">
            {of.map((t) => (
              <a key={`${t.href} ${t.title}`} className="link" href={t.href}>
                {t.title}
              </a>
            ))}
          </span>
        );
        const name = `${of.length} ${of.length === 1 ? KIND[k][0] : KIND[k][1]}`;
        return of.length > FOLD_OVER ? (
          <details key={k} className="dj-lines">
            <summary>{name}</summary>
            {links}
          </details>
        ) : (
          <div key={k} className="dv-kind">
            <span className="dj-n">{name}</span>
            {links}
          </div>
        );
      })}
    </div>
  );
}

/** Undo for the whole run: first what it will take back, then the undo. */
function UndoRun({ run }: { readonly run: string }) {
  const { refresh, say } = useActs();
  const [plan, setPlan] = useState<UndoPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const api = `/api/v1/desk/deliveries/${encodeURIComponent(run)}/undo`;
  const fail = (e: Error): void => say(e.message || 'That did not work.');
  if (!plan)
    return (
      <button type="button" className="btn sm" disabled={busy} onClick={() => { setBusy(true); get<UndoPreview>(api).then(setPlan).catch(fail).finally(() => setBusy(false)); }}>
        Undo what it did
      </button>
    );
  return (
    <div className="dv-undo" role="group" aria-label="Undo what it did">
      <ul className="dv-plan">
        {plan.lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <span className="dj-acts">
        {plan.undoable ? <button type="button" className="btn sm" disabled={busy} onClick={() => { setBusy(true); send('POST', api, {}, { 'idempotency-key': `undo-${run}` }).then(() => refresh()).catch(fail).finally(() => setBusy(false)); }}>
          Undo it
        </button> : null}
        <button type="button" className="btn sm ghost" onClick={() => setPlan(null)}>
          {plan.undoable ? 'Keep it' : 'Close'}
        </button>
      </span>
    </div>
  );
}

function DeliveryRow({ d, open }: { readonly d: DeliveryView; readonly open: boolean }) {
  const { refresh } = useActs();
  const ref = useRef<HTMLDetailsElement>(null);
  const looked = useRef(false);
  const s = stateWord(d.state);
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  return (
    <li className={`dj-act${d.fresh ? ' fresh' : ''}`} id={`delivery-${d.run}`}>
      <details
        ref={ref}
        className="dv-run"
        open={open}
        onToggle={(e) => {
          if (!e.currentTarget.open || !d.fresh || looked.current) return;
          looked.current = true;
          void send('POST', `/api/v1/desk/deliveries/${encodeURIComponent(d.run)}/look`, {}).then(() => refresh()).catch(() => undefined);
        }}
      >
        <summary className="dj-top">
          <span className="dv-what">
            <strong>{d.template}</strong>
            {d.space ? <> in {d.space}</> : null} made {d.words}
          </span>
          {d.fresh ? <span className="pill info">New</span> : null}
          {s.tone === 'bad' ? <span className={`pill ${s.tone}`}>{s.word}</span> : null}
          <Ago at={d.at} />
        </summary>
        <Things list={d.things} />
        {d.acts.length ? (
          <ul className="dv-acts">
            {d.acts.map((a) => {
              const api = `/api/v1/desk/acts/${encodeURIComponent(a.id)}`;
              return (
                <li key={a.id} className="dj-top">
                  <a className="link" href={a.href}>
                    {a.title}
                  </a>
                  <span className="dj-acts">
                    {a.undo ? <PostButton api={`${api}/undo`} label="Undo" className="btn sm" /> : null}
                    <PostButton api={`${api}/dismiss`} label="Dismiss" className="btn sm ghost" />
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
        <span className="dj-acts">
          <UndoRun run={d.run} />
          <AskButton about={{ run: d.run }} small />
        </span>
      </details>
    </li>
  );
}

/** Every delivery, grouped by the day it ran; the one the address names opens. */
export function Delivered({ list, open }: { readonly list: readonly DeliveryView[]; readonly open?: string | undefined }) {
  if (!list.length) return <p className="df-none">Your jobs made nothing in the last two weeks.</p>;
  const days = [...new Set(list.map((d) => dayOf(d.at)))];
  return (
    <>
      {days.map((day) => (
        <section key={day} className="dv-day" aria-label={day}>
          <h3 className="df-sub">{day}</h3>
          <ul className="dj-list">
            {list
              .filter((d) => dayOf(d.at) === day)
              .map((d) => (
                <DeliveryRow key={d.run} d={d} open={d.run === open} />
              ))}
          </ul>
        </section>
      ))}
    </>
  );
}
