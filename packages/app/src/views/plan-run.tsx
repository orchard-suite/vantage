/**
 * Orchestrate's Plan look (VAN-3211): the plan that runs, in its order.
 * One strip names it, its day, what shipped and builds, and whether it
 * fits; one line names each builder and the two hard limits; each row has
 * its stage, who has it, and one act. Start reads the start answer: with
 * nothing to know first it starts; with a warning or a full limit it asks,
 * each warning with its fixes beside it, and the person's start wins.
 */
import { Fragment, useState } from 'react';
import type { PlanRunRow, PlanRunView, RunStage } from '../../../hub/src/web/orchestrate-plan.ts';
import type { OrdersView } from '../../../hub/src/web/orders-model.ts';
import type { StartAnswer, StartFix } from '../../../hub/src/tracking/start.ts';
import { get } from '../lib/api.ts';
import { useWrite, type Write } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Feature, Type } from './plan.tsx';
import { InMotion } from './orders.tsx';
import { named } from '../lib/people.ts';

const STAGE: Record<RunStage, { readonly text: string; readonly tone: string }> = {
  shipped: { text: 'Shipped', tone: 'ok' },
  building: { text: 'Building', tone: 'acc' },
  asks: { text: 'Asks', tone: 'warn' },
  paused: { text: 'Paused', tone: 'warn' },
  planned: { text: 'Planned', tone: '' },
  todo: { text: 'To do', tone: '' },
};

/** Who has a row, each address as the name its person goes by; the reader's own by their first name. */
const whoText = (who: string): string => (who.startsWith('Yours: ') ? `Yours: ${named(who.slice(7)).split(' ')[0]}` : named(who));

/** Runs one fix: its call, or its page. */
async function fix(w: Write, f: StartFix): Promise<boolean> {
  if (f.href) {
    location.assign(f.href);
    return true;
  }
  return f.call ? w.run(f.call.method, f.call.url, f.call.body) : false;
}

