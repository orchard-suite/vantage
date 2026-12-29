/**
 * The Money room's limits: each limit a row that says what it is and what
 * it counts, and opens in place to change it. A limit with people on lines
 * of their own lists them there, each to change, remove, or unblock, and
 * takes a new one. Save sends every change through the admin API, then
 * the page reads again.
 */
import { useState, type ReactNode } from 'react';
import type { LimitId, LimitRow, LimitsModel } from '../../../hub/src/web/money.ts';
import { send } from '../lib/api.ts';
import { Usd, usdOf, usdText } from '../kit/usd.tsx';
import { useActs } from '../lib/acts.tsx';

type Call = readonly [method: string, url: string, body?: unknown];

/** Sends the calls in order and reads the page again once; a refusal shows in the hub's own words. */
function useSave(): { readonly busy: boolean; readonly save: (calls: readonly Call[]) => Promise<boolean> } {
  const { say, refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const save = async (calls: readonly Call[]): Promise<boolean> => {
    setBusy(true);
    try {
      for (const [method, url, body] of calls) await send(method, url, body);
      await refresh();
      return true;
    } catch (e) {
      say(e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, save };
}

const amount = (s: string): number | null => (s.trim() === '' ? null : Number(s));
const text = (n: number | null | undefined): string => (n == null ? '' : String(n));

function Money({ label, value, set, none }: { readonly label: string; readonly value: string; readonly set: (v: string) => void; readonly none: string }) {
  return (
    <label>
      {label}
      <input className="field" type="number" min={1} step={1} inputMode="decimal" value={value} placeholder={none} onChange={(e) => set(e.target.value)} />
    </label>
  );
}

/** A line of one person's own: as it stands, being changed, new, or taken off. */
interface Own {
  readonly id: string;
  readonly name: string;
  readonly line: string;
  readonly a: string;
  readonly b: string;
  readonly blocked: boolean;
  readonly state: 'same' | 'edit' | 'new' | 'gone';
}

function Shell({ name, rows, add, cancel, ok, busy, children }: { readonly name: string; readonly rows?: ReactNode; readonly add?: () => void; readonly cancel: () => void; readonly ok: () => void; readonly busy: boolean; readonly children?: ReactNode }) {
  return (
    <div className="mn-open" role="group" aria-label={name}>
      {children ? <div className="mn-fields">{children}</div> : null}
      {rows}
      <div className="mn-acts">
        {add ? (
          <button className="mn-btn" type="button" onClick={add}>
            Add a person
          </button>
        ) : null}
        <span className="sp" />
        <button className="mn-btn" type="button" onClick={cancel}>
          Cancel
        </button>
        <button className="mn-btn primary" type="button" disabled={busy} onClick={ok}>
          Save
        </button>
      </div>
    </div>
  );
}

/** The people on lines of their own, each to change, remove, or unblock; a new one picks who. */
function OwnList({ own, set, everyone, fields }: { readonly own: readonly Own[]; readonly set: (i: number, o: Partial<Own>) => void; readonly everyone: LimitsModel['everyone']; readonly fields: (o: Own, i: number) => ReactNode }) {
  const shown = own.map((o, i) => ({ o, i })).filter((x) => x.o.state !== 'gone');
  if (!shown.length) return null;
  const taken = new Set(own.map((o) => o.id));
  return (
    <>
      <p className="mn-lsub mn-own-h">People with their own line</p>
      <ul className="mn-own">
        {shown.map(({ o, i }) => (
          <li key={`${o.id}-${i}`}>
            {o.state === 'new' ? (
              <select className="field mn-who" aria-label="Person" value={o.id} onChange={(e) => set(i, { id: e.target.value, name: everyone.find((x) => x.id === e.target.value)?.name ?? '' })}>
                <option value="">Pick a person</option>
                {everyone
                  .filter((x) => x.id === o.id || !taken.has(x.id))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </select>
            ) : (
              <span className="mn-who">{o.name}</span>
            )}
            {o.state === 'same' ? (
              <>
                <span className="v">{o.line}</span>
                {o.blocked ? (
                  <button className="link" type="button" onClick={() => set(i, { blocked: false, state: 'edit' })}>
                    Unblock
                  </button>
                ) : (
                  <>
                    <button className="link" type="button" onClick={() => set(i, { state: 'edit' })}>
                      Change
                    </button>
                    <button className="link" type="button" onClick={() => set(i, { state: 'gone' })}>
                      Remove
                    </button>
                  </>
                )}
              </>
            ) : (
              <>
                {fields(o, i)}
                <button className="link" type="button" onClick={() => set(i, { state: 'gone' })}>
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function useOwn(start: readonly Own[]) {
  const [own, setOwn] = useState<readonly Own[]>(start);
  const set = (i: number, o: Partial<Own>): void => setOwn((l) => l.map((x, j) => (j === i ? { ...x, ...o } : x)));
  const add = (): void => setOwn((l) => [...l, { id: '', name: '', line: '', a: '', b: '', blocked: false, state: 'new' }]);
  return { own, set, add };
}

function HouseEdit({ m, close }: { readonly m: LimitsModel; readonly close: () => void }) {
  const [v, setV] = useState(text(m.house.amount));
  const { busy, save } = useSave();
  return (
    <Shell name="Agent spend, whole company" cancel={close} busy={busy} ok={() => void save([['PUT', '/api/v1/admin/limits', { house: { amount: amount(v), currency: m.house.currency } }]])}>
      <Money label="Every agent, a month" value={v} set={setV} none="No cap" />
    </Shell>
  );
}

const usual = (s: string): string => usdText(usdOf(s)) || 'No limit';

/** Every workspace's limits for builders in one table, beside what each really used; an empty box takes the first line's. */
function SpacesEdit({ m, close }: { readonly m: LimitsModel; readonly close: () => void }) {
  const t = m.spaces;
  const start = (): Readonly<Record<string, { readonly day: string; readonly month: string }>> => Object.fromEntries([['*', { day: usdText(t.every.day), month: usdText(t.every.month) }], ...t.lines.map((l) => [l.slug, { day: usdText(l.day), month: usdText(l.monthly) }] as const)]);
  const [was] = useState(start);
  const [now, setNow] = useState(start);
  const { busy, save } = useSave();
  const every = now['*']!;
  const ok = (): void => {
    const spaces = Object.entries(now).flatMap(([space, v]) => {
      const w = was[space]!;
      const [day, month] = [usdOf(v.day), usdOf(v.month)];
      const change = { ...(day !== undefined && day !== usdOf(w.day) ? { day } : {}), ...(month !== undefined && month !== usdOf(w.month) ? { month } : {}) };
      return Object.keys(change).length ? [{ space, ...change }] : [];
    });
    void save(spaces.length ? [['PUT', '/api/v1/admin/limits', { spaces }]] : []).then((saved) => saved && close());
  };
  const box = (space: string, name: string, span: 'day' | 'month', none: string): ReactNode => (
    <Usd label={`${name}, a ${span}`} value={now[space]![span]} none={none} set={(v) => setNow((s) => ({ ...s, [space]: { ...s[space]!, [span]: v } }))} />
  );
  const boxes = (space: string, name: string, day: string, month: string): ReactNode => (
    <>
      <td className="b" data-l="A day">
        {box(space, name, 'day', day)}
      </td>
      <td className="b" data-l="A month">
        {box(space, name, 'month', month)}
      </td>
    </>
  );
  const use = (u: { readonly normal: string; readonly busiest: string; readonly month: string }): ReactNode => (
    <>
      <td data-l="Normal day">{u.normal}</td>
      <td data-l="Busiest day">{u.busiest}</td>
      <td data-l="This month">{u.month}</td>
    </>
  );
  return (
    <Shell
      name="Builder spend, each space"
      cancel={close}
      busy={busy}
      ok={ok}
      rows={
        <table className="mn-spaces">
          <thead>
            <tr>
              <th>Space</th>
              <th>Normal day</th>
              <th>Busiest day</th>
              <th>This month</th>
              <th>A day</th>
              <th>A month</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                <b>Every space</b>
              </th>
              {use({ normal: '', busiest: '', month: '' })}
              {boxes('*', 'Every space', 'No limit', 'No limit')}
            </tr>
            {t.lines.map((l) => (
              <tr key={l.slug}>
                <th scope="row">{l.name}</th>
                {use(l)}
                {boxes(l.slug, l.name, usual(every.day), usual(every.month))}
              </tr>
            ))}
            {t.none ? (
              <tr>
                <th scope="row">
                  In no space
                  <small>Only the company limit covers it.</small>
                </th>
                {use(t.none)}
                <td />
                <td />
              </tr>
            ) : null}
          </tbody>
        </table>
      }
    />
  );
}

function PeopleEdit({ m, close }: { readonly m: LimitsModel; readonly close: () => void }) {
  const { own, set, add } = useOwn(m.people.map((p) => ({ id: p.id, name: p.name, line: `$${p.amount.toLocaleString('en-US')} a month`, a: String(p.amount), b: '', blocked: false, state: 'same' as const })));
  const { busy, save } = useSave();
  const ok = (): void => {
    const people = own.filter((o) => o.id && o.state !== 'same').map((o) => ({ person: o.id, amount: o.state === 'gone' ? null : amount(o.a), currency: 'USD' }));
    void save(people.length ? [['PUT', '/api/v1/admin/limits', { people }]] : []);
  };
  return (
    <Shell name="Agent spend, each person" cancel={close} busy={busy} ok={ok} add={add} rows={<OwnList own={own} set={set} everyone={m.everyone} fields={(o, i) => <Money label="A month" value={o.a} set={(a) => set(i, { a })} none="No limit" />} />} />
  );
}

function AiPersonEdit({ m, close }: { readonly m: LimitsModel; readonly close: () => void }) {
  const [day, setDay] = useState(text(m.ai.dailyUsd));
  const [month, setMonth] = useState(text(m.ai.monthlyUsd));
  const { own, set, add } = useOwn(m.ai.own.map((o) => ({ id: o.id, name: o.name, line: o.line, a: text(o.dailyUsd), b: text(o.monthlyUsd), blocked: o.blocked, state: 'same' as const })));
  const { busy, save } = useSave();
  const ok = (): void => {
    const calls: Call[] = [];
    if (amount(day) !== m.ai.dailyUsd || amount(month) !== m.ai.monthlyUsd) calls.push(['PUT', '/api/v1/admin/ai-limits', { dailyUsd: amount(day), monthlyUsd: amount(month), orgMonthlyUsd: m.ai.orgMonthlyUsd }]);
    for (const o of own) {
      const url = `/api/v1/admin/ai-limits/users/${encodeURIComponent(o.id)}`;
      if (!o.id || o.state === 'same') continue;
      if (o.state === 'gone') calls.push(['DELETE', url]);
      else calls.push(['PUT', url, { dailyUsd: amount(o.a), monthlyUsd: amount(o.b), blocked: o.blocked }]);
    }
    void save(calls);
  };
  const fields = (o: Own, i: number): ReactNode => (
    <>
      <Money label="A day" value={o.a} set={(a) => set(i, { a })} none="Usual" />
      <Money label="A month" value={o.b} set={(b) => set(i, { b })} none="Usual" />
      <label className="mn-check">
        <input type="checkbox" checked={o.blocked} onChange={(e) => set(i, { blocked: e.target.checked })} />
        Blocked
      </label>
    </>
  );
  return (
    <Shell name="Hub AI, each person" cancel={close} busy={busy} ok={ok} add={add} rows={<OwnList own={own} set={set} everyone={m.everyone} fields={fields} />}>
      <Money label="Each person, a day" value={day} set={setDay} none="No limit" />
      <Money label="Each person, a month" value={month} set={setMonth} none="No limit" />
    </Shell>
  );
}

function AiOrgEdit({ m, close }: { readonly m: LimitsModel; readonly close: () => void }) {
  const [v, setV] = useState(text(m.ai.orgMonthlyUsd));
  const { busy, save } = useSave();
  return (
    <Shell name="Hub AI, whole company" cancel={close} busy={busy} ok={() => void save([['PUT', '/api/v1/admin/ai-limits', { dailyUsd: m.ai.dailyUsd, monthlyUsd: m.ai.monthlyUsd, orgMonthlyUsd: amount(v) }]])}>
      <Money label="Everyone, a month" value={v} set={setV} none="No limit" />
    </Shell>
  );
}

/** Builders at once is the root scope's `builders` in the steering, saved as the whole steering with that one number changed. */
function BuildersEdit({ m, close }: { readonly m: LimitsModel; readonly close: () => void }) {
  const b = m.builders!;
  const [v, setV] = useState(text(b.value));
  const { busy, save } = useSave();
  const ok = async (): Promise<void> => {
    const now = await send<{ steering: { scopes?: Record<string, Record<string, unknown>> } }>('GET', '/api/v1/steering');
    const scopes = { ...(now.steering.scopes ?? {}) };
    const rules = { ...(scopes[b.scope] ?? {}) };
    const n = amount(v);
    if (n === null) delete rules['builders'];
    else rules['builders'] = n;
    scopes[b.scope] = rules;
    await save([['PUT', '/api/v1/steering', { text: JSON.stringify({ ...now.steering, scopes }) }]]);
  };
  return (
    <Shell name="Builders at once" cancel={close} busy={busy} ok={() => void ok()}>
      <label>
        At once
        <input className="field" type="number" min={1} max={1000} step={1} value={v} placeholder="No limit" onChange={(e) => setV(e.target.value)} />
      </label>
    </Shell>
  );
}

const EDITORS: Record<LimitId, (p: { readonly m: LimitsModel; readonly close: () => void }) => ReactNode> = {
  house: HouseEdit,
  spaces: SpacesEdit,
  people: PeopleEdit,
  'ai-person': AiPersonEdit,
  'ai-org': AiOrgEdit,
  builders: BuildersEdit,
};

function Limit({ r, m, open, setOpen }: { readonly r: LimitRow; readonly m: LimitsModel; readonly open: boolean; readonly setOpen: (id: LimitId | null) => void }) {
  const Edit = EDITORS[r.id];
  return (
    <li>
      <div className="mn-ltop">
        <span className="mn-lname">{r.name}</span>
        <span className={`mn-lval${r.warn ? ' warn' : ''}`}>{r.value}</span>
        {open ? null : (
          <button className="link" type="button" onClick={() => setOpen(r.id)}>
            {r.act}
          </button>
        )}
      </div>
      <p className="mn-lsub">{r.sub}</p>
      {open ? <Edit m={m} close={() => setOpen(null)} /> : null}
    </li>
  );
}

export function MoneyLimits({ m }: { readonly m: LimitsModel }) {
  const [open, setOpen] = useState<LimitId | null>(null);
  return (
    <ul className="mn-limits">
      {m.rows.map((r) => (
        <Limit key={r.id} r={r} m={m} open={open === r.id} setOpen={setOpen} />
      ))}
    </ul>
  );
}
