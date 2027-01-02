/**
 * The groups of people who ask a space for work, in its settings (VAN-3155):
 * one row for each, highest first, with who is in it and what a request
 * from it needs. An asker is in the first group that names them, else the
 * last. The space's owner and Platform admins edit one group at a time in
 * place, and each save sends the whole list.
 */
import { useState } from 'react';
import type { LaneList } from '@vantage/model';
import { listText } from '../../../hub/src/tracking/list-words.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { spaceApi } from '../../../hub/src/web/space-words.ts';
import { Segmented } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { CallButton, Note, Row, Sec, useCall } from '../kit/settings.tsx';
import { ListFields, listOf, NO_LIST } from './space-lane-list.tsx';

type Lanes = NonNullable<ViewOf<'space-settings'>['lanes']>;
type Lane = Lanes['list'][number];
type Gate = Lane['gate'];

/** The groups a space names by a word, as a person reads them. */
const WORDS = [
  { ref: 'writers', label: 'The owner and everyone who can edit' },
  { ref: 'managers', label: "The owner's managers" },
  { ref: 'stakeholders', label: 'Stakeholders' },
  { ref: 'filers', label: 'Everyone who can file requests' },
  { ref: 'org', label: 'Everyone in the organization' },
] as const;
const wordOf = (ref: string): string | undefined => WORDS.find((w) => w.ref === ref)?.label;

const PLAN = { agent: 'The agent', person: 'A person' } as const;
const CHECK = { proof: 'Proof', agent: 'A second agent', person: 'A person' } as const;
const NO_MORE = 'As this space says';

const low = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

const hours = (n: number): string => `${n} working ${n === 1 ? 'hour' : 'hours'}`;

/** What the group is promised, in one sentence; nothing where it is promised nothing. */
function promised(t: Lane['targets']): string[] {
  const parts = [...(t?.answer !== undefined ? [`a first answer in ${hours(t.answer)}`] : []), ...(t?.resolve !== undefined ? [`a resolve in ${hours(t.resolve)}`] : [])];
  return parts.length ? [`Promised ${parts.join(' and ')}.`] : [];
}

/** One group as its row says it: who is in it, what its requests need, then what it is promised. */
function said(l: Lane, person = false): string {
  // A person or a team is said by name; the hub's own words read on in one sentence.
  const names = [...l.holders.map((h) => (person ? undefined : wordOf(h.ref)) ?? h.name), ...(l.catalog ? [`${listText(l.catalog)}, who write by mail`] : []), ...(l.rest ? ['Everyone else'] : [])];
  const who = names.map((n, i) => (i && !l.holders.some((h) => h.name === n) ? low(n) : n)).join(', ');
  return [
    `${who ? who.charAt(0).toUpperCase() + who.slice(1) : 'Nobody now'}.`,
    l.gate.weigh ? 'Each request is checked against the program before anyone accepts it.' : 'A request goes straight to a yes or a no.',
    ...(l.gate.plan ? [`Design approved by ${low(PLAN[l.gate.plan])}.`] : []),
    ...(l.gate.check ? [`Built work checked by ${low(CHECK[l.gate.check])}.`] : []),
    ...promised(l.targets),
  ].join(' ');
}

/** The list as the hub takes it. */
const sent = (list: readonly Lane[]) => list.map((l) => ({ name: l.name, holders: l.holders.map((h) => h.ref), ...(l.catalog ? { catalog: l.catalog } : {}), gate: l.gate, ...(l.targets ? { targets: l.targets } : {}) }));

const EMPTY: Lane = { name: '', holders: [], gate: { weigh: true } };

