/**
 * The reader's standing instructions (VAN-5081): the layers above theirs
 * that reach them, folded, so they write within them; the box, which
 * refuses a save while an imported text is over the cap; suggestions that
 * find what repeats or clashes with a layer above; and every version, each
 * one to view and to bring back.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { PrefVersion } from '../../../hub/src/prefs/history.ts';
import type { Suggestions } from '../../../hub/src/prefs/suggest.ts';
import { send } from '../lib/api.ts';
import type { Write } from '../lib/write.ts';
import { Row } from '../kit/settings.tsx';
import type { Saver } from './prefs-kit.tsx';

interface AboveLayer {
  readonly layer: 'estate' | 'domain' | 'persona' | 'workspace';
  readonly name: string;
  readonly text: string;
  readonly size: number;
}

interface Standing {
  readonly text: string;
  readonly size: number;
  readonly max: number;
  readonly over: boolean;
  /** Every layer's text the reader's agents read, and the budget for it (VAN-0027). */
  readonly stack?: { readonly size: number; readonly budget: number };
  readonly versions: readonly PrefVersion[];
  readonly original?: PrefVersion;
  readonly above: readonly AboveLayer[];
}

interface Opened {
  readonly version: number;
  readonly text: string;
  readonly restorable: boolean;
}

const API = '/api/v1/me/standing';
const n = (v: number): string => v.toLocaleString();

const layerTitle = (a: AboveLayer): string => (a.layer === 'estate' ? 'Your organization' : a.layer === 'domain' ? `Domain: ${a.name}` : a.layer === 'persona' ? `Persona: ${a.name}` : `Space: ${a.name}`);

const viaWords: Record<PrefVersion['via'], string> = { save: 'saved', import: 'brought in from your file', restore: 'restored', agent: 'Sprout changed it for you', clear: 'cleared', admin: 'an admin filled in what was blank' };

/** The layers above the reader's, highest first, each folded. */
function Navigator({ above }: { readonly above: readonly AboveLayer[] }) {
  if (!above.length) return null;
  return (
    <div className="st-stack">
      <small className="st-note">Above yours, and they win where you disagree:</small>
      {above.map((a) => (
        <details key={`${a.layer}:${a.name}`}>
          <summary>
            {layerTitle(a)} <span>{n(a.size)} characters</span>
          </summary>
          <pre>{a.text}</pre>
        </details>
      ))}
    </div>
  );
}

function SuggestionList({ s, onTake }: { readonly s: Suggestions; readonly onTake: () => void }) {
  if (!s.repeats.length && !s.clashes.length) return <p className="st-note st-stack">Nothing here repeats or clashes with a layer above yours.</p>;
  return (
    <div className="st-stack st-suggest">
      {s.clashes.length ? <strong>Clashes with a layer above ({s.clashes.length})</strong> : null}
      {s.clashes.map((c) => (
        <p key={`c:${c.line}`}>
          <q>{c.line}</q> <span>against {c.layer}:</span> <q>{c.their}</q>
        </p>
      ))}
      {s.repeats.length ? <strong>Already said above ({s.repeats.length})</strong> : null}
      {s.repeats.map((r) => (
        <p key={`r:${r.line}`}>
          <q>{r.line}</q> <span>repeats {r.layer}:</span> <q>{r.their}</q>
        </p>
      ))}
      <div>
        <button type="button" className="btn sm" onClick={onTake}>
          Use the trimmed draft
        </button>
      </div>
    </div>
  );
}

