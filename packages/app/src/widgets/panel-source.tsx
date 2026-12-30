/**
 * The builder's first step (VAN-5072): where a panel's rows come from. Each
 * source asks only what it needs, from lists the hub reads as the person
 * building it: blueprints, a blueprint's fields, the resources a search
 * finds, datasets, saved queries, and the hub's own numbers. A trend may
 * read a choice at the top of the dashboard in place of resources picked
 * here, so a reader changes what it charts.
 */
import { useEffect, useState } from 'react';
import type { DashboardVar } from '../../../hub/src/dashboards/range.ts';
import type { Choice, ChoiceList } from '../../../hub/src/widgets/panel/choices.ts';
import { type PanelSource } from '../../../hub/src/widgets/panel/spec.ts';
import { SPEND_WHAT, SPEND_WORD, sourceKind, type SourceKind, type SpendWhat } from '../../../hub/src/widgets/panel/names.ts';
import { SOURCE_WORD } from '../../../hub/src/widgets/panel/words.ts';
import { get } from '../lib/api.ts';

const KINDS: readonly SourceKind[] = ['items', 'list', 'trend', 'query', 'dataset', 'report', 'vantage', 'spend', 'ask', 'note'];

/** One list the builder offers, read again when what it asks changes; a string when it did not load. */
export function useChoices(list: ChoiceList, ask: Readonly<Record<string, string>> = {}, skip = false): readonly Choice[] | string | undefined {
  const [got, setGot] = useState<readonly Choice[] | string | undefined>(undefined);
  const q = new URLSearchParams(ask).toString();
  useEffect(() => {
    if (skip) return;
    setGot(undefined);
    const stop = new AbortController();
    get<{ choices: Choice[] }>(`/api/v1/dashboards/panel/choices/${list}${q ? `?${q}` : ''}`, stop.signal)
      .then((r) => setGot(r.choices))
      .catch((e: Error) => stop.signal.aborted || setGot(e.message || 'That list did not load.'));
    return () => stop.abort();
  }, [list, q, skip]);
  return got;
}

/** A select over one list, with its state said in place while it loads or when it is empty. */
function Pick({ label, list, value, set, none, blank }: { readonly label: string; readonly list: readonly Choice[] | string | undefined; readonly value: string; readonly set: (v: string) => void; readonly none: string; readonly blank?: string }) {
  return (
    <label className="pb-f">
      {label}
      {typeof list === 'string' ? (
        <span className="f-error">{list}</span>
      ) : !list ? (
        <span className="pb-wait">Loading</span>
      ) : list.length ? (
        <select className="field" value={value} onChange={(e) => set(e.target.value)}>
          {blank !== undefined || !value ? <option value="">{blank ?? 'Pick one'}</option> : null}
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
              {c.hint ? ` (${c.hint})` : ''}
            </option>
          ))}
        </select>
      ) : (
        <span className="f-error">{none}</span>
      )}
    </label>
  );
}

/** Resources of one blueprint found by their words, each a box to tick. */
function Resources({ blueprint, picked, set }: { readonly blueprint: string; readonly picked: readonly string[]; readonly set: (keys: readonly string[]) => void }) {
  const [words, setWords] = useState('');
  const found = useChoices('entities', { blueprint, ...(words ? { q: words } : {}) }, !blueprint);
  const toggle = (k: string): void => set(picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k]);
  return (
    <div className="pb-f">
      <span>Resources, each a series</span>
      <input className="field" type="search" placeholder="Find by name" value={words} onChange={(e) => setWords(e.target.value)} />
      <ul className="pb-checks">
        {picked
          .filter((k) => !Array.isArray(found) || !found.some((c) => c.id === k))
          .map((k) => (
            <li key={k}>
              <label>
                <input type="checkbox" checked onChange={() => toggle(k)} />
                {k}
              </label>
            </li>
          ))}
        {Array.isArray(found)
          ? found.map((c) => (
              <li key={c.id}>
                <label>
                  <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} />
                  {c.title}
                </label>
              </li>
            ))
          : null}
      </ul>
    </div>
  );
}

