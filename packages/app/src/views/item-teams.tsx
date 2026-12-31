/**
 * The teams on an item with parts (VAN-3050): a bar for each, filled to
 * what it spent, with a mark at the share it was given, then its open parts
 * and what its pace rests on. A reader who writes the item sets the shares
 * in place, all in one save.
 */
import { useState, type FormEvent } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';

type T = NonNullable<ItemModel['teams']>;

/** The shares as one form: a percent for each team on it, and a pick to add one more. */
function Split({ m, t, close }: { readonly m: ItemModel; readonly t: T; readonly close: () => void }) {
  const w = useWrite();
  const [given, setGiven] = useState<Readonly<Record<string, string>>>(() => Object.fromEntries(t.rows.map((r) => [r.scope, r.share === undefined ? '' : String(r.share)])));
  const names = new Map([...(t.pick ?? []).map((p) => [p.id, p.name] as const), ...t.rows.map((r) => [r.scope, r.name] as const)]);
  const rest = (t.pick ?? []).filter((p) => !(p.id in given));
  const sum = Object.values(given).reduce((n, v) => n + (Number(v) || 0), 0);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const shares = Object.fromEntries(Object.entries(given).flatMap(([k, v]) => (Number(v) > 0 ? [[k, Number(v)]] : [])));
    void w.run('PUT', '/api/v1/items', { item: m.key, shares }).then((ok) => ok && close());
  };
  return (
    <form className="tm-form" onSubmit={submit}>
      {Object.entries(given).map(([scope, v]) => (
        <label key={scope}>
          <span>{names.get(scope) ?? scope}</span>
          <input className="field" type="number" min={0} max={100} step={1} inputMode="numeric" value={v} onChange={(e) => setGiven({ ...given, [scope]: e.target.value })} />%
        </label>
      ))}
      {rest.length ? (
        <select className="field" aria-label="Add a team" value="" onChange={(e) => setGiven({ ...given, [e.target.value]: '' })}>
          <option value="">Add a team</option>
          {rest.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      ) : null}
      <p className={sum > 100 ? 'tm-sum over' : 'tm-sum'} role="status">
        {sum > 100 ? `${sum}% given, ${sum - 100}% too much` : `${sum}% given, ${100 - sum}% left`}
      </p>
      <div className="tm-acts">
        <button className="btn sm primary" disabled={w.busy || sum > 100}>
          Save shares
        </button>
        <button type="button" className="btn sm ghost" onClick={close}>
          Cancel
        </button>
      </div>
      <WriteError text={w.error} />
    </form>
  );
}

export function ItemTeams({ m }: { readonly m: ItemModel }) {
  const [open, setOpen] = useState(false);
  const t = m.teams;
  if (!t) return null;
  const set = t.rows.some((r) => r.share !== undefined);
  const edit = t.pick && !open ? (
    <button type="button" className={t.rows.length ? 'oi-link oi-end' : 'oi-add'} onClick={() => setOpen(true)}>
      {set ? 'Change shares' : t.rows.length ? 'Set shares' : '+ Split it between teams'}
    </button>
  ) : null;
  // With one team on it and no share, splitting it is a quiet line, not a section.
  if (!t.rows.length && !open) return <div className="oi-sec">{edit}</div>;
  return (
    <section className="oi-sec tm" id="teams" data-sprout-panel="Teams" aria-labelledby="teams-h">
      <div className="oi-head">
        <h2 id="teams-h">Teams</h2>
        {t.left ? <span className="oi-n">{t.left}</span> : null}
        {edit}
      </div>
      {open ? <Split m={m} t={t} close={() => setOpen(false)} /> : null}
      <ul className="tm-rows">
        {t.rows.map((r) => (
          <li key={r.scope}>
            <b>{r.name}</b>
            <span className="tm-bar" role="img" aria-label={`${r.name}: ${r.plan}, ${r.used}`}>
              <i className={r.over ? 'over' : undefined} style={{ width: `${r.spent ?? 0}%` }} />
              {r.share !== undefined ? <s style={{ left: `${r.share}%` }} /> : null}
            </span>
            <span className="tm-n">
              <span className={r.over ? 'over' : undefined}>{r.used}</span>
              <span>{r.plan}</span>
            </span>
            {r.pace ? <span className="tm-pace">{r.pace}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
