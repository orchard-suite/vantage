/**
 * Agent spend and Model use, two parts of the Money room. Spend shows what
 * agent runs cost month by month, one month by agent, by space, and by
 * person, and the limits an admin keeps. Model use shows what the hub's
 * model cost month by month against its cap, each person's use, and the
 * limits, each a form that calls the admin API.
 */
import { useState, type ReactNode } from 'react';
import type { AdminSpendModel, SpendRow } from '../../../hub/src/web/admin-spend.ts';
import type { AdminRevisionsModel, UseRow } from '../../../hub/src/web/admin-revisions.ts';
import { AgentFace, PersonFace, SpaceTile } from '../kit/marks.tsx';
import { Segmented } from '../kit/controls.tsx';
import { CallForm, useCall } from '../kit/settings.tsx';
import { nameOf } from '../lib/people.ts';
import { cols, Named, Pills } from '../kit/admin.tsx';
import { userWho } from '../../../hub/src/auth/address.ts';

type Spend = AdminSpendModel;

function SpendTable({ title, head, rows, none, face, named }: { readonly title: string; readonly head: string; readonly rows: readonly SpendRow[]; readonly none: string; readonly face: (r: SpendRow) => ReactNode; readonly named?: boolean }) {
  return (
    <div className="st-stack">
      <h2 className="st-hsec">{title}</h2>
      {rows.length ? (
        <div className="st-tbl" style={cols('minmax(0,1.4fr) minmax(0,1.2fr) 80px')}>
          <div className="st-tr h">
            <span>{head}</span>
            <span>Spent</span>
            <span>Agent work</span>
          </div>
          {rows.map((l) => (
            <div key={l.id} className="st-tr">
              <div className="st-td">
                {face(l)}
                <span className="st-who">
                  <b>{named ? nameOf(l.name) : l.name}</b>
                  {l.detail ? <small>for {l.detail.split(', ').map(nameOf).join(', ')}</small> : null}
                  {l.budgets.map((b, i) => (
                    <small key={i} className={b.reached ? 'st-over' : undefined}>
                      {b.text}
                    </small>
                  ))}
                </span>
              </div>
              <div className="st-td" data-l="Spent">
                <span className="st-num">{l.spent}</span>
                <span className="st-meter" aria-hidden="true">
                  <i style={{ width: `${l.pct}%` }} />
                </span>
              </div>
              <div className="st-td" data-l="Runs">
                {l.runs}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="st-note">{none}</p>
      )}
    </div>
  );
}

/** A limit's amount, empty for none, in its currency. */
type Amounts = Readonly<Record<string, string>>;

function LimitInput({ id, label, currency, value, set }: { readonly id: string; readonly label: string; readonly currency: string; readonly value: string; readonly set: (id: string, v: string) => void }) {
  return (
    <span className="st-limit">
      <span aria-hidden="true">{currency}</span>
      <input className="field" type="number" min={1} step={1} inputMode="decimal" value={value} placeholder="No limit" aria-label={label} onChange={(e) => set(id, e.target.value)} />
    </span>
  );
}

/** The house's cap and each person's limit, saved together. */
function Limits({ m }: { readonly m: Spend }) {
  const L = m.limits;
  const start = (): Amounts => Object.fromEntries([['house', L.house.amount === null ? '' : String(L.house.amount)], ...L.people.map((p) => [p.id, p.amount === null ? '' : String(p.amount)])]);
  const [amounts, setAmounts] = useState<Amounts>(start);
  const { busy, call } = useCall();
  const set = (id: string, v: string): void => setAmounts((a) => ({ ...a, [id]: v }));
  const limit = (id: string, currency: string) => ({ amount: amounts[id] ? Number(amounts[id]) : null, currency });
  const save = (): void => void call('PUT', '/api/v1/admin/limits', { house: limit('house', L.house.currency), people: L.people.map((p) => ({ person: p.id, ...limit(p.id, p.currency) })) });
  return (
    <section className="st-sec st-anchor" id="limits" aria-labelledby="h-limits">
      <div className="st-h">
        <h2 id="h-limits">Limits</h2>
        <span className="sp" />
        <button className="btn primary sm" type="button" disabled={busy} onClick={save}>
          Save the limits
        </button>
        <p>A cap for the house and a limit for each person's agents together, a month each. Leave one empty for no limit. An agent's own budgets stay on its page.</p>
      </div>
      <div className="st-row">
        <div className="st-lab">
          <b>House cap</b>
          <small>Every agent together, each month. At the cap, agents get no more work until the month turns.</small>
          <small>
            <span className={L.house.over ? 'st-over' : undefined}>{L.house.used}</span>.
          </small>
        </div>
        <div className="st-ctl">
          <LimitInput id="house" label="House cap a month" currency={L.house.currency} value={amounts['house'] ?? ''} set={set} />
        </div>
      </div>
      {L.people.length ? (
        <div className="st-tbl" style={cols('minmax(0,1fr) 180px')}>
          {L.people.map((p) => (
            <div key={p.id} className="st-tr">
              <div className="st-td">
                <PersonFace who={userWho(p.id, nameOf(p.name))} size="lg" />
                <span className="st-who">
                  <b>{nameOf(p.name)}</b>
                  <small className={p.over ? 'st-over' : undefined}>{p.used}</small>
                </span>
              </div>
              <div className="st-td end">
                <LimitInput id={p.id} label={`Limit for ${nameOf(p.name)} a month`} currency={p.currency} value={amounts[p.id] ?? ''} set={set} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="st-note st-pad">Nobody's agents have run yet.</p>
      )}
    </section>
  );
}

/** Agent spend: what agents' work cost, as each agent reported it when it ended. */
export function SpendPart({ m }: { readonly m: Spend }) {
  const range = <Segmented label="Range" options={[6, 12].map((n) => ({ label: `${n} months`, href: `?months=${n}#spend`, pressed: m.range === n }))} />;
  return (
    <section className="st-sec st-anchor mn-part" id="spend" aria-labelledby="h-spend">
      <div className="st-h">
        <h2 id="h-spend">Agent spend</h2>
        <span className="sp" />
        {range}
        <p>What agents' work cost, as each agent reported it when it ended.</p>
      </div>
      <div className="st-panel">
        <h3>
          By month<small>{m.months.total}</small>
        </h3>
        <div className="st-month st-month-links">
          {m.months.bars.map((b) => (
            <div key={b.month}>
              <span className="v">{b.value}</span>
              <a href={b.href} aria-label={b.aria} {...(b.current ? { 'aria-current': 'true' as const } : {})}>
                <i style={{ height: `${b.pct}%` }} />
              </a>
            </div>
          ))}
        </div>
        <div className="st-mlab">
          {m.months.bars.map((b) => (
            <span key={b.month}>{b.label}</span>
          ))}
        </div>
        {m.months.others ? <p className="st-note">{m.months.others}</p> : null}
      </div>
      <p className="st-note">
        <b>{m.month}</b>
        {m.note} Pick a month above to read it.
      </p>
      <div className="st-cols">
        <SpendTable title="By agent" head="Agent" rows={m.byAgent} none={m.none} face={(l) => <AgentFace label={l.name} size="lg" />} />
        <SpendTable title="By space" head="Space" rows={m.bySpace} none={m.none} face={(l) => <SpaceTile slug={l.id} name={l.name} />} />
      </div>
      <SpendTable title="By person" head="Person" rows={m.byPerson} none={m.none} face={(l) => <PersonFace who={userWho(l.id, l.name)} size="lg" />} named />
      <Limits m={m} />
    </section>
  );
}

type Use = NonNullable<AdminRevisionsModel['use']>;

/** A field for a limit in US dollars: empty is no limit, or the default where `fallback` says what that is. */
const Cap = ({ name, label, value, fallback }: { readonly name: string; readonly label: string; readonly value: number | null | undefined; readonly fallback: string }) => (
  <label className="cap">
    <span>{label}</span>
    <input className="field" type="number" min={0.01} step={0.01} name={name} defaultValue={value ?? ''} placeholder={fallback} />
  </label>
);

const numOrNull = (v: FormDataEntryValue | null): number | null => (typeof v === 'string' && v !== '' ? Number(v) : null);
const ownBody = (f: FormData) => ({ dailyUsd: numOrNull(f.get('daily')), monthlyUsd: numOrNull(f.get('monthly')), blocked: f.get('blocked') === 'on' });

function UseLine({ r }: { readonly r: UseRow }) {
  const { busy, call } = useCall();
  return (
    <div className="mem-row admin-pub">
      <PersonFace who={userWho(r.id, nameOf(r.name))} />
      <div className="pub-what">
        <b>
          <Named who={r.name} />
        </b>
        <span>
          {r.what}
          {r.models.length ? (
            <>
              <br />
              {r.models.map((x, i) => (
                <span key={i}>
                  {i ? ' · ' : ''}
                  {x.model} <span className="pill">{x.kind}</span> {x.total}
                </span>
              ))}
            </>
          ) : null}
        </span>
      </div>
      <Pills list={r.pills} />
      <div className="admin-acts">
        <details className="own">
          <summary className="btn sm">Limits</summary>
          <CallForm className="" method="PUT" url={r.url} body={ownBody} button="Save">
            <Cap name="daily" label="Dollars per day" value={r.own?.dailyUsd} fallback="Default" />
            <Cap name="monthly" label="Dollars per month" value={r.own?.monthlyUsd} fallback="Default" />
            <label className="cap cap-check">
              <input type="checkbox" name="blocked" defaultChecked={r.own?.blocked ?? false} />
              <span>Block</span>
            </label>
          </CallForm>
          {r.own ? (
            <button className="btn sm ghost" type="button" disabled={busy} onClick={() => void call('DELETE', r.url)}>
              Use defaults
            </button>
          ) : null}
        </details>
      </div>
    </div>
  );
}

/** Bars of the organization's money per month, the picked month in the accent, the monthly limit as a dashed line. */
function UseChart({ u }: { readonly u: Use }) {
  const W = 720;
  const H = 160;
  const top = 14;
  const base = H - 22;
  const step = W / Math.max(u.bars.length, 1);
  const y = (pct: number): number => base - (pct / 100) * (base - top);
  return (
    <svg className="use-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Dollars per month for the last 12 months">
      {u.bars.map((b, i) => {
        const h = base - y(b.pct);
        return (
          <g key={i}>
            <title>{b.title}</title>
            <rect x={(i * step + step * 0.18).toFixed(1)} y={(base - h).toFixed(1)} width={(step * 0.64).toFixed(1)} height={Math.max(h, b.pct ? 1 : 0).toFixed(1)} rx="3" className={b.current ? 'now' : ''} />
            <text x={(i * step + step / 2).toFixed(1)} y={H - 6} textAnchor="middle">
              {b.label}
            </text>
          </g>
        );
      })}
      {u.cap ? (
        <>
          <line x1="0" x2={W} y1={y(u.cap.pct).toFixed(1)} y2={y(u.cap.pct).toFixed(1)} className="cap" />
          <text x={W} y={(y(u.cap.pct) - 4).toFixed(1)} textAnchor="end" className="cap">
            {u.cap.label}
          </text>
        </>
      ) : null}
    </svg>
  );
}

function Usage({ u }: { readonly u: Use }) {
  const [who, setWho] = useState(u.others[0]?.id ?? '');
  return (
    <>
      <div className="use-nav">
        <a className="btn sm ghost" href={u.earlier}>
          Earlier
        </a>
        <b>{u.month}</b>
        {u.later ? (
          <a className="btn sm ghost" href={u.later}>
            Later
          </a>
        ) : null}
        <a className="btn sm" href={u.csv} download data-full>
          Download CSV
        </a>
      </div>
      <p className="f-hint">{u.total}</p>
      <UseChart u={u} />
      <h3>Limits</h3>
      <p className="f-hint">Limits are in US dollars. Empty is no limit. A person's own limits, below, replace the defaults for them. With a limit for the whole organization, each person's monthly limit is set and below it, so a person reaches their own limit first.</p>
      <CallForm className="use-limits" method="PUT" url="/api/v1/admin/ai-limits" body={(f) => ({ dailyUsd: numOrNull(f.get('daily')), monthlyUsd: numOrNull(f.get('monthly')), orgMonthlyUsd: numOrNull(f.get('orgMonthly')) })} button="Save limits">
        <Cap name="daily" label="Each person, dollars per day" value={u.limits.dailyUsd} fallback="No limit" />
        <Cap name="monthly" label="Each person, dollars per month" value={u.limits.monthlyUsd} fallback="No limit" />
        <Cap name="orgMonthly" label="Whole organization, dollars per month" value={u.limits.orgMonthlyUsd} fallback="No limit" />
      </CallForm>
      {u.keep ? (
        <>
          <h3>Sprout's conversations</h3>
          <p className="f-hint">{u.keep.hint}</p>
          <CallForm className="use-keep" method="PUT" url="/api/sprout/retention" body={(f) => ({ days: Number(f.get('days')) })} button="Save">
            <label className="cap">
              <span>Keep for days</span>
              <input className="field" type="number" min={1} max={3650} step={1} name="days" defaultValue={u.keep.days} required />
            </label>
          </CallForm>
        </>
      ) : null}
      <h3>People</h3>
      {u.rows.length ? (
        <div className="rows">
          {u.rows.map((r) => (
            <UseLine key={r.id} r={r} />
          ))}
        </div>
      ) : (
        <p className="none-here">
          <b>{u.none}</b>
        </p>
      )}
      {u.others.length ? (
        <CallForm className="use-add" method="PUT" url={`/api/v1/admin/ai-limits/users/${encodeURIComponent(who)}`} body={ownBody} button="Set limits for this person">
          <select className="field" aria-label="Person" value={who} onChange={(e) => setWho(e.target.value)}>
            {u.others.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          <Cap name="daily" label="Dollars per day" value={undefined} fallback="Default" />
          <Cap name="monthly" label="Dollars per month" value={undefined} fallback="Default" />
          <label className="cap cap-check">
            <input type="checkbox" name="blocked" />
            <span>Block</span>
          </label>
        </CallForm>
      ) : null}
    </>
  );
}

/** Model use: what the hub model spent on revisions, drawings, and Sprout, against its limits. */
export function UsePart({ m }: { readonly m: AdminRevisionsModel }) {
  return (
    <section className="st-sec st-anchor mn-part" id="mu" aria-labelledby="h-mu">
      <div className="st-h">
        <h2 id="h-mu">Model use</h2>
        <p>{m.intro}</p>
      </div>
      {m.use ? <Usage u={m.use} /> : null}
    </section>
  );
}
