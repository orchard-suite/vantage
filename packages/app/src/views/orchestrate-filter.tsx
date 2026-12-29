/**
 * The filter of Orchestrate's Map (VAN-3180): what is on, as chips that
 * come off with a press, and the picker that adds one from lists with how
 * many each choice would leave. The work list's own is worklist/filter.tsx.
 */
import { useState } from 'react';
import { chipsIn, OPEN, picked, viewNamed } from '../../../hub/src/web/orchestrate-filter.ts';
import { GuideMark } from '../frame/guide-dock.tsx';
import { Icon } from '../kit/icon.tsx';
import { ruleOf } from './orchestrate-model.ts';
import { Drop, Line, Panes, useOz } from './orchestrate-kit.tsx';
import { chipText, choicesOf, FIELD_WORD, fieldsOf, MAP_FIELDS, toggled, type Field } from './worklist/fields.ts';

/** A list this long brings a box to find one. */
const FIND_FROM = 8;

/** Sets the query in force, keeping a view's own rule beside it. */
function useQuerySet(): (query: string) => void {
  const { v, go } = useOz();
  return (query) => go({ view: ruleOf(v.view), query: query === OPEN || !query.trim() ? undefined : query });
}

/** The chips and the button that adds one. The map is always of open work, so it does not say so. */
export function Filters() {
  const { p, v, go, today } = useOz();
  const set = useQuerySet();
  const rule = ruleOf(v.view) ? viewNamed(v.view)! : undefined;
  const chips = chipsIn(v.query).filter((c) => !(c.field === 'state' && c.value === 'open'));
  return (
    <>
      {rule ? (
        <span className="fchip">
          {rule.name}
          <button type="button" aria-label={`Take off ${rule.name}`} onClick={() => go({ view: undefined })}>
            <Icon name="close" size={11} />
          </button>
        </span>
      ) : null}
      {chips.map((c) => {
        const text = chipText(p, c, today);
        return (
          <span className="fchip" key={`${c.field}:${c.value}`}>
            {text}
            <button type="button" aria-label={`Take off ${text}`} onClick={() => set(c.rest)}>
              <Icon name="close" size={11} />
            </button>
          </span>
        );
      })}
      <Drop label="Filter" icon="plus" className="btn s" chevron={false} wide>
        {() => <Picks />}
      </Drop>
      <GuideMark at="work-list#filters" />
    </>
  );
}

function Picks() {
  const { p, v, today } = useOz();
  const set = useQuerySet();
  const fields = fieldsOf(p, MAP_FIELDS);
  const [at, setAt] = useState<Field>(fields[0]!);
  const [find, setFind] = useState('');
  // Each choice is counted over every row, so a list waits for them.
  const all = p.work?.rest ? [] : choicesOf(p, at, { on: v.query, rest: at === 'start' ? picked(v.query, 'state', ['open']) : picked(v.query, at, []), rule: ruleOf(v.view) }, today);
  const words = find.trim().toLowerCase();
  const shown = words ? all.filter((c) => c.text.toLowerCase().includes(words)) : all;
  return (
    <Panes
      fields={fields}
      at={at}
      set={(f) => {
        setAt(f);
        setFind('');
      }}
      word={(f) => FIELD_WORD[f]}
    >
      {all.length >= FIND_FROM ? <input className="oz-find" type="search" placeholder={`Find ${FIELD_WORD[at].toLowerCase()}`} aria-label={`Find ${FIELD_WORD[at].toLowerCase()}`} value={find} onChange={(e) => setFind(e.target.value)} /> : null}
      <div className="oz-list">
        {shown.map((c) => (
          <Line key={c.value} text={c.text} n={c.n} on={c.on} tick onPick={() => set(toggled(v.query, at, c))} />
        ))}
        {shown.length ? null : p.work?.rest ? <p className="none">Reading the work…</p> : <p className="none">{all.length ? 'Nothing matches.' : `Nothing here has a ${FIELD_WORD[at].toLowerCase()}.`}</p>}
      </div>
    </Panes>
  );
}