/** One group's fields, open in place of its row. */
function Edit({ lane, lists, first, last, only, busy, save, close, up, remove }: { readonly lane: Lane; /** Whether a list in the catalog may hold it. */ readonly lists: boolean; readonly first: boolean; readonly last: boolean; readonly only: boolean; readonly busy: boolean; readonly save: (l: Lane) => void; readonly close: () => void; readonly up?: () => void; readonly remove?: () => void }) {
  const [name, setName] = useState(lane.name);
  const [groups, setGroups] = useState<readonly string[]>(lane.holders.map((h) => h.ref).filter((r) => wordOf(r)));
  const [people, setPeople] = useState(lane.holders.map((h) => h.ref).filter((r) => !wordOf(r)).join(', '));
  const [list, setList] = useState<LaneList | undefined>(lane.catalog);
  const [gate, setGate] = useState<Gate>(lane.gate);
  const [answer, setAnswer] = useState(String(lane.targets?.answer ?? ''));
  const [resolve, setResolve] = useState(String(lane.targets?.resolve ?? ''));
  const targets = { ...(answer ? { answer: Number(answer) } : {}), ...(resolve ? { resolve: Number(resolve) } : {}) };
  const refs = list ? [] : [...groups, ...people.split(/[\s,;]+/).filter(Boolean)];
  const catalog = list && listOf(list);
  const level = <K extends 'plan' | 'check'>(k: K, v: string): void => {
    const { [k]: _, ...rest } = gate;
    setGate((v ? { ...rest, [k]: v } : rest) as Gate);
  };
  const pick = (k: 'plan' | 'check', words: Readonly<Record<string, string>>, label: string) => (
    <select className="field" aria-label={label} value={gate[k] ?? ''} onChange={(e) => level(k, e.target.value)}>
      <option value="">{NO_MORE}</option>
      {Object.entries(words).map(([v, t]) => (
        <option key={v} value={v}>
          {t}
        </option>
      ))}
    </select>
  );
  const within = (id: string, label: string, small: string, value: string, set: (v: string) => void) => (
    <Row label={<label htmlFor={id}>{label}</label>} small={small}>
      <input className="field" id={id} type="number" min="0" step="any" inputMode="decimal" value={value} placeholder="No promise" onChange={(e) => set(e.target.value)} />
    </Row>
  );
  return (
    <form
      aria-label={lane.name ? `Edit ${lane.name}` : 'Add a group'}
      onSubmit={(e) => {
        e.preventDefault();
        save({ name: name.trim(), holders: refs.map((ref) => ({ ref, name: ref })), ...(catalog ? { catalog } : {}), gate, ...(answer || resolve ? { targets } : {}) });
      }}
    >
      <Row label={<label htmlFor="ln-name">Name</label>} small="What this space calls the group.">
        <input className="field" id="ln-name" value={name} maxLength={40} required autoFocus onChange={(e) => setName(e.target.value)} />
      </Row>
      {(lists && !last) || list ? (
        <Row label="Who is in it">
          <Segmented
            label="Who is in it"
            options={[
              { label: 'People here', value: 'people', pressed: !list },
              { label: 'People outside, on a list', value: 'list', pressed: list !== undefined },
            ]}
            onPick={(v) => setList(v === 'list' ? (list ?? lane.catalog ?? NO_LIST) : undefined)}
          />
        </Row>
      ) : null}
      {list ? (
        <ListFields list={list} set={setList} />
      ) : (
        <>
          <Row label={lists && !last ? 'Which people' : 'Who is in it'}>
            <div className="st-picks" role="group" aria-label="Who is in it">
              {WORDS.map((w) => (
                <label key={w.ref} className="choice">
                  <input type="checkbox" className="check" checked={groups.includes(w.ref)} onChange={(e) => setGroups(e.target.checked ? [...groups, w.ref] : groups.filter((g) => g !== w.ref))} />
                  {w.label}
                </label>
              ))}
            </div>
          </Row>
          <Row label={<label htmlFor="ln-people">People and teams</label>} small={`Emails, or team: and a team's short name, with a comma between.${last ? ' Everyone no other group names is here too.' : ''}`}>
            <input className="field" id="ln-people" value={people} placeholder="user@example.com, team:checkout" autoComplete="off" onChange={(e) => setPeople(e.target.value)} />
          </Row>
        </>
      )}
      <Row label="Check each request first" small="An agent or a person reads it against what the program wrote down. Nobody can accept it until then.">
        <Segmented
          label="Check each request first"
          options={[
            { label: 'No', value: 'no', pressed: !gate.weigh },
            { label: 'Yes', value: 'yes', pressed: gate.weigh },
          ]}
          onPick={(v) => setGate({ ...gate, weigh: v === 'yes' })}
        />
      </Row>
      <Row label="Design approved by" small="For work that came from this group. The stricter of this and the space's own setting holds.">
        {pick('plan', PLAN, 'Design approved by')}
      </Row>
      <Row label="Built work checked by" small="For work that came from this group. The stricter of this and the space's own setting holds.">
        {pick('check', CHECK, 'Built work checked by')}
      </Row>
      {within('ln-answer', 'First answer within', "Working hours until a person here answers. The team is told when a quarter is left, and when it is late.", answer, setAnswer)}
      {within('ln-resolve', 'Resolved within', 'Working hours until a question or a problem is closed. A change shows when its work is expected instead.', resolve, setResolve)}
      <Row label="">
        {up && !first ? (
          <button className="btn sm" type="button" disabled={busy} onClick={up}>
            Move up
          </button>
        ) : null}
        {remove && !only ? (
          <button className="btn sm danger" type="button" disabled={busy} onClick={remove}>
            Remove
          </button>
        ) : null}
        <button className="btn sm" type="button" onClick={close}>
          Cancel
        </button>
        <button className="btn sm primary" type="submit" disabled={busy || !name.trim() || (list ? !catalog : !last && !refs.length)}>
          Save
        </button>
      </Row>
    </form>
  );
}

