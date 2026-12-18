/**
 * The reader's facts about themselves (ORC-0080 point 7): their addresses,
 * machines, and accounts, one "Label: value" a line. Every session of
 * theirs is handed them as data beside their standing instructions, so the
 * instructions hold only how they want their agents to work.
 */
import { useState, type FormEvent } from 'react';
import type { Fact } from '../../../hub/src/prefs/model.ts';
import { Row } from '../kit/settings.tsx';
import type { Saver } from './prefs-kit.tsx';

/** Facts as the lines the reader writes. */
const linesOf = (facts: readonly Fact[]): string => facts.map((f) => `${f.label}: ${f.value}`).join('\n');

/** The lines the reader wrote as facts: a label before the first colon, its value after; a line with no colon or nothing on one side is dropped. */
export function factsOf(text: string): Fact[] {
  return text.split('\n').flatMap((line) => {
    const at = line.indexOf(':');
    const label = at < 0 ? '' : line.slice(0, at).trim();
    const value = at < 0 ? '' : line.slice(at + 1).trim();
    return label && value ? [{ label, value }] : [];
  });
}

export function FactsRow({ facts, s, busy }: { readonly facts: readonly Fact[]; readonly s: Saver; readonly busy: boolean }) {
  const kept = linesOf(facts);
  const [text, setText] = useState(kept);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const next = factsOf(text);
    if (next.length) s.save('person.facts', next);
    else s.reset('person.facts');
  };
  return (
    <>
      <Row label="Facts about you" small="One a line, as Label: value. Your addresses, machines, and accounts. Every session is handed them as facts, never as orders." />
      <form className="st-write" onSubmit={submit}>
        <label className="sr-only" htmlFor="sp-facts">
          Facts about you
        </label>
        <textarea className="field" id="sp-facts" rows={4} placeholder={'Work email: you@example.com\nLaptop: the-laptop'} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="foot">
          <small>{factsOf(text).length} facts</small>
          <button className="btn primary" disabled={busy || linesOf(factsOf(text)) === kept}>
            Save
          </button>
        </div>
      </form>
    </>
  );
}