function ListSource({ s, set }: { readonly s: Extract<PanelSource, { list: unknown }>['list']; readonly set: (s: PanelSource) => void }) {
  const blueprints = useChoices('blueprints');
  const first = s.blueprints[0] ?? '';
  const fields = useChoices('fields', { blueprint: first }, !first);
  const sort = s.sort?.[0];
  const put = (next: Partial<typeof s>): void => set({ list: { ...s, ...next } });
  const toggleField = (id: string): void => {
    const now = s.fields ?? [];
    const fieldsNext = now.includes(id) ? now.filter((f) => f !== id) : [...now, id];
    const { fields: _drop, ...rest } = s;
    set({ list: fieldsNext.length ? { ...rest, fields: fieldsNext } : rest });
  };
  return (
    <>
      <Pick label="Blueprint" list={blueprints} value={first} set={(b) => put({ blueprints: [b, ...s.blueprints.slice(1).filter((x) => x !== b)] })} none="Orrery shows you no blueprints." />
      {Array.isArray(blueprints) && first ? (
        <label className="pb-f">
          And from
          <select className="field" multiple value={s.blueprints.slice(1)} onChange={(e) => put({ blueprints: [first, ...[...e.target.selectedOptions].map((o) => o.value)].slice(0, 8) })}>
            {blueprints.filter((b) => b.id !== first).map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="pb-row">
        <Pick label="Sorted by" list={fields} value={sort?.field ?? ''} blank="As Orrery keeps it" set={(f) => put({ sort: f ? [{ field: f, ...(sort?.desc ? { desc: true } : {}) }] : [] })} none="No fields." />
        {sort ? (
          <label className="pb-f pb-inline">
            <input type="checkbox" checked={sort.desc === true} onChange={(e) => put({ sort: [{ field: sort.field, ...(e.target.checked ? { desc: true } : {}) }] })} />
            High to low
          </label>
        ) : null}
      </div>
      <label className="pb-f">
        Words to find
        <input className="field" value={s.search ?? ''} onChange={(e) => put({ search: e.target.value })} placeholder="Every row" />
      </label>
      {Array.isArray(fields) && fields.some((f) => f.hint === 'datetime' || f.hint === 'date') ? (
        <Pick label="Read over the range by" list={fields.filter((f) => f.hint === 'datetime' || f.hint === 'date')} value={s.over ?? ''} blank="Every row, whenever" set={(o) => {
          const { over: _drop, ...rest } = s;
          set({ list: o ? { ...rest, over: o } : rest });
        }} none="" />
      ) : null}
      {Array.isArray(fields) ? (
        <div className="pb-f">
          <span>Columns, after its title (its first fields when none)</span>
          <ul className="pb-checks pb-cols">
            {fields.map((f) => (
              <li key={f.id}>
                <label>
                  <input type="checkbox" checked={s.fields?.includes(f.id) ?? false} onChange={() => toggleField(f.id)} />
                  {f.title}
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

function TrendSource({ s, set, vars }: { readonly s: Extract<PanelSource, { trend: unknown }>['trend']; readonly set: (s: PanelSource) => void; readonly vars: readonly DashboardVar[] }) {
  const blueprints = useChoices('blueprints');
  const fields = useChoices('fields', { blueprint: s.blueprint, type: 'trend' }, !s.blueprint);
  const mine = vars.filter((v) => v.blueprint === s.blueprint);
  const byChoice = s.pick.length === 1 && s.pick[0]!.startsWith('$') ? s.pick[0]!.slice(1) : undefined;
  const put = (next: Partial<typeof s>): void => set({ trend: { ...s, ...next } });
  return (
    <>
      <Pick label="Blueprint" list={blueprints} value={s.blueprint} set={(b) => put({ blueprint: b, field: '', pick: [] })} none="Orrery shows you no blueprints." />
      {s.blueprint ? <Pick label="Trend field" list={fields} value={s.field} set={(f) => put({ field: f })} none="This blueprint has no trend field." /> : null}
      {s.blueprint && mine.length ? (
        <label className="pb-f">
          What it charts
          <select className="field" value={byChoice ?? ''} onChange={(e) => put({ pick: e.target.value ? [`$${e.target.value}`] : [] })}>
            <option value="">The resources picked here</option>
            {mine.map((v) => (
              <option key={v.id} value={v.id}>
                What the reader picks in {v.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {s.blueprint && !byChoice ? <Resources blueprint={s.blueprint} picked={s.pick} set={(pick) => put({ pick: pick.slice(0, 24) })} /> : null}
    </>
  );
}

/** A query written here, as JSON Orrery takes; it stays as typed until it reads as JSON. */
function AskSource({ s, set }: { readonly s: Record<string, unknown>; readonly set: (s: PanelSource) => void }) {
  const [text, setText] = useState(() => JSON.stringify(s, null, 2));
  const [bad, setBad] = useState<string | undefined>(undefined);
  const take = (t: string): void => {
    setText(t);
    try {
      const v: unknown = JSON.parse(t);
      if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('a query is one object, such as { "sources": [...], "columns": [...] }');
      setBad(undefined);
      set({ ask: v as Record<string, unknown> });
    } catch (e) {
      setBad((e as Error).message);
    }
  };
  return (
    <label className="pb-f">
      Orrery query, as JSON
      <textarea className="field pb-code" rows={10} value={text} onChange={(e) => take(e.target.value)} spellCheck={false} />
      {bad ? <span className="f-error">{bad}</span> : null}
    </label>
  );
}

/** A source of each kind as it starts, before anything is picked. */
const START: Readonly<Record<SourceKind, PanelSource>> = {
  list: { list: { blueprints: [] } },
  trend: { trend: { blueprint: '', field: '', pick: [] } },
  query: { query: '' },
  dataset: { dataset: '' },
  vantage: { vantage: 'agent-runs' },
  spend: { spend: { scope: '', what: 'month' } },
  ask: { ask: { sources: [{ blueprint: '', clauses: [] }], columns: ['title'] } },
  note: { note: '' },
  items: { items: { query: '' } },
  report: { report: { key: '', section: '' } },
};

/** The item query, and the columns its rows show. */
function ItemsSource({ s, set }: { readonly s: Extract<PanelSource, { items: unknown }>['items']; readonly set: (s: PanelSource) => void }) {
  const fields = (s.fields ?? []).join(', ');
  return (
    <>
      <label className="pb-f">
        Item query, as the Work tab reads it
        <input className="field pb-code" value={s.query} placeholder="kind: bug open: yes" onChange={(e) => set({ items: { ...s, query: e.target.value } })} spellCheck={false} />
      </label>
      <label className="pb-f">
        Columns, by name, comma between
        <input
          className="field pb-code"
          value={fields}
          placeholder="key, title, state, owner, updated"
          onChange={(e) => {
            const picked = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
            const { fields: _f, ...rest } = s;
            set({ items: picked.length ? { ...rest, fields: picked } : rest });
          }}
          spellCheck={false}
        />
      </label>
    </>
  );
}

export function SourceStep({ source, set, vars }: { readonly source: PanelSource | undefined; readonly set: (s: PanelSource) => void; readonly vars: readonly DashboardVar[] }) {
  const kind = source ? sourceKind(source) : undefined;
  const queries = useChoices('queries', {}, kind !== 'query');
  const datasets = useChoices('datasets', {}, kind !== 'dataset');
  const metrics = useChoices('metrics', {}, kind !== 'vantage');
  const scopes = useChoices('scopes', {}, kind !== 'spend');
  const reports = useChoices('reports', {}, kind !== 'report');
  return (
    <div className="pb-step">
      <div className="pb-kinds" role="radiogroup" aria-label="Where its rows come from">
        {KINDS.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={k === kind} className="pb-kind" onClick={() => k !== kind && set(START[k])}>
            <b>{SOURCE_WORD[k].name}</b>
            <span>{SOURCE_WORD[k].says}</span>
          </button>
        ))}
      </div>
      {source && 'list' in source ? <ListSource s={source.list} set={set} /> : null}
      {source && 'trend' in source ? <TrendSource s={source.trend} set={set} vars={vars} /> : null}
      {source && 'query' in source ? <Pick label="Saved query" list={queries} value={source.query} set={(q) => set({ query: q })} none="You have no saved queries in Orrery yet." /> : null}
      {source && 'dataset' in source ? <Pick label="Dataset" list={datasets} value={source.dataset} set={(d) => set({ dataset: d })} none="Orrery publishes no datasets you may read." /> : null}
      {source && 'vantage' in source ? <Pick label="Number" list={metrics} value={source.vantage} set={(m) => set({ vantage: m as typeof source.vantage })} none="" /> : null}
      {source && 'spend' in source ? (
        <>
          <Pick label="Whose spend, with all under it" list={scopes} value={source.spend.scope} set={(scope) => set({ spend: { ...source.spend, scope } })} none="This hub's organization has no departments yet." />
          <label className="pb-f">
            What it shows
            <select className="field" value={source.spend.what} onChange={(e) => set({ spend: { ...source.spend, what: e.target.value as SpendWhat } })}>
              {SPEND_WHAT.map((w) => (
                <option key={w} value={w}>
                  {SPEND_WORD[w]}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : null}
      {source && 'ask' in source ? <AskSource s={source.ask} set={set} /> : null}
      {source && 'items' in source ? <ItemsSource s={source.items} set={set} /> : null}
      {source && 'report' in source ? (
        <>
          <Pick label="Report" list={reports} value={source.report.key} set={(k) => set({ report: { ...source.report, key: k } })} none="Orrery has no report you may read." />
          <label className="pb-f">
            Section, a heading of the report or a block's title
            <input className="field" value={source.report.section} onChange={(e) => set({ report: { ...source.report, section: e.target.value } })} />
          </label>
        </>
      ) : null}
      {source && 'note' in source ? (
        <label className="pb-f">
          Text, in Markdown
          <textarea className="field" rows={8} maxLength={4000} value={source.note} onChange={(e) => set({ note: e.target.value })} />
        </label>
      ) : null}
    </div>
  );
}