function Versions({ list, max, w, onOpen, opened, onCopy }: { readonly list: readonly PrefVersion[]; readonly max: number; readonly w: Write; readonly onOpen: (v: number) => void; readonly opened: Opened | null; readonly onCopy: (text: string) => void }) {
  if (!list.length) return null;
  const restore = (v: number): void => void w.run('POST', `/api/v1/me/prefs/sprout.instructions/versions/${v}/restore`, undefined);
  return (
    <details className="st-stack st-versions">
      <summary>Versions ({list.length})</summary>
      {list.map((v) => (
        <div key={v.version} className="st-version">
          <span>
            Version {v.version}
            {v.original ? ' · your original' : ''} · {viaWords[v.via]} · {new Date(v.at).toLocaleDateString()} · {n(v.size)} characters
          </span>
          <button type="button" className="btn sm" onClick={() => onOpen(v.version)}>
            View
          </button>
          {v.size > max ? (
            <small>view only: over {n(max)}</small>
          ) : (
            <button type="button" className="btn sm" disabled={w.busy} onClick={() => restore(v.version)}>
              Restore
            </button>
          )}
        </div>
      ))}
      {opened ? (
        <div className="st-opened">
          <pre>{opened.text}</pre>
          <button type="button" className="btn sm" onClick={() => onCopy(opened.text)}>
            Copy into the box
          </button>
        </div>
      ) : null}
    </details>
  );
}

export function StandingRow({ kept, s, w }: { readonly kept: string; readonly s: Saver; readonly w: Write }) {
  const [text, setText] = useState(kept);
  const [m, setM] = useState<Standing | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [tips, setTips] = useState<Suggestions | null>(null);
  const [checking, setChecking] = useState(false);
  const load = useCallback(() => void send<Standing>('GET', API).then(setM, () => setM(null)), []);
  useEffect(load, [load, kept]);
  const max = m?.max ?? 40000;
  // A layer above can grow and leave less room than these take: mending them is still a save, growing them is not.
  const over = text.length > Math.max(max, kept.length <= 40000 ? kept.length : 0);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    s.save('sprout.instructions', text.trim());
  };
  const open = (v: number): void => void send<Opened>('GET', `/api/v1/me/prefs/sprout.instructions/versions/${v}`).then(setOpened, (err: unknown) => w.fail(err instanceof Error ? err.message : 'That version did not open.'));
  const check = (): void => {
    setChecking(true);
    send<Suggestions>('POST', `${API}/suggest`, { draft: text })
      .then(setTips, (err: unknown) => w.fail(err instanceof Error ? err.message : 'The check did not run; try again.'))
      .finally(() => setChecking(false));
  };
  const mark = kept ? (
    <span className="st-yours">
      yours{' '}
      <button type="button" onClick={() => s.reset('sprout.instructions')}>
        Clear
      </button>
    </span>
  ) : undefined;
  return (
    <>
      <Row label="Standing instructions" small="Your agents follow these in every new conversation, in Vantage and on your laptop, as your own words. They cannot give an agent a tool or a power it lacks. A conversation already open keeps the ones it began with." mark={mark} />
      <Navigator above={m?.above ?? []} />
      <form className="st-write" onSubmit={submit}>
        {over ? (
          <p className="st-over" role="status">
            {max < 40000 && m?.stack
              ? `Your agents read at most ${n(m.stack.budget)} characters of instructions in all. The layers above yours take ${n(m.stack.size - m.size)}, so yours may hold ${n(max)}. Cut ${n(text.length - Math.max(max, kept.length))} to save a change.`
              : `These came in from your own file at ${n(text.length)} characters. Trim them under ${n(max)} to save a change.`}
          </p>
        ) : null}
        <label className="sr-only" htmlFor="sp-standing">
          Standing instructions
        </label>
        <textarea className="field" id="sp-standing" rows={6} placeholder="Like: Answer in short bullet points. Call the Harbor team by its full name. Ask before you change a decision record." value={text} onChange={(e) => setText(e.target.value)} />
        <div className="foot">
          <small className={over ? 'st-bad' : undefined}>
            {n(text.length)} of {n(max)} characters
          </small>
          {m?.above.length ? (
            <button type="button" className="btn" disabled={checking || !text.trim()} onClick={check}>
              {checking ? 'Checking…' : 'Check against the layers above'}
            </button>
          ) : null}
          <button className="btn primary" disabled={w.busy || over || text.trim() === kept}>
            Save
          </button>
        </div>
      </form>
      {tips ? (
        <SuggestionList
          s={tips}
          onTake={() => {
            setText(tips.trimmed);
            setTips(null);
          }}
        />
      ) : null}
      <Versions list={m?.versions ?? []} max={max} w={w} opened={opened} onOpen={open} onCopy={(t) => setText(t)} />
    </>
  );
}
