/**
 * The budgets of the Health room (VAN-3107), in their fold: each kind's
 * budgets to read and change, and a row to add one, saved together. A
 * kind that only warns takes one number.
 */
import { useState } from 'react';
import type { AdminLoadModel, BudgetLine } from '../../../hub/src/web/admin-load.ts';
import { useCall } from '../kit/settings.tsx';
import { cols } from '../kit/admin.tsx';

/** A budget row as the form holds it: a new row names itself. */
type Draft = { readonly key: string; readonly name: string; readonly warn: string; readonly limit: string };
const draftOf = (kind: string, r: BudgetLine): Draft => ({ key: `${kind}:${r.name}`, name: r.name, warn: r.warn === null ? '' : String(r.warn), limit: r.limit === null ? '' : String(r.limit) });

export function Budgets({ b }: { readonly b: AdminLoadModel['budgets'] }) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, readonly Draft[]>>>(() => Object.fromEntries(b.kinds.map((k) => [k.kind, [...k.rows.map((r) => draftOf(k.kind, r)), { key: `${k.kind}:+`, name: '', warn: '', limit: '' }]])));
  const { busy, call } = useCall();
  const set = (kind: string, key: string, change: Partial<Draft>): void => setDrafts((d) => ({ ...d, [kind]: (d[kind] ?? []).map((x) => (x.key === key ? { ...x, ...change } : x)) }));
  const save = (): void => {
    const out: Record<string, Record<string, { warn?: number; limit?: number }>> = {};
    for (const k of b.kinds) {
      out[k.kind] = {};
      for (const d of drafts[k.kind] ?? []) {
        const name = d.name.trim();
        if (!name || (d.warn === '' && d.limit === '')) continue;
        out[k.kind]![name] = { ...(d.warn !== '' ? { warn: Number(d.warn) } : {}), ...(d.limit !== '' ? { limit: Number(d.limit) } : {}) };
      }
    }
    void call('PUT', '/api/v1/admin/load/budgets', out);
  };
  return (
    <div className="ld-in">
      <p className="st-note">Past its warning, a budget turns its check red. At its limit the hub refuses more until the hour turns, and says when to try again. A person in the browser is never refused. Empty its numbers to remove one.</p>
      {b.kinds.map((k) => {
        const rows = new Map(k.rows.map((r) => [`${k.kind}:${r.name}`, r]));
        return (
          <div key={k.kind} className="ld-bk">
            <h3>
              {k.title}
              <small>{k.what}</small>
            </h3>
            <div className="st-tbl" style={cols(k.warnOnly ? 'minmax(0,1.6fr) 140px' : 'minmax(0,1.6fr) 140px 140px')}>
              <div className="st-tr h">
                <span>Name</span>
                <span>Warn at</span>
                {k.warnOnly ? null : <span>Refuse at</span>}
              </div>
              {(drafts[k.kind] ?? []).map((d) => {
                const r = rows.get(d.key);
                const num = (field: 'warn' | 'limit', label: string) => (
                  <input className="field" type="number" min={1} step={1} value={d[field]} placeholder="None" aria-label={r ? `${label} for ${r.name}` : label} onChange={(e) => set(k.kind, d.key, { [field]: e.target.value })} />
                );
                return (
                  <div key={d.key} className={`st-tr${r ? '' : ' ld-new'}`}>
                    <div className="st-td">
                      {r ? (
                        <span className="st-who">
                          <b>{r.label}</b>
                          <small>
                            {r.used}
                            {r.state ? (
                              <>
                                {' '}
                                <span className="st-over">{r.state}</span>
                              </>
                            ) : null}
                          </small>
                        </span>
                      ) : (
                        <input className="field" list={`ld-names-${k.kind}`} placeholder={k.placeholder} aria-label="New budget's name" value={d.name} onChange={(e) => set(k.kind, d.key, { name: e.target.value })} />
                      )}
                    </div>
                    <div className="st-td" data-l="Warn at">
                      {num('warn', 'Warn at')}
                    </div>
                    {k.warnOnly ? null : (
                      <div className="st-td" data-l="Refuse at">
                        {num('limit', 'Refuse at')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <datalist id={`ld-names-${k.kind}`}>
              {k.names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>
        );
      })}
      <p>
        <button className="btn primary sm" type="button" disabled={busy} onClick={save}>
          Save the budgets
        </button>
      </p>
    </div>
  );
}
