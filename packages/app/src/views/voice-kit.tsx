/**
 * What every writing voice's page shares (VAN-5097), a person's, a team's,
 * and the organization's: the button that asks for a study, the line that
 * says how one goes, each suggestion as a change its owner takes or turns
 * down, earlier versions, writing brought in from a page or a file, and
 * the styles used only when one is asked for by name.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PersonVoice, Style, TeamVoice, Voice } from '../../../hub/src/voice/model.ts';
import type { VoiceVersion, VoiceVia } from '../../../hub/src/voice/store.ts';
import type { Study } from '../../../hub/src/voice/study.ts';
import type { Evidence, Suggestion } from '../../../hub/src/voice/suggestions.ts';
import { WriteError } from '../kit/controls.tsx';
import { Sec } from '../kit/settings.tsx';
import { Time } from '../kit/time.tsx';
import { useActs } from '../lib/acts.tsx';
import { docxText } from '../lib/docx-text.ts';
import { useWrite, type Write } from '../lib/write.ts';
import { Line, Words } from './sprout-card.tsx';
import { Leaf } from './your-sprout.tsx';

/** What a voice's page is drawn from, whoever's it is. */
export interface VoiceAt<V extends Voice = Voice> {
  readonly api: string;
  readonly version: number;
  readonly voice: V;
  readonly versions: readonly VoiceVersion[];
  readonly suggestions: readonly Suggestion[];
  readonly study?: Study;
}

export const running = (s: Study | undefined): boolean => s?.state === 'waiting' || s?.state === 'working';
export const slug = (name: string, taken: readonly string[]): string => {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'new';
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
};

/** Saves the whole voice from the version the page was drawn at. */
export function useVoiceSave<V extends PersonVoice | TeamVoice>(m: VoiceAt<V>, w: Write): (next: V) => Promise<boolean> {
  const { say } = useActs();
  return (next) =>
    w.run('PUT', m.api, { voice: next, base: m.version }).then((ok) => {
      if (ok) say('Saved.');
      return ok;
    });
}

export function StudyButton({ m, label, w }: { readonly m: VoiceAt; readonly label: string; readonly w: Write }) {
  const on = running(m.study);
  return (
    <button type="button" className="btn" disabled={on || w.busy} onClick={() => void w.run('POST', `${m.api}/study`, {})}>
      <Leaf size={15} />
      {on ? 'Studying…' : label}
    </button>
  );
}

/** How the study goes, in one line; the page reads itself again while one runs. */
export function StudyLine({ study }: { readonly study: Study | undefined }) {
  const { refresh } = useActs();
  const on = running(study);
  useEffect(() => {
    if (!on) return undefined;
    const t = setInterval(() => void refresh(), 5000);
    return () => clearInterval(t);
  }, [on, refresh]);
  if (on) return <p className="ys-line" role="status">{study?.progress ?? 'Sprout is about to start reading.'} You can leave this page. It tells you when it is done.</p>;
  if (study?.state === 'failed') return <p className="ys-line bad" role="status">The last study stopped. {study.error}</p>;
  return null;
}

/** What a suggestion rests on: its count, and a few of the messages themselves, where they live. */
function Seen({ e }: { readonly e: Evidence }) {
  const [open, setOpen] = useState(false);
  if (!e.line && !e.seen.length) return null;
  return (
    <p className="ev">
      {e.line}{' '}
      {e.seen.length ? (
        <button type="button" className="ys-link" aria-expanded={open} onClick={() => setOpen(!open)}>
          See {e.seen.length} of them
        </button>
      ) : null}
      {open ? <SeenList e={e} /> : null}
    </p>
  );
}
export const SeenList = ({ e }: { readonly e: Evidence }) => (
  <span className="ys-seen">
    {e.seen.map((x) => (
      <a key={x.url} href={x.url} target="_blank" rel="noreferrer">
        {x.label}
      </a>
    ))}
  </span>
);

const Del = ({ children }: { readonly children: string }) => (children.trim() ? <del>{children}</del> : null);
const Add = ({ children }: { readonly children: string }) => (children.trim() ? <ins>{children}</ins> : null);

