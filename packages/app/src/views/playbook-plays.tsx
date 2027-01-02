/**
 * The Playbook's lists of steps (VAN-3223): everyone finds one by what went
 * wrong, and whoever runs the desk writes them, a step at a time, beside
 * what a ticket will show.
 */
import { useId, useState, type FormEvent } from 'react';
import { FILLS, LATERS, MORNING, PLAY_MAX, STEP_KINDS, stepNote, whenWords, type PlayStep, type StepKind } from '../../../hub/src/service-desk/playbook/plays.ts';
import type { PlaybookPlay, PlaybookPlays, PlaybookTeam } from '../../../hub/src/web/playbook-page.ts';
import { MenuButton, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';
import { Ring, StepList } from './play-steps.tsx';
import { TellTeam, type Told } from './playbook-tell.tsx';

/** The lists as the team reads them, each opened in place. */
export function TeamPlays({ rows }: { readonly rows: PlaybookTeam['plays'] }) {
  return (
    <ul className="pbk-card pbk-plays">
      {rows.map((x) => (
        <li key={x.id}>
          <details>
            <summary>
              <b>{x.title}</b>
              <span>{x.short}</span>
            </summary>
            <ol>
              {x.steps.map((s) => (
                <li key={s.id}>
                  {s.text}
                  {s.note ? <small>{s.href ? <a href={s.href}>{s.note}</a> : s.note}</small> : null}
                </li>
              ))}
            </ol>
          </details>
        </li>
      ))}
    </ul>
  );
}

/** Every list, for whoever writes them: what each is for, and how often a ticket followed it. */
export function Plays({ m }: { readonly m: PlaybookPlays }) {
  return (
    <div className="playbook">
      <PageHeader
        title="What we do when"
        mode={<span className="qd-of">{m.space.name}</span>}
        actions={
          <a className="btn primary" href={m.add}>
            Add a play
          </a>
        }
      />
      {m.rows.length ? (
        <ul className="pbk-card pbk-plays">
          {m.rows.map((x) => (
            <li key={x.id}>
              <a href={x.href}>
                <b>{x.title}</b>
                <small>{x.of}</small>
                <span>{x.short}</span>
                <span>{x.used ? `Used ${x.used === 1 ? 'once' : `${x.used} times`}` : 'Not used yet'}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pbk-own">A play is a short list of steps for something that comes in again and again. Write the one your desk gets most. A ticket it fits shows the steps beside the talk.</p>
      )}
    </div>
  );
}

type Draft = PlayStep & { readonly at: string };
const blank = (): Draft => ({ id: '', at: crypto.randomUUID(), kind: 'do', text: '' });
const shownAs = (k: StepKind): string => STEP_KINDS.find((x) => x.id === k)!.label;

/** What a kind of step asks for beside its words. */
function Extra({ s, set }: { readonly s: Draft; readonly set: (to: Partial<PlayStep>) => void }) {
  const field = (k: 'link' | 'opens' | 'who' | 'phone', label: string, placeholder: string, required = false) => (
    <label>
      {label}
      <input className="field" value={s[k] ?? ''} maxLength={k === 'link' ? PLAY_MAX.link : PLAY_MAX.line} required={required} placeholder={placeholder} inputMode={k === 'phone' ? 'tel' : k === 'link' ? 'url' : undefined} onChange={(e) => set({ [k]: e.target.value })} />
    </label>
  );
  switch (s.kind) {
    case 'do':
      return (
        <>
          {field('link', 'A page it opens, if it has one', 'https://')}
          {s.link ? field('opens', 'What that page is', 'the order form') : null}
          {s.link ? <small>Write {FILLS.map((f) => `{${f}}`).join(', ')} in the address, and each is filled in from the ticket.</small> : null}
        </>
      );
    case 'call':
      return (
        <>
          {field('who', 'Who', 'Ada', true)}
          {field('phone', 'Their number', '555 010 0100')}
        </>
      );
    case 'later':
      return <MenuButton label="When" ariaLabel="When the ticket comes back" align="left" className="pbk-val" items={LATERS.map((l) => ({ label: l.label, value: l.value, checked: l.value === (s.when ?? MORNING) }))} onPick={(when) => set({ when })} />;
    case 'ask':
    case 'reply':
      return null;
  }
}

/** Writes one list. Each step keeps its place by its own id, so a ticket that did it keeps the tick. */
export function PlayEditor({ m }: { readonly m: PlaybookPlay }) {
  const w = useWrite();
  const { say } = useActs();
  const id = useId();
  const [title, setTitle] = useState(m.play.title);
  const [types, setTypes] = useState<readonly string[]>(m.play.types);
  const [steps, setSteps] = useState<readonly Draft[]>(m.play.steps.length ? m.play.steps.map((s) => ({ ...s, at: s.id })) : [blank()]);
  const set = (at: string, to: Partial<PlayStep>): void => setSteps(steps.map((s) => (s.at === at ? { ...s, ...to } : s)));
  const move = (i: number, by: -1 | 1): void => {
    const next = [...steps];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    setSteps(next);
  };
  const url = `/api/v1/playbook/${encodeURIComponent(m.space.slug)}/plays`;
  const written = steps.filter((s) => s.text.trim());
  const [telling, setTelling] = useState(false);
  const save = (told?: Told): void => {
    const filled = (s: Draft) => Object.fromEntries(Object.entries({ id: s.id, kind: s.kind, text: s.text, link: s.link, opens: s.opens, who: s.who, phone: s.phone, when: s.when }).filter(([k, v]) => k === 'id' || v?.trim()));
    void w.run(m.id ? 'PUT' : 'POST', m.id ? `${url}/${m.id}` : url, { title, types, steps: written.map(filled), ...told }, () => {
      say('Saved. The tickets it fits show it now.');
      navigate(m.back);
    });
  };
  const done = (e: FormEvent): void => {
    e.preventDefault();
    if (m.tell) setTelling(true);
    else save();
  };
  const drop = (): void => void w.run('DELETE', `${url}/${m.id}`, undefined, () => (say('It is out of the Playbook.'), navigate(m.back)));
  return (
    <div className="playbook">
      <PageHeader title={m.id ? m.play.title : 'Add a play'} actions={m.id ? <MenuButton label="More" ariaLabel="More about this play" align="right" className="btn tk-more" current={<Icon name="more" size={16} />} items={[{ label: 'Take it out of the Playbook', value: 'drop' }]} onPick={drop} /> : undefined} />
      <div className="pbk-write">
        <div className="pbk-mid">
        <form className="pbk-mid" onSubmit={done}>
          <section className="pbk-card pbk-form">
            <label>
              What goes wrong? Say it as it follows the word “when”.
              <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={PLAY_MAX.title} placeholder="A till will not open" autoFocus={!m.id} />
            </label>
            {m.types.length > 1 ? (
              <div role="group" aria-labelledby={`${id}-t`}>
                <span id={`${id}-t`}>Which requests is it for?</span>
                <span className="pbk-set">
                  <button type="button" className="pbk-val" aria-pressed={!types.length} onClick={() => setTypes([])}>
                    Any request
                  </button>
                  {m.types.map((t) => (
                    <button key={t.name} type="button" className="pbk-val" aria-pressed={types.includes(t.name)} onClick={() => setTypes(types.includes(t.name) ? types.filter((x) => x !== t.name) : [...types, t.name])}>
                      {t.title}
                    </button>
                  ))}
                </span>
              </div>
            ) : null}
          </section>
          <ol className="pbk-steps" aria-label="Steps">
            {steps.map((s, i) => (
              <li key={s.at} className="pbk-card">
                <span className="pbk-num">{i + 1}</span>
                <input className="field" aria-label={`Step ${i + 1}`} value={s.text} maxLength={PLAY_MAX.text} placeholder={i ? 'And then' : 'Ask for a full restart'} onChange={(e) => set(s.at, { text: e.target.value })} />
                <span className="pbk-tools">
                  <button type="button" className="ib" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <Icon name="chevron" size={14} className="flip" />
                  </button>
                  <button type="button" className="ib" aria-label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}>
                    <Icon name="chevron" size={14} />
                  </button>
                  <button type="button" className="ib" aria-label={`Take out step ${i + 1}`} disabled={steps.length === 1} onClick={() => setSteps(steps.filter((x) => x.at !== s.at))}>
                    <Icon name="close" size={14} />
                  </button>
                </span>
                <div className="pbk-extra">
                  <MenuButton label={shownAs(s.kind)} ariaLabel={`What step ${i + 1} is`} align="left" className="pbk-val" items={STEP_KINDS.map((k) => ({ label: k.label, value: k.id, checked: k.id === s.kind }))} onPick={(k) => set(s.at, { kind: k as StepKind })} />
                  <Extra s={s} set={(to) => set(s.at, to)} />
                </div>
              </li>
            ))}
          </ol>
          {telling ? null : <div className="pbk-foot">
            <button type="button" className="btn" disabled={steps.length >= PLAY_MAX.steps} onClick={() => setSteps([...steps, blank()])}>
              Add a step
            </button>
            <a className="btn apart" href={m.back}>
              Back
            </a>
            <button className="btn primary" disabled={w.busy || !title.trim() || !written.length}>
              Save it
            </button>
          </div>}
          {telling ? null : <WriteError text={w.error} />}
        </form>
        {telling ? <TellTeam start={`${m.id ? '' : 'New: '}what we do when ${whenWords(title.trim())}`.replace(/^what/, 'What')} busy={w.busy} error={w.error} send={save} back={() => setTelling(false)} /> : null}
        </div>
        <aside className="pbk-side">
          <section className="tk-card ps-card" aria-label="As a ticket shows it">
            <h2 className="ps-title">
              <small>What we do when</small>
              {title.trim() || 'A till will not open'}
            </h2>
            <StepList
              now={Date.now()}
              next={0}
              steps={written.map((s) => {
                const note = stepNote(s);
                return { id: s.at, kind: s.kind, text: s.text, ...(note ? { note } : {}) };
              })}
              ring={() => <Ring done={false} />}
            />
            {written.length ? null : <p>Your steps show here as a ticket will show them.</p>}
          </section>
          {m.given ? <p className="pbk-own">{m.given}. {m.used ? `${m.used === 1 ? 'One ticket' : `${m.used} tickets`} followed it.` : 'No ticket followed it yet.'}</p> : null}
        </aside>
      </div>
    </div>
  );
}
