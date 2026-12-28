/**
 * My writing voice (VAN-5097): one message shown to each group of readers,
 * what is true in every group, who is in which, where the voice is used,
 * and what the helper suggests. A group holds only what differs, so a rule
 * is said once. What a study read is on a page of its own
 * (voice-found.tsx).
 */
import { useEffect, useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { EVERYONE, isBlankPerson, LEVEL_WORDS, placePerson, sampleOf, SAMPLES, USE_WORDS, USES, type Dials, type Group, type PersonVoice, type SampleId } from '../../../hub/src/voice/model.ts';
import { MenuButton, Segmented, Switch, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { Sec } from '../kit/settings.tsx';
import { useWrite } from '../lib/write.ts';
import { AddPerson, Line, PeopleChips } from './sprout-card.tsx';
import { VoiceFound } from './voice-found.tsx';
import { asksOf, Bring, running, slug, StudyButton, StudyLine, Styles, Suggestions, useVoiceSave, Versions, type VoiceAt } from './voice-kit.tsx';

const DIALS: readonly (readonly [keyof Dials, string])[] = [
  ['formal', 'Formal'],
  ['guarded', 'Guarded'],
  ['humor', 'Humor'],
];
const EVERY = { director: 'every director', vp: 'every VP', chief: 'every chief' } as const;

/** Who a group's card says it is for: two by name, then the title rule when it sends people here. */
function whoIn(v: PersonVoice, g: Group): string {
  if (g.id === EVERYONE) return 'Anyone not in a group';
  const names = g.people.slice(0, 2).map((p) => p.name).join(', ');
  const more = g.people.length > 2 ? ` and ${g.people.length - 2} more` : '';
  const titled = v.titles.on && v.titles.group === g.id ? EVERY[v.titles.from] : '';
  if (names && titled) return `${names}${more}, and ${titled}`;
  return names ? `${names}${more}` : titled ? `${titled.charAt(0).toUpperCase()}${titled.slice(1)}` : 'Nobody yet';
}

const Level = ({ label, value }: { readonly label: string; readonly value: number }) => (
  <div className="ys-lv" role="img" aria-label={`${label}: ${value} of 100`}>
    <span>{label}</span>
    <i style={{ '--v': `${value}%` } as React.CSSProperties} />
  </div>
);

function Tune({ g, busy, onDraft, onSave, onClose, onDelete }: { readonly g: Group; readonly busy: boolean; readonly onDraft: (g: Group) => void; readonly onSave: () => void; readonly onClose: () => void; readonly onDelete?: () => void }) {
  const [more, setMore] = useState('');
  return (
    <Sec
      id="tune"
      title={`Tune ${g.name}`}
      act={
        <button type="button" className="btn sm ghost" onClick={onClose}>
          Close
        </button>
      }
    >
      {DIALS.map(([k, label]) => (
        <Line key={k} label={label}>
          <input type="range" className="ys-range" min={0} max={100} step={1} aria-label={label} value={g.dials[k]} onChange={(e) => onDraft({ ...g, dials: { ...g.dials, [k]: Number(e.target.value) } })} />
        </Line>
      ))}
      <Line label="What is different for them" small="Only what is not true in every group." tall>
        <textarea className="field" aria-label="What is different for them" rows={3} maxLength={60_000} value={g.text} onChange={(e) => onDraft({ ...g, text: e.target.value })} />
      </Line>
      {g.id === EVERYONE ? null : (
        <Line label="People" tall>
          <PeopleChips list={g.people} busy={busy} onChange={(people) => onDraft({ ...g, people })} />
        </Line>
      )}
      <Line label="Messages that sound right" small="Agents read these before they write to this group." tall>
        {g.examples.map((e) => (
          <span key={e} className="ys-eg">
            <q>{e}</q>
            <button type="button" className="ib" aria-label="Take this message off" onClick={() => onDraft({ ...g, examples: g.examples.filter((x) => x !== e) })}>
              <Icon name="close" size={12} />
            </button>
          </span>
        ))}
        {g.examples.length < 8 ? (
          <span className="ys-add">
            <textarea className="field" aria-label="A message to add" placeholder="Paste one you wrote" rows={2} maxLength={1200} value={more} onChange={(e) => setMore(e.target.value)} />
            <button
              type="button"
              className="btn sm"
              disabled={!more.trim()}
              onClick={() => {
                onDraft({ ...g, examples: [...g.examples.filter((x) => x !== more.trim()), more.trim()] });
                setMore('');
              }}
            >
              Add
            </button>
          </span>
        ) : null}
      </Line>
      <div className="ys-acts ys-in">
        <button type="button" className="btn primary" disabled={busy} onClick={onSave}>
          Save
        </button>
        {onDelete ? (
          <button type="button" className="btn ghost" disabled={busy} onClick={onDelete}>
            Delete this group
          </button>
        ) : null}
      </div>
    </Sec>
  );
}

/** What holds for every reader: the short rules as chips, and the longer profile under them, whole. */
function Always({ v, busy, save }: { readonly v: PersonVoice; readonly busy: boolean; readonly save: (v: PersonVoice) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [rules, setRules] = useState(v.rules.join('\n'));
  const [text, setText] = useState(v.text);
  useEffect(() => {
    setRules(v.rules.join('\n'));
    setText(v.text);
  }, [v]);
  const lines = [...new Set(rules.split('\n').map((l) => l.trim()).filter(Boolean))];
  return (
    <Sec id="always" className="ys-rule" title="True in every group" lead="Said once here. A group holds only what is different.">
      {open ? (
        <div className="ys-form">
          <label>
            <small>One short rule a line</small>
            <textarea className="field" rows={Math.max(4, Math.min(12, lines.length + 1))} value={rules} onChange={(e) => setRules(e.target.value)} />
          </label>
          <label>
            <small>The rest of how I write</small>
            <textarea className="field" rows={Math.max(4, Math.min(20, text.split('\n').length + 1))} maxLength={60_000} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <span className="ys-acts">
            <button type="button" className="btn sm primary" disabled={busy} onClick={() => void save({ ...v, rules: lines, text: text.trim() }).then((ok) => ok && setOpen(false))}>
              Save
            </button>
            <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </span>
        </div>
      ) : (
        <div className="ys-row">
          {v.rules.length || v.text ? (
            <div>
              {v.rules.length ? (
                <div className="ys-chips">
                  {v.rules.map((r) => (
                    <span key={r} className="ys-chip">
                      {r}
                    </span>
                  ))}
                </div>
              ) : null}
              {v.text ? <div className={`ys-prose${all ? ' all' : ''}`}>{v.text}</div> : null}
              {v.text.length > 400 ? (
                <button type="button" className="ys-link" aria-expanded={all} onClick={() => setAll(!all)}>
                  {all ? 'Show less' : 'Show all of it'}
                </button>
              ) : null}
            </div>
          ) : (
            <span className="ys-none">Nothing yet. Press Study my writing, and Sprout suggests a start.</span>
          )}
          <button type="button" className="btn sm" onClick={() => setOpen(true)}>
            Edit
          </button>
        </div>
      )}
    </Sec>
  );
}

function Who({ v, busy, save }: { readonly v: PersonVoice; readonly busy: boolean; readonly save: (v: PersonVoice) => Promise<boolean> }) {
  const [list, setList] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState<string | undefined>(undefined);
  const placed = v.groups.flatMap((g) => g.people.map((p) => ({ p, g })));
  const to = v.groups.find((g) => g.id === v.titles.group)?.name ?? 'Everyone else';
  const add = (e: FormEvent): void => {
    e.preventDefault();
    const n = name?.trim();
    if (!n) return;
    const start = v.groups.find((g) => g.id === EVERYONE)!;
    const g: Group = { id: slug(n, v.groups.map((x) => x.id)), name: n, dials: start.dials, text: '', people: [], examples: [] };
    void save({ ...v, groups: [...v.groups.filter((x) => x.id !== EVERYONE), g, start] }).then((ok) => ok && setName(undefined));
  };
  return (
    <Sec id="who" className="ys-rule" title="Who is in which group">
      <Line label="People I place by name" small="Always wins, whatever their title.">
        <button type="button" className="btn sm ghost" aria-expanded={list} onClick={() => setList(!list)}>
          {placed.length} {placed.length === 1 ? 'person' : 'people'}
        </button>
      </Line>
      {list ? (
        <div className="ys-people">
          {placed.map(({ p, g }) => (
            <div key={p.email ?? p.name}>
              <span title={p.email}>{p.name}</span>
              <MenuButton label={g.name} ariaLabel={`${p.name}'s group`} items={[...v.groups.map((x) => ({ label: x.name, value: x.id, checked: x.id === g.id })), { label: 'Take them off this list', value: '-' }]} onPick={(id) => void save(id === '-' ? { ...v, groups: v.groups.map((x) => ({ ...x, people: x.people.filter((y) => y !== p) })) } : placePerson(v, p, id))} />
            </div>
          ))}
          {adding ? (
            <AddPerson onAdd={(p) => void save(placePerson(v, p, v.groups[0]!.id))} onClose={() => setAdding(false)} />
          ) : (
            <button type="button" className="ys-chip add" disabled={busy} onClick={() => setAdding(true)}>
              Add a person
            </button>
          )}
        </div>
      ) : null}
      <Line label="Then their title" small={`${LEVEL_WORDS[v.titles.from]} go to ${to}. Titles come from the company directory.`}>
        <Switch on={v.titles.on} label="Place people by their title" disabled={busy} onFlip={(on) => void save({ ...v, titles: { ...v.titles, on } })} />
      </Line>
      <Line label="Then everyone else">
        {name === undefined ? (
          <button type="button" className="btn sm" onClick={() => setName('')}>
            Add a group
          </button>
        ) : (
          <form className="ys-add" onSubmit={add}>
            <input className="field" aria-label="The group's name" placeholder="Like Vendors" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} ref={(at) => at?.focus({ preventScroll: true })} />
            <button className="btn sm primary" disabled={busy || !name.trim()}>
              Add
            </button>
            <button type="button" className="btn sm ghost" onClick={() => setName(undefined)}>
              Cancel
            </button>
          </form>
        )}
      </Line>
      <Line label="When a message has a mix" small="The most careful group on it wins. Copied people count too.">
        <span className="ys-pill n">Always on</span>
      </Line>
    </Sec>
  );
}

function VoicePage({ m }: { readonly m: VoiceAt<PersonVoice> }) {
  const w = useWrite();
  const save = useVoiceSave(m, w);
  const v = m.voice;
  const [say, setSay] = useState<SampleId>('slip');
  const [draft, setDraft] = useState<Group | undefined>(undefined);
  const [old, setOld] = useState(false);
  const asks = asksOf(m).length;
  const first = v.groups.length <= 3;
  return (
    <div className="ys">
      <PageHeader title="My writing voice" sub={['For mail and chat that go out as you.']} actions={<StudyButton m={m} label="Study my writing" w={w} />} />
      <WriteError text={w.error} />
      <StudyLine study={m.study} />
      {asks ? (
        <p className="ys-line">
          Sprout has {asks === 1 ? 'a question' : `${asks} questions`} about who is who. <a href="/settings/sprout/voice/found">Answer {asks === 1 ? 'it' : 'them'}</a>
        </p>
      ) : null}
      <Suggestions m={m} />
      <div className="ys-start">
        <Segmented label="The message shown" options={SAMPLES.map((s) => ({ label: s.label, value: s.id, pressed: s.id === say }))} onPick={(x) => setSay(x as SampleId)} />
      </div>
      <div className={`ys-g3${first ? '' : ' ys-flat'}`}>
        {v.groups.map((at) => {
          const g = draft?.id === at.id ? draft : at;
          return (
            <div key={g.id} className={`ys-card${draft?.id === g.id ? ' on' : ''}`}>
              <b>{g.name}</b>
              <p className="when">{whoIn(v, g)}</p>
              <div className="ys-say">{sampleOf(say, g.dials)}</div>
              {DIALS.map(([k, label]) => (
                <Level key={k} label={label} value={g.dials[k]} />
              ))}
              <button type="button" className="btn sm" aria-label={`Tune ${g.name}`} aria-expanded={draft?.id === g.id} onClick={() => setDraft(draft?.id === g.id ? undefined : at)}>
                Tune
              </button>
            </div>
          );
        })}
      </div>
      {draft ? (
        <Tune
          key={draft.id}
          g={draft}
          busy={w.busy}
          onDraft={setDraft}
          onClose={() => setDraft(undefined)}
          onSave={() => void save({ ...v, groups: v.groups.map((g) => (g.id === draft.id ? draft : { ...g, people: g.people.filter((p) => !draft.people.some((q) => (p.email && p.email === q.email) || (!q.email && p.name === q.name))) })) }).then((ok) => ok && setDraft(undefined))}
          {...(draft.id === EVERYONE
            ? {}
            : {
                onDelete: () => void save({ ...v, groups: v.groups.filter((g) => g.id !== draft.id), titles: v.titles.group === draft.id ? { ...v.titles, on: false, group: EVERYONE } : v.titles }).then((ok) => ok && setDraft(undefined)),
              })}
        />
      ) : null}
      {isBlankPerson(v) ? (
        <Sec id="bring" title="Already wrote down how you write?">
          <Bring api={m.api} as="profile" line="Bring it in whole, from a page or a file. It becomes version 1." />
        </Sec>
      ) : null}
      <Always v={v} busy={w.busy} save={save} />
      <Who v={v} busy={w.busy} save={save} />
      <Sec id="use" title="Use my voice in">
        <div className="ys-row">
          <div className="ys-chips">
            {USES.map((u) => (
              <button key={u} type="button" className={`ys-pill ${v.use.includes(u) ? 'k' : 'n'}`} aria-pressed={v.use.includes(u)} disabled={w.busy} onClick={() => void save({ ...v, use: v.use.includes(u) ? v.use.filter((x) => x !== u) : [...v.use, u] })}>
                {USE_WORDS[u]}
              </button>
            ))}
          </div>
          <button type="button" className="btn sm" aria-expanded={old} onClick={() => setOld(!old)}>
            Versions
          </button>
        </div>
        {old ? <Versions m={m} /> : null}
        <Line label="Learn from my edits" small="When you change a draft before sending, Sprout suggests a rule here.">
          <Switch on={v.learn} label="Learn from my edits" disabled={w.busy} onFlip={(learn) => void save({ ...v, learn })} />
        </Line>
        {m.study && !running(m.study) ? (
          <Line label="What Sprout found" small="What the last study read, and how it sorted it.">
            <a className="btn sm" href="/settings/sprout/voice/found">
              Look
            </a>
          </Line>
        ) : null}
      </Sec>
      <Styles list={v.styles} busy={w.busy} onChange={(styles) => void save({ ...v, styles })} />
    </div>
  );
}

export const SproutVoiceView = ({ view: m }: { readonly view: ViewOf<'sprout-voice'> }) => (m.page === 'found' ? <VoiceFound m={m} /> : <VoicePage m={m} />);