/** One change its owner has not settled: take it, change its words, say why not, or keep what is there. */
function One({ s, api, team }: { readonly s: Suggestion; readonly api: string; readonly team: boolean }) {
  const w = useWrite();
  const { say } = useActs();
  const [mode, setMode] = useState<'edit' | 'why' | 'both' | undefined>(undefined);
  const settle = (body: Record<string, unknown>, word: string): void => void w.run('POST', `${api}/suggestions/${encodeURIComponent(s.id)}`, body).then((ok) => ok && say(word));
  const act = (label: string, body: Record<string, unknown>, word: string, look = ''): ReactNode => (
    <button type="button" className={`btn sm${look}`} disabled={w.busy} onClick={() => settle(body, word)}>
      {label}
    </button>
  );
  const taken = 'Done. Agents write that way from now on.';
  const kept = 'Kept as it is. It will not ask again.';
  if (s.kind === 'shift')
    return (
      <div className="ys-df">
        <div className="l">
          <b>{s.body.title}</b>
          <span>{s.evidence.line}</span>
          <span>Before: {s.body.before}</span>
          <span>Now: {s.body.after}</span>
        </div>
        {mode === 'both' ? (
          <div className="ys-two">
            <q>
              <small>Before</small>
              {s.body.samples.before}
            </q>
            <q>
              <small>Now</small>
              {s.body.samples.after}
            </q>
          </div>
        ) : null}
        <div className="ys-acts">
          {act('Use how I write now', { take: true }, taken, ' primary')}
          {act('Use how I wrote before', { take: true, before: true }, taken)}
          <button type="button" className="btn sm ghost" aria-expanded={mode === 'both'} onClick={() => setMode(mode === 'both' ? undefined : 'both')}>
            {mode === 'both' ? 'Hide both' : 'Show both'}
          </button>
        </div>
        <WriteError text={w.error} />
      </div>
    );
  if (s.kind === 'human')
    return (
      <div className="ys-df">
        <div className="l">
          <b>Sound more like a person</b>
          <Del>{s.body.before}</Del>
          <Add>{s.body.after}</Add>
        </div>
        <Seen e={s.evidence} />
        <div className="ys-acts">
          {act('Stop writing it', { take: true }, taken, ' primary')}
          {act('It is fine', { take: false }, kept)}
        </div>
        <WriteError text={w.error} />
      </div>
    );
  if (s.kind !== 'change') return null;
  return (
    <div className="ys-df">
      <div className="l">
        <b>
          {s.body.title}
          <small>{s.name}</small>
        </b>
        <Del>{s.body.before}</Del>
        {mode === 'edit' ? null : <Add>{s.body.after}</Add>}
      </div>
      <Seen e={s.evidence} />
      {mode === 'edit' ? (
        <Reply label="Your words" start={s.body.after} button="Accept" busy={w.busy} onSend={(after) => settle({ take: true, after }, taken)} onCancel={() => setMode(undefined)} />
      ) : mode === 'why' ? (
        <Reply label="Why not" start="" button="Send" busy={w.busy} onSend={(said) => settle({ take: false, said }, 'Sprout will keep that in mind.')} onCancel={() => setMode(undefined)} />
      ) : (
        <div className="ys-acts">
          {act('Accept', { take: true }, taken, ' primary')}
          <button type="button" className="btn sm" onClick={() => setMode('edit')}>
            Edit
          </button>
          {team ? null : (
            <button type="button" className="btn sm" onClick={() => setMode('why')}>
              Tell Sprout why not
            </button>
          )}
          {act(team ? 'No, keep ours' : 'No, keep mine', { take: false }, kept, ' ghost')}
        </div>
      )}
      <WriteError text={w.error} />
    </div>
  );
}

function Reply({ label, start, button, busy, onSend, onCancel }: { readonly label: string; readonly start: string; readonly button: string; readonly busy: boolean; readonly onSend: (text: string) => void; readonly onCancel: () => void }) {
  const [text, setText] = useState(start);
  return (
    <div className="ys-words">
      <textarea className="field" aria-label={label} placeholder={label} rows={2} maxLength={label === 'Why not' ? 1000 : 4000} value={text} onChange={(e) => setText(e.target.value)} ref={(at) => at?.focus({ preventScroll: true })} />
      <span className="ys-acts">
        <button type="button" className="btn sm primary" disabled={busy || !text.trim()} onClick={() => onSend(text.trim())}>
          {button}
        </button>
        <button type="button" className="btn sm ghost" onClick={onCancel}>
          Cancel
        </button>
      </span>
    </div>
  );
}

const CHANGES: ReadonlySet<Suggestion['kind']> = new Set(['change', 'shift', 'human']);
/** What waits on a page that settles changes; who is who is asked on What Sprout found. */
export const changesOf = (m: VoiceAt): readonly Suggestion[] => m.suggestions.filter((s) => CHANGES.has(s.kind));
export const asksOf = (m: VoiceAt): readonly Suggestion[] => m.suggestions.filter((s) => !CHANGES.has(s.kind));

export function Suggestions({ m, team = false }: { readonly m: VoiceAt; readonly team?: boolean }) {
  const list = changesOf(m);
  if (!list.length) return null;
  return (
    <Sec id="suggestions" title={`${list.length} ${list.length === 1 ? 'suggestion' : 'suggestions'}`} {...(team ? { act: <span className="ys-pill">For the owners</span> } : {})}>
      {list.map((s) => (
        <One key={s.id} s={s} api={m.api} team={team} />
      ))}
    </Sec>
  );
}

