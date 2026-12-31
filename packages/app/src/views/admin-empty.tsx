/**
 * The Empty spots tab of the Hub settings room (VAN-5066): what each widget
 * and each home page says while it holds nothing, in this estate's words.
 * Each spot shows the hub's own words as its placeholder; a field left as
 * they are keeps following the hub's, and only what differs is saved.
 */
import { useState } from 'react';
import { EMPTY_SPOTS, emptyWords, type EmptyChanges, type EmptySpot, type EmptyWords, type Home } from '../../../hub/src/widgets/empty.ts';
import { WIDGETS } from '../../../hub/src/widgets/kinds.ts';
import { CallButton, Sec, useCall } from '../kit/settings.tsx';

/** Each home's name, a full record over the homes: one added with no name does not build. */
const HOME_NAME: Readonly<Record<Home, string>> = { inbox: 'Inbox', mine: "Orchestrate's Work tab", 'goals-page': 'Goals page', orchestrate: 'Orchestrate', 'agents-page': 'Agents page', library: 'Library', files: "The Library's Files tab" };
const isHome = (s: EmptySpot): s is Home => s in HOME_NAME;
const nameOf = (s: EmptySpot): string => (isHome(s) ? HOME_NAME[s] : WIDGETS[s].name);

type Field = 'what' | 'start' | 'failed' | 'label' | 'ask';
const FIELDS: readonly (readonly [Field, string])[] = [
  ['what', 'What would be here'],
  ['start', 'How it fills'],
  ['label', 'Its button'],
  ['ask', 'The question it hands Sprout'],
  ['failed', 'When its read fails'],
];

const valueOf = (w: EmptyWords, f: Field): string => (f === 'label' ? (w.act?.label ?? '') : f === 'ask' ? (w.act && 'ask' in w.act ? w.act.ask : '') : w[f]);

/** What a spot's fields change of the hub's words; nothing when they match. */
function changesOf(base: EmptyWords, now: EmptyWords): Partial<EmptyWords> | undefined {
  const out: { -readonly [K in keyof EmptyWords]?: EmptyWords[K] } = {};
  for (const k of ['what', 'start', 'failed'] as const) if (now[k].trim() && now[k] !== base[k]) out[k] = now[k].trim();
  if (now.act && JSON.stringify(now.act) !== JSON.stringify(base.act)) out.act = now.act;
  return Object.keys(out).length ? out : undefined;
}

/** What the words are for, beside the page's title. */
export const emptyAbout = (changes: object): string => `What each spot says while it holds nothing: what would be there, how it fills, and one act. A new person reads these first. ${Object.keys(changes).length ? 'Changed from the hub’s words.' : 'The hub’s words.'}`;

export function EmptyForm({ changes }: { readonly changes: EmptyChanges }) {
  const base = emptyWords({});
  const [words, setWords] = useState(() => emptyWords(changes));
  const { busy, call } = useCall();
  const set = (s: EmptySpot, f: Field, v: string): void =>
    setWords((all) => {
      const w = all[s];
      const act = w.act ?? base[s].act;
      const next: EmptyWords = f === 'label' ? { ...w, act: act && 'ask' in act ? { label: v, ask: act.ask } : { label: v, href: act && 'href' in act ? act.href : '/' } } : f === 'ask' ? { ...w, act: { label: act?.label ?? 'Ask Sprout', ask: v } } : { ...w, [f]: v };
      return { ...all, [s]: next };
    });
  const save = (): void => {
    const out = Object.fromEntries(EMPTY_SPOTS.flatMap((s) => {
      const c = changesOf(base[s], words[s]);
      return c ? [[s, c]] : [];
    }));
    void call('PUT', '/api/v1/admin/empty', out);
  };
  const custom = Object.keys(changes).length > 0;
  const part = (title: string, spots: readonly EmptySpot[]) => (
    <Sec id={title.toLowerCase().replace(/\W+/g, '-')} title={title} count={spots.length}>
      {spots.map((s) => (
        <div key={s} className="st-row es-spot">
          <b>{nameOf(s)}</b>
          <div className="es-edit">
            {FIELDS.filter(([f]) => (f !== 'label' && f !== 'ask') || base[s].act).map(([f, label]) => (
              <label key={f}>
                <span>{label}</span>
                <input className="field" placeholder={valueOf(base[s], f)} value={valueOf(words[s], f)} onChange={(e) => set(s, f, e.target.value)} />
              </label>
            ))}
          </div>
        </div>
      ))}
    </Sec>
  );
  return (
    <>
      {custom ? (
        <div className="hs-state">
          <CallButton label="Use the hub’s words" method="PUT" url="/api/v1/admin/empty" body={{}} confirm="Go back to the hub's words? Your changes here are lost." />
        </div>
      ) : null}
      {part('Home pages', EMPTY_SPOTS.filter(isHome))}
      {part('Widgets', EMPTY_SPOTS.filter((s) => !isHome(s)))}
      <div className="wr-save">
        <button type="button" className="btn primary" disabled={busy} onClick={save}>
          Save
        </button>
      </div>
    </>
  );
}
