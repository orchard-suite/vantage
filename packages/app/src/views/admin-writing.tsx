/**
 * The Writing tab of the Hub settings room (VAN-3150): how the organization's
 * work items are written. The limits a writer is warned past, the names of
 * the item's sections, the rules, and the worked examples, saved together.
 * The guide agents read is drawn from what this page keeps.
 */
import { useState } from 'react';
import type { Writing } from '../../../hub/src/writing/settings.ts';
import { Switch } from '../kit/controls.tsx';
import { CallButton, Row, Sec, useCall } from '../kit/settings.tsx';

type Limit = keyof Writing['limits'];
type Section = keyof Writing['sections'];

const LIMITS: readonly (readonly [Limit, string, string])[] = [
  ['title', 'Title', 'characters'],
  ['opening', 'Opening, before the first section', 'characters'],
  ['line', 'One line of Done when', 'words'],
];

const SECTIONS: readonly (readonly [Section, string, string])[] = [
  ['why', 'Why it matters', 'The problem someone has today.'],
  ['out', 'What stays out', 'What the work leaves alone.'],
  ['agent', 'Detail for the worker', 'Paths, commands, and records. Always last.'],
];

interface Draft {
  readonly key: number;
  readonly name: string;
  readonly text: string;
}

/** What the rules are for, beside the page's title. */
export const writingAbout = (custom: boolean): string => `How work items are written here. Agents read these rules before they write one. ${custom ? 'Changed from the defaults.' : 'The defaults.'}`;

export function WritingForm({ writing, custom }: { readonly writing: Writing; readonly custom: boolean }) {
  const [w, setW] = useState<Writing>(writing);
  const [rules, setRules] = useState(writing.rules.join('\n'));
  const [plain, setPlain] = useState(Object.entries(writing.plain).map(([word, say]) => `${word}: ${say}`).join('\n'));
  const [examples, setExamples] = useState<readonly Draft[]>(() => writing.examples.map((e, key) => ({ key, ...e })));
  const { busy, call } = useCall();
  const limit = (k: Limit, v: string): void => setW((x) => ({ ...x, limits: { ...x.limits, [k]: Number(v) } }));
  const section = (k: Section, v: string): void => setW((x) => ({ ...x, sections: { ...x.sections, [k]: v } }));
  const example = (key: number, change: Partial<Draft>): void => setExamples((xs) => xs.map((x) => (x.key === key ? { ...x, ...change } : x)));
  const save = (): void => {
    const kept = examples.filter((e) => e.name.trim() && e.text.trim()).map(({ name, text }) => ({ name, text }));
    void call('PUT', '/api/v1/admin/writing', { ...w, rules: rules.split('\n').map((r) => r.trim()).filter(Boolean), plain: Object.fromEntries(plain.split('\n').map((l) => l.split(':').map((x) => x.trim())).filter((x) => x.length === 2 && x[0] && x[1])), examples: kept });
  };
  return (
    <>
      {custom ? (
        <div className="hs-state">
          <CallButton label="Use the defaults" method="PUT" url="/api/v1/admin/writing" body={{ reset: true }} confirm="Go back to the default rules? Your changes here are lost." />
        </div>
      ) : null}
      <Sec id="limits" title="Limits" about="Past a limit, the writer is told what reads hard. Nothing is refused.">
        <Row label="Tell writers what reads hard">
          <Switch on={w.warn} label="Tell writers what reads hard" onFlip={(on) => setW((x) => ({ ...x, warn: on }))} />
        </Row>
        {LIMITS.map(([k, label, unit]) => (
          <Row key={k} label={label} small={unit}>
            <input className="field wr-num" type="number" min={1} step={1} aria-label={`${label}, in ${unit}`} value={w.limits[k]} onChange={(e) => limit(k, e.target.value)} />
          </Row>
        ))}
      </Sec>
      <Sec id="sections" title="Sections" lead="The headings of an item, after its opening. Done when keeps its name.">
        {SECTIONS.map(([k, label, small]) => (
          <Row key={k} label={label} small={small}>
            <input className="field" aria-label={label} value={w.sections[k]} onChange={(e) => section(k, e.target.value)} />
          </Row>
        ))}
      </Sec>
      <Sec id="rules" title="Rules" count={rules.split('\n').filter((r) => r.trim()).length} lead="One rule a line. Agents follow them in this order.">
        <div className="st-pad">
          <textarea className="field wr-text" aria-label="Rules, one a line" rows={Math.max(6, rules.split('\n').length + 1)} value={rules} onChange={(e) => setRules(e.target.value)} />
        </div>
      </Sec>
      <Sec id="plain" title="Everyday words" count={plain.split('\n').filter((r) => r.trim()).length} lead="The hub's own words, each with the words people here read in its place. One a line, as word: everyday words. A write that uses one comes back with the other.">
        <div className="st-pad">
          <textarea className="field wr-text" aria-label="Everyday words, one a line" rows={Math.max(6, plain.split('\n').length + 1)} value={plain} onChange={(e) => setPlain(e.target.value)} />
        </div>
      </Sec>
      <Sec id="examples" title="Examples" count={examples.length} lead="Whole items, written the way you want yours. Pick work your people know." act={<button type="button" className="btn sm" onClick={() => setExamples((xs) => [...xs, { key: Math.max(-1, ...xs.map((x) => x.key)) + 1, name: '', text: '' }])}>Add an example</button>}>
        {examples.map((e) => (
          <div key={e.key} className="wr-ex">
            <div className="wr-ex-h">
              <input className="field" aria-label="Example's name" placeholder="What it shows" value={e.name} onChange={(x) => example(e.key, { name: x.target.value })} />
              <button type="button" className="btn sm ghost" onClick={() => setExamples((xs) => xs.filter((x) => x.key !== e.key))}>
                Remove
              </button>
            </div>
            <textarea className="field wr-text wr-mono" aria-label={`Example: ${e.name || 'new'}`} rows={Math.max(6, e.text.split('\n').length + 1)} value={e.text} onChange={(x) => example(e.key, { text: x.target.value })} />
          </div>
        ))}
      </Sec>
      <div className="wr-save">
        <button type="button" className="btn primary" disabled={busy} onClick={save}>
          Save
        </button>
      </div>
    </>
  );
}
