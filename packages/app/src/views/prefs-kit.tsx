/**
 * What every preferences section shares: one pick saves at once on the
 * page's tier, and a row marks which value applies, with a way back.
 */
import type { ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { PrefName, Prefs as PrefValues } from '../../../hub/src/prefs/model.ts';
import { Segmented } from '../kit/controls.tsx';
import type { Write } from '../lib/write.ts';
import { useActs } from '../lib/acts.tsx';

type Prefs = ViewOf<'prefs'>;

/** Saves one preference on the page's tier, or takes it back to what it follows. */
export interface Saver {
  readonly save: (name: PrefName, value: PrefValues[PrefName]) => void;
  readonly reset: (name: PrefName) => void;
}

export function useSaver(m: Pick<Prefs, 'api'>, w: Write): Saver {
  const { say } = useActs();
  return {
    save: (name, value) => void w.run('PUT', m.api, { [name]: value }).then((ok) => ok && say('Saved.')),
    reset: (name) => void w.run('DELETE', `${m.api}/${encodeURIComponent(name)}`, undefined),
  };
}

/** Which value a row follows, with the way back from the reader's own (or, on the organization's tier, from the default an admin set). */
export function Mark({ m, s, name }: { readonly m: Pick<Prefs, 'sources' | 'tier'>; readonly s: Saver; readonly name: PrefName }) {
  const from = m.sources[name];
  const back = (words: string): ReactNode => (
    <button type="button" onClick={() => s.reset(name)}>
      {words}
    </button>
  );
  if (m.tier === 'organization') return from === 'organization' ? <span className="st-yours">set for everyone {back('Use the built-in')}</span> : <span className="st-def">built-in</span>;
  if (from === 'yours') return <span className="st-yours">yours {back('Use the default')}</span>;
  return from === 'organization' ? <span className="st-def st-org">set for everyone</span> : <span className="st-def">default</span>;
}

/** A segmented control that saves one preference. */
export function Pick({ s, name, label, options, current, bool }: { readonly s: Saver; readonly name: PrefName; readonly label: string; readonly options: readonly (readonly [string, string])[]; readonly current: string; readonly bool?: boolean }) {
  return (
    <span className="st-pick">
      <Segmented label={label} options={options.map(([value, text]) => ({ label: text, value, pressed: value === current }))} onPick={(v) => s.save(name, bool ? v === 'true' : v)} />
    </span>
  );
}

/** One choice of a radio group: its value, its name, and a line that says what it gives. */
export type Choice = readonly [value: string, label: string, small: string];

/** A radio group that saves one preference the moment a choice is picked. */
export function Radios({ s, name, label, choices, current }: { readonly s: Saver; readonly name: PrefName; readonly label: string; readonly choices: readonly Choice[]; readonly current: string }) {
  return (
    <div className="st-radios" role="radiogroup" aria-label={label}>
      {choices.map(([value, text, small]) => (
        <label key={value}>
          <input type="radio" name={name} value={value} checked={value === current} onChange={() => s.save(name, value)} />
          <span>
            {text}
            <small>{small}</small>
          </span>
        </label>
      ))}
    </div>
  );
}
