/**
 * A group of askers held by a list in the catalog (VAN-3163): the fields
 * that say which list, in the form of a group. The kinds, a kind's fields,
 * and the actions are picked from what the catalog shows the one who edits;
 * the relation to the contacts is typed, and the save checks it there.
 */
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LaneList } from '@vantage/model';
import { OP_WORDS } from '../../../hub/src/tracking/list-words.ts';
import { Icon } from '../kit/icon.tsx';
import { Row } from '../kit/settings.tsx';
import { get } from '../lib/api.ts';
import { useChoices } from '../widgets/panel-source.tsx';

type Clause = NonNullable<LaneList['filter']>[number];
type Op = Clause['op'];

/** The most conditions a list takes. */
const CLAUSES_MOST = 5;
const NEW: Clause = { field: '', op: 'eq', value: '' };

export const NO_LIST: LaneList = { kind: '', contacts: '', address: 'email', add: '' };

/** The list as the hub takes it, once every field it needs is filled. */
export function listOf(l: LaneList): LaneList | undefined {
  const filter = (l.filter ?? []).map((c) => ({ ...c, field: c.field.trim(), value: c.op === 'exists' ? '' : c.value.trim() })).filter((c) => c.field);
  const out = { kind: l.kind.trim(), contacts: l.contacts.trim(), address: l.address.trim(), add: l.add.trim() };
  return Object.values(out).every(Boolean) && filter.every((c) => c.op === 'exists' || c.value) ? { ...out, ...(filter.length ? { filter } : {}) } : undefined;
}

/** A value picked from what the catalog offers, or typed where it offers nothing. */
function Pick({ id, label, value, offered, set }: { readonly id?: string; readonly label?: string; readonly value: string; readonly offered: ReturnType<typeof useChoices>; readonly set: (v: string) => void }) {
  const name = { ...(id ? { id } : {}), ...(label ? { 'aria-label': label } : {}) };
  if (!Array.isArray(offered) || !offered.length) return <input className="field" {...name} value={value} autoComplete="off" onChange={(e) => set(e.target.value)} />;
  return (
    <select className="field" {...name} value={value} onChange={(e) => set(e.target.value)}>
      {value && offered.some((c) => c.id === value) ? null : <option value={value}>{value || 'Pick one'}</option>}
      {offered.map((c) => (
        <option key={c.id} value={c.id}>
          {c.title}
        </option>
      ))}
    </select>
  );
}

export function ListFields({ list: l, set }: { readonly list: LaneList; readonly set: (l: LaneList) => void }) {
  const kinds = useChoices('blueprints');
  const fields = useChoices('fields', { blueprint: l.kind }, !l.kind);
  const actions = useQuery({ queryKey: ['catalog-actions'], queryFn: ({ signal }) => get<{ choices: readonly { readonly id: string; readonly title: string }[] }>('/api/v1/dashboards/choices/action', signal), retry: false }).data?.choices;
  const filter = l.filter ?? [];
  const clauses = (next: readonly Clause[]): void => set({ ...l, filter: [...next] });
  const clause = (i: number, c: Partial<Clause>): void => clauses(filter.map((x, k) => (k === i ? { ...x, ...c } : x)));
  const line = (c: Clause, i: number): ReactNode => (
    <div className="st-if" key={i}>
      <Pick label="Field" value={c.field} offered={fields} set={(field) => clause(i, { field })} />
      <select className="field" aria-label="How it compares" value={c.op} onChange={(e) => clause(i, { op: e.target.value as Op })}>
        {Object.entries(OP_WORDS).map(([op, word]) => (
          <option key={op} value={op}>
            {word}
          </option>
        ))}
      </select>
      {c.op === 'exists' ? <span /> : <input className="field" aria-label="Value" value={c.value} maxLength={200} autoComplete="off" onChange={(e) => clause(i, { value: e.target.value })} />}
      <button className="ib" type="button" aria-label="Remove this condition" onClick={() => clauses(filter.filter((_, k) => k !== i))}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
  return (
    <>
      <Row label={<label htmlFor="ln-kind">What the list holds</label>} small="Each request shows which one its sender belongs to.">
        <Pick id="ln-kind" value={l.kind} offered={kinds} set={(kind) => set({ ...l, kind, filter: [] })} />
      </Row>
      <Row label="Only where" small="Leave it empty to take every one.">
        {filter.map(line)}
        {filter.length < CLAUSES_MOST ? (
          <button className="btn sm" type="button" disabled={!l.kind} onClick={() => clauses([...filter, NEW])}>
            <Icon name="plus" size={14} />
            Add a condition
          </button>
        ) : null}
      </Row>
      <Row label={<label htmlFor="ln-contacts">Its contacts</label>} small="The relation in the catalog that leads to them. A dot goes one step further.">
        <input className="field" id="ln-contacts" value={l.contacts} placeholder="contacts" autoComplete="off" required onChange={(e) => set({ ...l, contacts: e.target.value })} />
      </Row>
      <Row label={<label htmlFor="ln-address">Their email field</label>} small="The field of a contact that holds the address they write from.">
        <input className="field" id="ln-address" value={l.address} autoComplete="off" required onChange={(e) => set({ ...l, address: e.target.value })} />
      </Row>
      <Row label={<label htmlFor="ln-add">Adds a contact</label>} small="The action in the catalog that runs when your team says who a new sender is.">
        <Pick id="ln-add" value={l.add} offered={actions} set={(add) => set({ ...l, add })} />
      </Row>
    </>
  );
}
