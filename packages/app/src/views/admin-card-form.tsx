/**
 * The Sprout form (VAN-5096), a tab of the admin Sprout room: which cards
 * people are asked, the questions the organization added, and the ways of
 * talking it sets for everyone. Turning one off keeps every answer: it is
 * there again when it is turned on.
 */
import { useState, type FormEvent } from 'react';
import { CARDS, TALK, type Form, type Question } from '../../../hub/src/cards/fields.ts';
import { Switch, WriteError } from '../kit/controls.tsx';
import { Sec } from '../kit/settings.tsx';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { Line } from './sprout-card.tsx';
import { slug } from './voice-kit.tsx';

const ASKED = CARDS.filter((c) => c.id !== 'talk');
/** The cards in the order a person sees them; the voice is a card with a page of its own. */
const SWITCHES = [...CARDS.slice(0, 2).map((c) => ({ id: c.id as string, title: c.title })), { id: 'voice', title: 'My writing voice' }, ...CARDS.slice(2).map((c) => ({ id: c.id as string, title: c.title }))];
const BLANK: Question = { id: '', card: 'about', kind: 'switch', label: '', writes: '' };

function QuestionForm({ q, busy, onSave, onCancel, onRemove }: { readonly q: Question; readonly busy: boolean; readonly onSave: (q: Question) => void; readonly onCancel: () => void; readonly onRemove?: () => void }) {
  const [x, setX] = useState(q);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    onSave({ ...x, label: x.label.trim(), writes: x.writes.trim() });
  };
  return (
    <form className="ys-form" onSubmit={submit}>
      <input className="field" aria-label="The question" placeholder="Like: I approve purchase orders" minLength={3} maxLength={120} required value={x.label} onChange={(e) => setX({ ...x, label: e.target.value })} ref={(at) => { if (at && !x.label) at.focus({ preventScroll: true }); }} />
      <span className="ys-pairs">
        <label>
          <small>Kind</small>
          <select className="field" value={x.kind} onChange={(e) => setX({ ...x, kind: e.target.value as Question['kind'] })}>
            <option value="switch">Checkbox</option>
            <option value="text">Free text</option>
          </select>
        </label>
        <label>
          <small>On the card</small>
          <select className="field" value={x.card} onChange={(e) => setX({ ...x, card: e.target.value as Question['card'] })}>
            {ASKED.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
      </span>
      <label>
        <small>{x.kind === 'switch' ? 'The line it writes when checked' : 'The words that go before their answer'}</small>
        <input className="field" minLength={3} maxLength={300} required placeholder={x.kind === 'switch' ? 'Like: This person approves purchase orders. They do not create them.' : 'Like: The systems they own:'} value={x.writes} onChange={(e) => setX({ ...x, writes: e.target.value })} />
      </label>
      <span className="ys-acts">
        <button className="btn sm primary" disabled={busy}>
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

export function CardForm({ form, org }: { readonly form: Form; readonly org: string }) {
  const w = useWrite();
  const { say } = useActs();
  const [at, setAt] = useState<string | undefined>(undefined);
  const save = (next: Form): void =>
    void w.run('PUT', '/api/v1/admin/sprout-form', next).then((ok) => {
      if (!ok) return;
      say('Saved for everyone.');
      setAt(undefined);
    });
  const flip = (list: readonly string[], id: string, there: boolean): string[] => (there ? [...list.filter((x) => x !== id), id] : list.filter((x) => x !== id));
  return (
    <div className="ys">
      <WriteError text={w.error} />
      <Sec
        id="cards"
        title="The Sprout form"
        lead="What people are asked on Your Sprout, in their preferences. Their answers stay their own."
        act={
          <button type="button" className="btn sm" onClick={() => setAt('')}>
            Add a question
          </button>
        }
      >
        {at === '' ? <QuestionForm q={BLANK} busy={w.busy} onCancel={() => setAt(undefined)} onSave={(q) => save({ ...form, questions: [...form.questions, { ...q, id: `q-${slug(q.label, form.questions.map((x) => x.id.slice(2)))}` }] })} /> : null}
        {SWITCHES.map((c) => (
          <Line key={c.id} label={c.title} small="Comes with Vantage">
            <Switch on={!form.off.includes(c.id)} label={c.title} disabled={w.busy} onFlip={(on) => save({ ...form, off: flip(form.off, c.id, !on) })} />
          </Line>
        ))}
        {form.questions.map((q) =>
          at === q.id ? (
            <QuestionForm
              key={q.id}
              q={q}
              busy={w.busy}
              onCancel={() => setAt(undefined)}
              onSave={(x) => save({ ...form, questions: form.questions.map((y) => (y.id === q.id ? { ...x, id: q.id } : y)) })}
              onRemove={() => {
                if (window.confirm(`Remove "${q.label}"? People's answers to it are not sent any more. Turning it off keeps it here.`)) save({ ...form, questions: form.questions.filter((y) => y.id !== q.id) });
              }}
            />
          ) : (
            <Line key={q.id} label={q.label} small={`${q.kind === 'switch' ? 'Checkbox' : 'Free text'}, added by ${org}. Writes: "${q.writes}${q.kind === 'text' ? ' …' : ''}"`}>
              <span className="ys-acts">
                <button type="button" className="btn sm ghost" aria-label={`Edit ${q.label}`} onClick={() => setAt(q.id)}>
                  Edit
                </button>
                <Switch on={!q.off} label={q.label} disabled={w.busy} onFlip={(on) => save({ ...form, questions: form.questions.map((y) => (y.id === q.id ? { id: q.id, card: q.card, kind: q.kind, label: q.label, writes: q.writes, ...(on ? {} : { off: true }) } : y)) })} />
              </span>
            </Line>
          ),
        )}
      </Sec>
      <Sec id="everyone" title="Set for everyone" lead="Turn one on when your organization's instructions already ask for it. People see it as always on, and are not asked.">
        {TALK.map((t) => (
          <Line key={t.id} label={t.switch ? t.label : `${t.label}: ${t.a.label.toLowerCase()}`} small={t.a.writes}>
            <Switch on={form.everyone.includes(t.id)} label={t.label} disabled={w.busy} onFlip={(on) => save({ ...form, everyone: flip(form.everyone, t.id, on) })} />
          </Line>
        ))}
      </Sec>
    </div>
  );
}