const VIA: Readonly<Record<VoiceVia, string>> = { save: 'Saved on this page', suggestion: 'A suggestion taken', import: 'Brought in', restore: 'Put back', draft: 'Written by a study' };

/** Every version kept, newest first; putting one back makes a new one. */
export function Versions({ m }: { readonly m: VoiceAt }) {
  const w = useWrite();
  const { say } = useActs();
  const [shown, setShown] = useState<{ readonly version: number; readonly text: string } | undefined>(undefined);
  if (!m.versions.length) return <p className="ys-none ys-in">Nothing saved yet.</p>;
  return (
    <div className="ys-vers">
      <WriteError text={w.error} />
      {m.versions.map((v) => (
        <div key={v.version} className="ys-row">
          <div>
            <b>Version {v.version}</b>
            <small>
              {VIA[v.via]}, <Time at={v.at}>{v.at.slice(0, 10)}</Time>
            </small>
          </div>
          <span className="ys-acts">
            <button
              type="button"
              className="btn sm ghost"
              aria-expanded={shown?.version === v.version}
              onClick={() => (shown?.version === v.version ? setShown(undefined) : void w.run<{ voice: Voice }>('GET', `${m.api}/versions/${v.version}`, undefined, (a) => setShown({ version: v.version, text: wordsOf(a.voice) })))}
            >
              {shown?.version === v.version ? 'Hide' : 'Read'}
            </button>
            {v.version === m.version ? (
              <span className="ys-pill n">Live</span>
            ) : (
              <button type="button" className="btn sm" disabled={w.busy} onClick={() => void w.run('POST', `${m.api}/versions/${v.version}/restore`, {}).then((ok) => ok && say(`Version ${v.version} is live again.`))}>
                Use this one
              </button>
            )}
          </span>
          {shown?.version === v.version ? <pre className="ys-old">{shown.text}</pre> : null}
        </div>
      ))}
    </div>
  );
}

/** A voice's words, for reading one version beside another. */
function wordsOf(v: Voice): string {
  const all = 'groups' in v ? [v.rules.join('\n'), v.text, ...v.groups.map((g) => `${g.name}\nFormal ${g.dials.formal}, guarded ${g.dials.guarded}, humor ${g.dials.humor}\n${g.text}`)] : [v.sound, v.never && `Never\n${v.never}`, v.kinds.docs && `Docs\n${v.kinds.docs}`, v.kinds.blog && `Blog\n${v.kinds.blog}`, v.kinds.news && `News\n${v.kinds.news}`];
  return [...all, ...v.styles.map((s) => `${s.name}\n${s.text}`)].map((x) => x.trim()).filter(Boolean).join('\n\n') || 'It says nothing.';
}

/** Writing from a Vantage page or a file of words: a whole profile while the voice is blank, else something to learn from. */
export function Bring({ api, as, line }: { readonly api: string; readonly as: 'profile' | 'like'; readonly line: string }) {
  const w = useWrite();
  const { say, refresh } = useActs();
  const [link, setLink] = useState<string | undefined>(undefined);
  const file = useRef<HTMLInputElement>(null);
  const send = (what: { readonly page: string } | { readonly text: string }): void =>
    void w.run<{ version?: number; asks?: number }>('POST', `${api}/bring`, { ...what, as }, async (a) => {
      setLink(undefined);
      say(a.version ? 'It is in, whole.' : a.asks ? `${a.asks} ${a.asks === 1 ? 'suggestion waits' : 'suggestions wait'} for you.` : 'It says nothing your voice does not say already.');
      await refresh();
    });
  return (
    <>
      <div className="ys-row">
        <span className="ys-said">{line}</span>
        <span className="ys-acts">
          <button type="button" className="btn sm" disabled={w.busy} aria-expanded={link !== undefined} onClick={() => setLink(link === undefined ? '' : undefined)}>
            Pick a page
          </button>
          <button type="button" className="btn sm" disabled={w.busy} onClick={() => file.current?.click()}>
            {w.busy ? 'Reading…' : 'Add a file'}
          </button>
          <input
            ref={file}
            type="file"
            hidden
            accept=".docx,.md,.txt,.markdown,text/plain,text/markdown"
            aria-label="A file of words"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void (/\.docx$/i.test(f.name) ? docxText(f) : f.text()).then((text) => (text.trim() ? send({ text }) : w.fail('That file holds no words.')), () => w.fail('That file would not open. A Word file or plain text works.'));
            }}
          />
        </span>
      </div>
      {link !== undefined ? (
        <form
          className="ys-add ys-in"
          onSubmit={(e) => {
            e.preventDefault();
            if (link.trim()) send({ page: link.trim() });
          }}
        >
          <input className="field" aria-label="The page's link" placeholder="Paste a Vantage page's link" maxLength={500} value={link} onChange={(e) => setLink(e.target.value)} ref={(at) => at?.focus({ preventScroll: true })} />
          <button className="btn sm primary" disabled={w.busy || !link.trim()}>
            Bring it in
          </button>
        </form>
      ) : null}
      <WriteError text={w.error} />
    </>
  );
}

