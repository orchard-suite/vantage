/**
 * The filter of the work list (VAN-5073): a box to search or type a query
 * in, then the fields, and what each holds with how many rows a choice
 * would leave. The words find as they are typed; a query's own clauses
 * take on Enter, and stand as chips from then on.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { parseQuery, queryText, type ParsedQuery } from '../../../../hub/src/tracking/query.ts';
import { withAdded } from '../../../../hub/src/web/orchestrate-filter.ts';
import { ruleOf } from '../orchestrate-model.ts';
import { useOz } from '../orchestrate-kit.tsx';
import { choicesOf, FIELD_WORD, fieldsOf, toggled, type Choice, type Field } from './fields.ts';
import { Opt, useWorkList } from './kit.tsx';
import { addedText, ownQuery, wordsIn } from './model.ts';

/** How long the reader rests before the words they typed are looked for. */
const REST = 250;
/** How long the hand rests on a field before its choices show, so one on its way to a choice opens nothing it crosses. */
const PAUSE = 140;
/** A list longer than this has a box to find one in it. */
const LONG = 14;
const FIND: Readonly<Partial<Record<Field, string>>> = { site: 'Pick a domain or a feature', link: 'Pick a goal', owner: 'A name or an email', holder: 'A name or an email', asker: 'A name or an email', epic: 'Pick an epic', plan: 'Pick a plan', tag: 'Pick a tag' };
const PEOPLE: ReadonlySet<Field> = new Set(['owner', 'holder', 'asker']);

function read(text: string): { readonly q: ParsedQuery } | { readonly why: string } {
  try {
    return { q: parseQuery(text) };
  } catch (e) {
    return { why: e instanceof Error ? e.message : 'This does not read as a query.' };
  }
}

export function Filter({ start }: { readonly start: Field }) {
  const { p, v, today } = useOz();
  const { narrow, shut, phone } = useWorkList();
  const [field, setField] = useState<Field>(start);
  useEffect(() => setField(start), [start]);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A field a person pressed stays: from then on the hand only passes over the others.
  const pressed = useRef(false);
  const leave = (): void => clearTimeout(wait.current);
  useEffect(() => leave, []);
  const over = (f: Field): void => {
    leave();
    if (!phone && !pressed.current) wait.current = setTimeout(() => setField(f), PAUSE);
  };
  const choose = (f: Field): void => {
    leave();
    pressed.current = true;
    setField(f);
  };
  const added = addedText(v);
  const fields = fieldsOf(p);
  const on = (f: Field): number => (added ? choicesOfField(f).filter((c) => c.on).length : 0);
  const own = ownQuery(p, v.view);
  const rule = ruleOf(v.view);
  const choicesOfField = (f: Field): readonly Choice[] => choicesOf(p, f, { on: added, rest: without(own, added, f), rule }, today);
  const choices = useMemo(() => choicesOfField(field), [p, v, field, today]);
  return (
    <>
      <Words key={phone ? 'phone' : 'wide'} />
      <div className="wl-two">
        <div data-pane onMouseLeave={leave}>
          {fields.map((f) => (
            <Opt key={f} text={FIELD_WORD[f]} on={f === field} end={on(f) || ''} onPick={() => choose(f)} onHover={() => over(f)} />
          ))}
        </div>
        <div data-pane key={field}>
          <Held field={field} choices={choices} pick={(c) => narrow(toggled(added, field, c))} set={(value) => (narrow(toggled(added, field, { value, on: false })), shut())} />
        </div>
      </div>
    </>
  );
}

/** The whole query but one field's own clauses, which its counts are read against. */
const without = (own: string, added: string, field: Field): string => {
  const bare = toggled(added, field, { value: '', on: true });
  const parsed = read(bare);
  return 'q' in parsed ? withAdded(own, parsed.q) : own;
};

/** The words to search by, or a query's clauses, added on Enter. */
function Words() {
  const { v } = useOz();
  const { narrow, shut } = useWorkList();
  const [text, setText] = useState(() => wordsIn(v));
  const [why, setWhy] = useState<string>();
  const [base] = useState(() => (v.added ? queryText({ ...v.added, words: [] }) : ''));
  const kept = useRef(base);
  kept.current = v.added ? queryText({ ...v.added, words: [] }) : '';
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);
  const apply = (q: ParsedQuery, replace: boolean): void => {
    clearTimeout(wait.current);
    narrow(withAdded(kept.current, q), replace);
  };
  const type = (t: string): void => {
    setText(t);
    setWhy(undefined);
    clearTimeout(wait.current);
    const r = read(t);
    // A query half typed is not one yet: it waits for Enter.
    if ('q' in r && !r.q.clauses.length && !r.q.any?.length) wait.current = setTimeout(() => apply(r.q, true), REST);
  };
  const enter = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const r = read(text);
    if ('why' in r) return setWhy(r.why);
    apply(r.q, false);
    shut();
  };
  return (
    <div className="wl-tx">
      <input type="text" className="wl-in" value={text} placeholder="Search these items, or type a query" aria-label="Search these items, or type a query" spellCheck={false} autoComplete="off" onChange={(e) => type(e.target.value)} onKeyDown={enter} />
      {why ? <p className="bad">{why}</p> : null}
    </div>
  );
}

/** What a field holds: its choices, with a box to find one where they are many, and a day where it is a day. */
function Held({ field, choices, pick, set }: { readonly field: Field; readonly choices: readonly Choice[]; readonly pick: (c: Choice) => void; readonly set: (value: string) => void }) {
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const shown = words ? choices.filter((c) => c.text.toLowerCase().includes(words)) : choices;
  const boxed = field === 'site' || field === 'link' || field === 'owner' || choices.length > LONG;
  const enter = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' || !words) return;
    e.preventDefault();
    if (shown.length === 1) pick(shown[0]!);
    else if (PEOPLE.has(field) && words.includes('@')) set(words);
  };
  return (
    <>
      {field === 'due' ? (
        <div className="wl-tx">
          <input type="date" className="wl-in" aria-label="Due by this day" onChange={(e) => (e.target.value ? set(`<=${e.target.value}`) : undefined)} />
        </div>
      ) : boxed ? (
        <div className="wl-tx">
          <input type="text" className="wl-in" value={find} placeholder={FIND[field] ?? 'Find one'} aria-label={FIND[field] ?? 'Find one'} onChange={(e) => setFind(e.target.value)} onKeyDown={enter} />
        </div>
      ) : null}
      {shown.map((c) => (
        <Opt key={c.value} text={c.text} tick="many" on={c.on} end={c.n?.toLocaleString('en-US')} onPick={() => pick(c)} />
      ))}
      {shown.length ? null : <p className="wl-none">{words ? 'Nothing by that name here.' : 'Nothing here has one.'}</p>}
    </>
  );
}