export function LanesSec({ slug, l: m }: { readonly slug: string; readonly l: Lanes }) {
  const [open, setOpen] = useState<number | 'new' | null>(null);
  const { busy, call } = useCall();
  const list = m.list;
  const put = (next: readonly Lane[]): void => void call('PATCH', spaceApi(slug), { settings: { lanes: sent(next) } }).then((ok) => ok && setOpen(null));
  const swap = (i: number): readonly Lane[] => list.map((x, k) => (k === i - 1 ? list[i]! : k === i ? list[i - 1]! : x));
  const close = (): void => setOpen(null);
  const row = (x: Lane, i: number) =>
    open === i ? (
      <Edit key={x.name} lane={x} lists={m.lists === true} first={i === 0 || (!x.holders.length && !x.catalog)} last={i === list.length - 1} only={list.length === 1} busy={busy} close={close} save={(n) => put(list.map((y, k) => (k === i ? n : y)))} up={() => put(swap(i))} remove={() => put(list.filter((_, k) => k !== i))} />
    ) : (
      <Row key={x.name} label={x.name} small={m.person ? `${said(x, true)} They read where their own request is, and nothing else here.` : said(x)}>
        {x.gate.weigh ? <span className="pill">Checked first</span> : null}
        {m.owner ? (
          <button className="btn sm" type="button" aria-label={`Edit ${x.name}`} onClick={() => setOpen(i)}>
            Edit
          </button>
        ) : null}
      </Row>
    );
  const add = m.owner ? (
    <>
      {m.own ? <CallButton label="Use the standard groups" method="PATCH" url={spaceApi(slug)} body={{ settings: { lanes: null } }} confirm="Go back to the three groups every space starts with? This space's own groups are removed." /> : null}
      <button className="btn sm" type="button" disabled={open === 'new'} onClick={() => setOpen('new')}>
        <Icon name="plus" size={14} />
        Add a group
      </button>
    </>
  ) : undefined;
  return (
    <Sec id="sp-lanes" title="Who asks" lead={m.person ? 'This space belongs to one person, so one group asks: their manager. A Platform admin may ask too, and nobody else.' : 'Each person who sends a request here is in one group: the first one that names them, or else the last.'} {...(add ? { act: add } : {})}>
      {list.slice(0, -1).map(row)}
      {open === 'new' ? <Edit lane={EMPTY} lists={m.lists === true} first last={false} only busy={busy} close={close} save={(n) => put([...list.slice(0, -1), n, ...list.slice(-1)])} /> : null}
      {list.slice(-1).map((x) => row(x, list.length - 1))}
      {m.person ? null : (
        <Row label="Playbook" small="One answer there sets the same times for every group here.">
          <a className="btn sm" href={`/playbook/${encodeURIComponent(slug)}`}>
            Open the Playbook
          </a>
        </Row>
      )}
      {m.owner || m.person ? null : <Note>Only the owner and Platform admins change this.</Note>}
    </Sec>
  );
}