/** The start ask: each thing to know first with its fixes, the two hard limits, and the start. */
function StartAsk({ a, close }: { readonly a: StartAnswer; readonly close: () => void }) {
  const w = useWrite();
  const act = async (f: StartFix): Promise<void> => {
    if (await fix(w, f)) close();
  };
  const n = a.warnings.length + (a.queue ? 1 : 0);
  const things = n === 1 ? 'One thing' : `${['Two', 'Three', 'Four'][n - 2] ?? n} things`;
  const rows = [...a.warnings.map((x) => ({ id: x.id, why: x.why, fixes: x.fixes })), ...(a.queue ? [{ id: 'queue', ...a.queue }] : [])];
  return (
    <div className="pr-pop" role="dialog" aria-label={`Start ${a.item}`}>
      <h4>Start {a.item} now?</h4>
      <div className="pr-pops">You can. {things} to know first, each with its fix.</div>
      {rows.map((x) => (
        <div className="pr-w" key={x.id + x.why}>
          <span className="pr-i">!</span>
          <div>
            <p>{x.why}</p>
            <div className="pr-acts">
              {x.fixes.map((f) => (
                <button key={f.label} type="button" className={`btn sm${f.label === 'Start anyway' ? ' ghost' : ''}`} disabled={w.busy} onClick={() => void act(f)}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ))}
      <div className="pr-wall">
        <b>The two hard limits</b>
        <span>
          Builders at once: {a.limits.builders.at}
          {a.limits.builders.of !== undefined ? ` of ${a.limits.builders.of}` : ''}
        </span>
        {a.limits.spend ? <span>Spend: {a.limits.spend.line}</span> : null}
      </div>
      <WriteError text={w.error} />
      <div className="pr-foot">
        <button type="button" className="btn sm ghost" onClick={close}>
          Cancel
        </button>
        <button type="button" className="btn sm primary" disabled={w.busy} onClick={() => void act(a.go)}>
          {a.go.label}
        </button>
      </div>
    </div>
  );
}

function Row({ r, asking, ask }: { readonly r: PlanRunRow; readonly asking: boolean; readonly ask: (key: string) => void }) {
  const w = useWrite();
  const s = STAGE[r.stage];
  return (
    <div className={`pr-r${asking ? ' hot' : ''}${r.stage === 'shipped' ? ' done' : ''}`}>
      <span className="pr-rk">{r.rank}</span>
      <Type t={r.type} />
      <a className="pr-key" href={r.url}>
        {r.key}
      </a>
      <a className="pr-ti" href={r.url} title={r.title}>
        {r.title}
      </a>
      <Feature r={r} />
      <span className={`pr-pill ${s.tone}`}>{s.text}</span>
      <span className="pr-who">{whoText(r.who)}</span>
      <span className="pr-act">
        {r.act === 'pause' ? (
          <button type="button" className="btn sm" disabled={w.busy} onClick={() => void w.run('POST', `/api/v1/items/${encodeURIComponent(r.key)}/abort`, { note: 'Paused from Orchestrate.' })}>
            Pause
          </button>
        ) : r.act === 'start' ? (
          <button type="button" className={`btn sm${r.next ? ' primary' : ''}`} onClick={() => ask(r.key)}>
            Start
          </button>
        ) : r.act === 'done' && r.to ? (
          <button type="button" className="btn sm" disabled={w.busy} onClick={() => void w.run('POST', `/api/v1/items/${encodeURIComponent(r.key)}/move`, { to: r.to })}>
            Done
          </button>
        ) : null}
      </span>
      {w.error ? <WriteError text={w.error} /> : null}
    </div>
  );
}

export function PlanRun({ v, orders }: { readonly v: PlanRunView | undefined; readonly orders: OrdersView }) {
  const w = useWrite();
  const [asked, setAsked] = useState<StartAnswer | null>(null);
  if (!v) return <p className="pr-none">No plan runs here. A plan runs from its own page, and Orchestrate opens on it.</p>;
  const outside: OrdersView = { ...orders, rows: orders.rows.filter((o) => o.key !== v.order) };
  const moving = outside.rows.filter((o) => o.move && o.move !== 'held').length;
  // Nothing to know first starts at once; anything else asks.
  const ask = async (key: string): Promise<void> => {
    try {
      const d = await get<{ start?: StartAnswer }>(`/api/v1/items/${encodeURIComponent(key)}/moves`);
      const a = d.start;
      if (!a) return;
      if (!a.can) return w.fail(a.not ?? `${key} cannot start now.`);
      if (!a.warnings.length && !a.queue) return void (await fix(w, a.go));
      setAsked(a);
    } catch (e) {
      w.fail(e instanceof Error ? e.message : 'The start could not be read.');
    }
  };
  const pct = (n: number): string => `${v.total ? Math.round((n / v.total) * 100) : 0}%`;
  return (
    <section className="pr" aria-label={`${v.title}, running`}>
      <div className="pr-ph">
        <a className="pr-name" href={v.url}>
          {v.title}
        </a>
        <span className="pr-pill run">Running</span>
        <span className="pr-meta">{named(v.meta.join(' · '))}</span>
        {v.others.length ? (
          <select aria-label="Another running plan" value="" onChange={(e) => e.target.value && location.assign(e.target.value)}>
            <option value="">{v.others.length} more running</option>
            {v.others.map((o) => (
              <option key={o.key} value={o.href}>
                {o.title}
              </option>
            ))}
          </select>
        ) : null}
        <span className="pr-burn">
          <span>
            {v.shipped} of {v.total} shipped
          </span>
          <span className="pr-bar" aria-hidden="true">
            <i className="ok" style={{ width: pct(v.shipped) }} />
            <i className="acc" style={{ width: pct(v.building) }} />
          </span>
          <span className={`pr-fit ${v.fit.tone}`}>
            <span className="pr-dot" /> {v.fit.text}
          </span>
          <a className="btn sm" href={v.url}>
            Open plan
          </a>
        </span>
      </div>
      <div className="pr-slots">
        <span className="pr-lbl">Builders</span>
        {v.slots.map((s) => (
          <a className="pr-slot" key={s.key} href={s.url}>
            <span className="pr-dot ok" />
            {s.label} · {s.key}
          </a>
        ))}
        <span>{v.limits}</span>
      </div>
      <WriteError text={w.error} />
      <div className="pr-list">
        {v.rows.map((r) => (
          <Fragment key={r.key}>
            <Row r={r} asking={asked?.item === r.key} ask={(k) => void ask(k)} />
            {asked?.item === r.key ? (
              <div className="pr-anchor">
                <StartAsk a={asked} close={() => setAsked(null)} />
              </div>
            ) : null}
          </Fragment>
        ))}
      </div>
      {outside.rows.length ? (
        <details className="pr-out">
          <summary>
            In motion: {moving} order{moving === 1 ? '' : 's'} outside this plan · Every order, paused and done ›
          </summary>
          <InMotion v={outside} />
        </details>
      ) : null}
    </section>
  );
}