/** A row that holds words, and a press to change them. */
export function EditRow({ label, text, none, hint, mine = true, busy, rows = 3, onSave, extra }: { readonly label: string; readonly text: string; readonly none: string; readonly hint?: string; readonly mine?: boolean; readonly busy: boolean; readonly rows?: number; readonly onSave: (text: string) => void; readonly extra?: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (open)
    return (
      <Line label={label} tall>
        <Words
          label={label}
          kept={text}
          rows={rows}
          hint={hint}
          max={60_000}
          busy={busy}
          onCancel={() => setOpen(false)}
          onSave={(x) => {
            onSave(x);
            setOpen(false);
          }}
        />
        {extra}
      </Line>
    );
  return (
    <Line label={label} small={text.trim() || none}>
      {mine ? (
        <button type="button" className="btn sm" aria-label={`Edit ${label}`} onClick={() => setOpen(true)}>
          Edit
        </button>
      ) : null}
    </Line>
  );
}

/** Styles kept whole and used only when one is asked for by name, or by the job that names it. */
export function Styles({ list, mine = true, busy, onChange }: { readonly list: readonly Style[]; readonly mine?: boolean; readonly busy: boolean; readonly onChange: (list: Style[]) => void }) {
  const [at, setAt] = useState<string | undefined>(undefined);
  if (!list.length && !mine) return null;
  const edit = at === '' ? { id: '', name: '', when: '', text: '' } : list.find((s) => s.id === at);
  return (
    <Sec
      id="styles"
      title="Styles I ask for by name"
      lead="Kept whole. Used only when somebody asks for one, or a job names it."
      {...(mine
        ? {
            act: (
              <button type="button" className="btn sm" onClick={() => setAt('')}>
                Add a style
              </button>
            ),
          }
        : {})}
    >
      {list.map((s) =>
        at === s.id ? null : (
          <Line key={s.id} label={s.name} small={s.when || `${s.text.length.toLocaleString('en-US')} characters`}>
            {mine ? (
              <button type="button" className="btn sm" aria-label={`Edit ${s.name}`} onClick={() => setAt(s.id)}>
                Edit
              </button>
            ) : null}
          </Line>
        ),
      )}
      {edit ? (
        <StyleForm
          key={edit.id}
          s={edit}
          busy={busy}
          onCancel={() => setAt(undefined)}
          onSave={(x) => {
            onChange(edit.id ? list.map((s) => (s.id === edit.id ? { ...x, id: s.id } : s)) : [...list, { ...x, id: slug(x.name, list.map((s) => s.id)) }]);
            setAt(undefined);
          }}
          {...(edit.id
            ? {
                onRemove: () => {
                  onChange(list.filter((s) => s.id !== edit.id));
                  setAt(undefined);
                },
              }
            : {})}
        />
      ) : null}
    </Sec>
  );
}

function StyleForm({ s, busy, onSave, onCancel, onRemove }: { readonly s: Style; readonly busy: boolean; readonly onSave: (s: Style) => void; readonly onCancel: () => void; readonly onRemove?: () => void }) {
  const [x, setX] = useState(s);
  return (
    <form
      className="ys-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...x, name: x.name.trim(), when: x.when.trim() });
      }}
    >
      <input className="field" aria-label="Its name" placeholder="Its name" maxLength={80} value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} />
      <input className="field" aria-label="When to use it" placeholder="When to use it" maxLength={200} value={x.when} onChange={(e) => setX({ ...x, when: e.target.value })} />
      <textarea className="field" aria-label="How to write in it" placeholder="How to write in it" rows={8} maxLength={60_000} value={x.text} onChange={(e) => setX({ ...x, text: e.target.value })} />
      <span className="ys-acts">
        <button className="btn sm primary" disabled={busy || !x.name.trim() || !x.text.trim()}>
          Save
        </button>
        <button type="button" className="btn sm ghost" onClick={onCancel}>
          Cancel
        </button>
        {onRemove ? (
          <button type="button" className="btn sm ghost" disabled={busy} onClick={onRemove}>
            Remove
          </button>
        ) : null}
      </span>
    </form>
  );
}
